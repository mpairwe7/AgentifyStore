import { sanitizeForExternalBoundary, type SlyDataVault } from './sly-data';

export type OtariPreset =
  | 'local_deterministic'
  | 'otari_us'
  | 'otari_eu'
  | 'otari_self_hosted'
  | 'custom_openai';

export interface OtariPublicConfig {
  readonly preset: OtariPreset;
  readonly baseUrl: string;
  readonly primaryModel: string;
  readonly fallbackModels: readonly string[];
  readonly budgetCapCents: number;
  readonly timeoutMs: number;
  readonly cacheEnabled: boolean;
}

export interface OtariUsageMetrics {
  readonly model: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly costCents: number;
  readonly latencyMs: number;
  readonly cacheHit: boolean;
  readonly attempts: number;
  readonly endpoint: string;
}

export interface OtariChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface OtariChatResult {
  readonly content: string;
  readonly metrics: OtariUsageMetrics;
}

export const OTARI_PRESET_URLS: Readonly<Record<OtariPreset, string>> = {
  local_deterministic: '',
  otari_us: 'https://api.otari.ai/api',
  otari_eu: 'https://eu.api.otari.ai/api',
  otari_self_hosted: 'http://localhost:8000/api',
  custom_openai: 'https://api.openai.com/v1',
};

export const DEFAULT_OTARI_CONFIG: OtariPublicConfig = {
  preset: 'local_deterministic',
  baseUrl: OTARI_PRESET_URLS.otari_us,
  primaryModel: 'otari/auto-router',
  fallbackModels: ['gpt-4.1-mini', 'claude-3.5-haiku'],
  budgetCapCents: 200,
  timeoutMs: 12000,
  cacheEnabled: true,
};

const MAX_CACHE_ENTRIES = 64;

export class BudgetExceededError extends Error {
  readonly spentCents: number;
  readonly estimatedCostCents: number;
  readonly capCents: number;

  constructor(spentCents: number, estimatedCostCents: number, capCents: number) {
    super(
      `Otari pre-flight budget exceeded: spent ${spentCents}c + est ${estimatedCostCents}c > cap ${capCents}c`,
    );
    this.name = 'BudgetExceededError';
    this.spentCents = spentCents;
    this.estimatedCostCents = estimatedCostCents;
    this.capCents = capCents;
  }
}

export function normalizeOtariChatCompletionsUrl(baseUrl: string, preset: OtariPreset): string {
  const trimmed = baseUrl.trim().replace(/\/+$/g, '');
  if (!trimmed) {
    throw new Error('Otari base URL cannot be empty');
  }

  let candidate: string;
  if (trimmed.endsWith('/chat/completions')) {
    candidate = trimmed;
  } else if (trimmed.endsWith('/api/v1')) {
    candidate = `${trimmed}/chat/completions`;
  } else if (trimmed.endsWith('/api')) {
    candidate = `${trimmed}/v1/chat/completions`;
  } else if (trimmed.endsWith('/v1')) {
    if (preset === 'otari_us' || preset === 'otari_eu' || preset === 'otari_self_hosted') {
      candidate = `${trimmed.slice(0, -3)}/api/v1/chat/completions`;
    } else {
      candidate = `${trimmed}/chat/completions`;
    }
  } else if (preset === 'otari_us' || preset === 'otari_eu' || preset === 'otari_self_hosted') {
    candidate = `${trimmed}/api/v1/chat/completions`;
  } else {
    candidate = `${trimmed}/v1/chat/completions`;
  }

  const parsed = new URL(candidate);
  const isLocalHttp =
    parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error(`Disallowed Otari endpoint protocol '${parsed.protocol}'; HTTPS is required`);
  }
  return parsed.toString();
}

function estimateCostCents(promptChars: number, completionTokens = 256): number {
  const estPromptTokens = Math.max(16, Math.ceil(promptChars / 4));
  const totalEstTokens = estPromptTokens + completionTokens;
  return Math.max(1, Math.ceil(totalEstTokens / 1000));
}

function calculateActualCostCents(promptTokens: number, completionTokens: number): number {
  return Math.max(0, Math.ceil((promptTokens * 0.15 + completionTokens * 0.6) / 1000));
}

function safeTokenCount(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  return fallback;
}

export class OtariGatewayClient {
  private config: OtariPublicConfig;
  private virtualKey: string;
  private readonly cache = new Map<string, OtariChatResult>();
  private sessionSpendCents = 0;
  private reservedSpendCents = 0;
  private totalTokens = 0;
  private callCount = 0;
  private cacheHits = 0;
  private readonly fetchImpl: typeof fetch;

  constructor(
    config: OtariPublicConfig = DEFAULT_OTARI_CONFIG,
    virtualKey = '',
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {
    this.config = config;
    this.virtualKey = virtualKey.trim();
    this.fetchImpl = fetchImpl;
  }

  updateConfig(config: OtariPublicConfig, virtualKey?: string): void {
    this.config = config;
    if (virtualKey !== undefined) {
      this.virtualKey = virtualKey.trim();
    }
  }

  getStats(): {
    sessionSpendCents: number;
    budgetCapCents: number;
    totalTokens: number;
    callCount: number;
    cacheHits: number;
    configured: boolean;
  } {
    return {
      sessionSpendCents: this.sessionSpendCents,
      budgetCapCents: this.config.budgetCapCents,
      totalTokens: this.totalTokens,
      callCount: this.callCount,
      cacheHits: this.cacheHits,
      configured: this.isLiveConfigured(),
    };
  }

  isLiveConfigured(): boolean {
    return this.config.preset !== 'local_deterministic' && this.virtualKey.length > 0 && this.config.baseUrl.trim().length > 0;
  }

  async chatCompletions(
    messages: readonly OtariChatMessage[],
    slyData: SlyDataVault,
    options: { cacheable?: boolean; maxTokens?: number; temperature?: number } = {},
  ): Promise<OtariChatResult> {
    const snapshotConfig = this.config;
    const snapshotKey = this.virtualKey;
    if (snapshotConfig.preset === 'local_deterministic' || snapshotKey.length === 0 || snapshotConfig.baseUrl.trim().length === 0) {
      throw new Error('Otari live gateway is not configured (set preset and virtual key)');
    }

    const extraSecrets = snapshotKey ? [snapshotKey] : [];
    const sanitizedPayload = sanitizeForExternalBoundary({ messages }, slyData, [], extraSecrets).sanitized;
    const promptChars = JSON.stringify(sanitizedPayload.messages).length;
    const maxTokens = options.maxTokens ?? 512;
    const temperature = options.temperature ?? 0.2;
    const estCostCents = estimateCostCents(promptChars, options.maxTokens ?? 256);

    const models = [snapshotConfig.primaryModel, ...snapshotConfig.fallbackModels].filter(
      (model, index, list) => model.trim().length > 0 && list.indexOf(model) === index,
    );
    const cacheKey = JSON.stringify({
      baseUrl: snapshotConfig.baseUrl,
      models,
      messages: sanitizedPayload.messages,
      maxTokens,
      temperature,
    });

    if (snapshotConfig.cacheEnabled && options.cacheable) {
      const hit = this.cache.get(cacheKey);
      if (hit) {
        this.cacheHits += 1;
        return {
          content: hit.content,
          metrics: { ...hit.metrics, latencyMs: 0, costCents: 0, cacheHit: true, attempts: 0 },
        };
      }
    }

    const committedSpend = this.sessionSpendCents + this.reservedSpendCents;
    if (committedSpend + estCostCents > snapshotConfig.budgetCapCents) {
      throw new BudgetExceededError(committedSpend, estCostCents, snapshotConfig.budgetCapCents);
    }

    this.reservedSpendCents += estCostCents;
    try {
      const endpoint = normalizeOtariChatCompletionsUrl(snapshotConfig.baseUrl, snapshotConfig.preset);
      const errors: string[] = [];
      const started = performance.now();

      for (const [i, model] of models.entries()) {
        try {
          const response = await this.fetchImpl(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${snapshotKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model,
              messages: sanitizedPayload.messages,
              temperature,
              max_tokens: maxTokens,
            }),
            signal: AbortSignal.timeout(snapshotConfig.timeoutMs),
          });

          if (!response.ok) {
            errors.push(`${model}: HTTP ${response.status}`);
            if (response.status === 401 || response.status === 403) {
              break;
            }
            continue;
          }

          const data = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown };
            model?: unknown;
          };

          const content = data.choices?.[0]?.message?.content;
          if (typeof content !== 'string' || content.trim().length === 0) {
            errors.push(`${model}: empty completion`);
            continue;
          }

          const promptTokens = safeTokenCount(data.usage?.prompt_tokens, Math.ceil(promptChars / 4));
          const completionTokens = safeTokenCount(data.usage?.completion_tokens, Math.ceil(content.length / 4));
          const totalTokens = safeTokenCount(data.usage?.total_tokens, promptTokens + completionTokens);
          const costCents = calculateActualCostCents(promptTokens, completionTokens);
          const latencyMs = Math.max(1, Math.round(performance.now() - started));

          this.sessionSpendCents += costCents;
          this.totalTokens += totalTokens;
          this.callCount += 1;

          const result: OtariChatResult = {
            content,
            metrics: {
              model: typeof data.model === 'string' && data.model.length > 0 ? data.model : model,
              promptTokens,
              completionTokens,
              totalTokens,
              costCents,
              latencyMs,
              cacheHit: false,
              attempts: i + 1,
              endpoint,
            },
          };

          if (snapshotConfig.cacheEnabled && options.cacheable) {
            if (this.cache.size >= MAX_CACHE_ENTRIES) {
              const oldest = this.cache.keys().next().value;
              if (oldest !== undefined) this.cache.delete(oldest);
            }
            this.cache.set(cacheKey, result);
          }
          return result;
        } catch (error) {
          errors.push(`${model}: ${error instanceof Error ? error.message : 'network error'}`);
        }
      }

      throw new Error(`Otari request failed across all models (${errors.join('; ')})`);
    } finally {
      this.reservedSpendCents = Math.max(0, this.reservedSpendCents - estCostCents);
    }
  }

  async testConnection(slyData: SlyDataVault): Promise<OtariChatResult> {
    return this.chatCompletions(
      [{ role: 'user', content: 'Respond with OK only.' }],
      slyData,
      { cacheable: false, maxTokens: 8, temperature: 0 },
    );
  }
}
