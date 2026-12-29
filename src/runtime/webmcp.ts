import type { AgentifyRuntime } from './orchestrator';
import { inspectPromptForInjection } from './guardrails';
import type { ProductCategory } from '../domain/types';

const VALID_CATEGORIES = new Set<string>([
  'all',
  'compute',
  'audio',
  'input',
  'security',
  'power',
  'accessories',
]);

export interface WebMcpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint?: boolean;
  };
  readonly execute: (input: Record<string, unknown>) => Promise<string>;
}

export interface DocumentModelContext {
  registerTool(
    tool: WebMcpToolDefinition,
    options?: { signal?: AbortSignal },
  ): Promise<void>;
}

declare global {
  interface Document {
    modelContext?: DocumentModelContext;
  }
  interface Navigator {
    modelContext?: DocumentModelContext;
  }
}

export interface WebMcpRegistrationStatus {
  readonly mode: 'native_document_model_context' | 'native_navigator_model_context' | 'polyfill_inspector_ready';
  readonly tools: readonly {
    readonly name: string;
    readonly description: string;
    readonly readOnlyHint: boolean;
    readonly requiresApproval: boolean;
  }[];
  readonly dispose: () => void;
}

export async function registerWebMcpTools(
  runtime: AgentifyRuntime,
  onStateChange?: () => void,
): Promise<WebMcpRegistrationStatus> {
  const controller = new AbortController();

  const fail = (error: string, code?: string) =>
    JSON.stringify({ ok: false, ...(code ? { code } : {}), error });
  const done = (
    name: string,
    query: string,
    summary: string,
    outcome?: 'completed' | 'awaiting_user_approval' | 'blocked_guardrail',
    rule?: string,
  ) => {
    runtime.recordExternalToolTrace(name, query, summary, outcome, rule);
    onStateChange?.();
  };

  const definitions: WebMcpToolDefinition[] = [
    {
      name: 'search_catalog',
      description: 'Search hardware catalog by query, category, or maxPriceCents.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          category: { type: 'string', enum: [...VALID_CATEGORIES] },
          maxPriceCents: { type: 'integer' },
        },
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const query = typeof input['query'] === 'string' ? input['query'].slice(0, 120) : undefined;
        const rawCategory = input['category'];
        if (rawCategory !== undefined && (typeof rawCategory !== 'string' || !VALID_CATEGORIES.has(rawCategory))) {
          return fail('Invalid category');
        }
        const rawMax = input['maxPriceCents'];
        if (rawMax !== undefined && (typeof rawMax !== 'number' || !Number.isSafeInteger(rawMax) || rawMax < 0)) {
          return fail('Invalid maxPriceCents');
        }
        const products = runtime.searchProducts({
          ...(query !== undefined ? { query } : {}),
          ...(typeof rawCategory === 'string' ? { category: rawCategory as ProductCategory | 'all' } : {}),
          ...(typeof rawMax === 'number' ? { maxPriceCents: rawMax } : {}),
        });
        done('search_catalog', query ?? String(rawCategory ?? 'all'), `${products.length} item(s)`);
        return JSON.stringify({ count: products.length, products });
      },
    },
    {
      name: 'add_to_cart',
      description: 'Add a hardware item to the local cart with stock validation.',
      inputSchema: {
        type: 'object',
        properties: {
          productId: { type: 'string' },
          quantity: { type: 'integer', minimum: 1 },
        },
        required: ['productId'],
      },
      annotations: { readOnlyHint: false },
      execute: async (input) => {
        const productId = typeof input['productId'] === 'string' ? input['productId'] : '';
        const quantity = input['quantity'] === undefined ? 1 : input['quantity'];
        if (!productId || typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1) {
          return fail('Invalid productId or quantity');
        }
        const result = runtime.addToCart(productId, quantity);
        done('add_to_cart', `${productId} x${quantity}`, result.error ?? 'Updated cart');
        return JSON.stringify(result);
      },
    },
    {
      name: 'negotiate_cart',
      description: 'Request a floor-safe bundle discount.',
      inputSchema: {
        type: 'object',
        properties: {
          requestedDiscountPct: { type: 'number' },
          targetTotalCents: { type: 'integer' },
          reason: { type: 'string' },
        },
      },
      annotations: { readOnlyHint: false },
      execute: async (input) => {
        const rawPct = input['requestedDiscountPct'];
        const rawTarget = input['targetTotalCents'];
        if (rawPct !== undefined && (typeof rawPct !== 'number' || !Number.isFinite(rawPct))) {
          return fail('Invalid requestedDiscountPct');
        }
        if (rawTarget !== undefined && (typeof rawTarget !== 'number' || !Number.isSafeInteger(rawTarget) || rawTarget <= 0)) {
          return fail('Invalid targetTotalCents');
        }
        const reason = typeof input['reason'] === 'string' ? input['reason'] : undefined;
        if (reason !== undefined) {
          const check = inspectPromptForInjection(reason);
          if (!check.safe) {
            done('negotiate_cart', reason, check.explanation, 'blocked_guardrail', check.ruleId);
            return fail(check.explanation, check.ruleId);
          }
        }
        const result = runtime.negotiate({
          ...(typeof rawPct === 'number' ? { requestedDiscountPct: rawPct } : {}),
          ...(typeof rawTarget === 'number' ? { targetTotalCents: rawTarget } : {}),
          ...(reason !== undefined ? { reason } : {}),
        });
        done('negotiate_cart', reason ?? `pct=${String(rawPct ?? 'default')}`, result.kind);
        return JSON.stringify(result);
      },
    },
    {
      name: 'request_checkout_approval',
      description: 'Build an AP2 quote and pause at the human approval gate.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: false, destructiveHint: true },
      execute: async () => {
        if (runtime.getCartTotals().itemCount === 0) return fail('Cart is empty');
        const request = await runtime.prepareCheckoutApproval();
        done('request_checkout_approval', 'checkout', 'AP2 gate paused', 'awaiting_user_approval');
        return JSON.stringify({ status: 'awaiting_user_approval', request });
      },
    },
    {
      name: 'get_store_manifest',
      description: 'Return agent-manifest.json and Ed25519 verification result.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: async () => {
        const loaded = runtime.getLoadedManifest() ?? (await runtime.loadFromOrigin());
        done('get_store_manifest', 'manifest', `verified=${String(loaded.manifestVerification.ok)}`);
        return JSON.stringify({ manifest: loaded.manifest, verification: loaded.manifestVerification });
      },
    },
  ];

  const metaTools = definitions.map((def) => ({
    name: def.name,
    description: def.description,
    readOnlyHint: def.annotations.readOnlyHint,
    requiresApproval: def.name === 'request_checkout_approval',
  }));

  const docCtx = typeof document !== 'undefined' ? document.modelContext : undefined;
  const navCtx = typeof navigator !== 'undefined' ? navigator.modelContext : undefined;
  const target =
    docCtx && typeof docCtx.registerTool === 'function'
      ? { ctx: docCtx, mode: 'native_document_model_context' as const }
      : navCtx && typeof navCtx.registerTool === 'function'
        ? { ctx: navCtx, mode: 'native_navigator_model_context' as const }
        : null;
  if (target) {
    await Promise.all(definitions.map((tool) => target.ctx.registerTool(tool, { signal: controller.signal })));
    return { mode: target.mode, tools: metaTools, dispose: () => controller.abort() };
  }

  return {
    mode: 'polyfill_inspector_ready',
    tools: metaTools,
    dispose: () => controller.abort(),
  };
}
