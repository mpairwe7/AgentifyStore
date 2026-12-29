import { useEffect, useId, useState } from 'react';
import { Activity, ChevronDown, Cpu, Database, Download, KeyRound, Receipt, RefreshCw, Trash2 } from 'lucide-react';
import { formatUsd, type OrderReceipt } from '../domain/types';
import type { TraceRecord } from '../runtime/orchestrator';
import { OTARI_PRESET_URLS, normalizeOtariChatCompletionsUrl, type OtariPreset, type OtariPublicConfig } from '../runtime/otari';
import type { NeonLedgerStatus } from '../storage/neonClient';
import { downloadJsonFile } from '../utils/download';

interface OtariObservabilityPanelProps {
  readonly otariConfig: OtariPublicConfig;
  readonly hasVirtualKey: boolean;
  readonly otariStats: {
    sessionSpendCents: number;
    budgetCapCents: number;
    totalTokens: number;
    callCount: number;
    cacheHits: number;
    configured: boolean;
  };
  readonly traces: readonly TraceRecord[];
  readonly orders: readonly OrderReceipt[];
  readonly neonStatus: NeonLedgerStatus;
  readonly neonSyncedIds: ReadonlySet<string>;
  readonly neonSyncing: boolean;
  readonly neonNotice: string | null;
  readonly onRefreshNeon: () => void;
  readonly testStatus: string | null;
  readonly testing: boolean;
  readonly onSaveOtari: (config: OtariPublicConfig, virtualKey?: string) => void;
  readonly onClearKey: () => void;
  readonly onTestConnection: () => void;
  readonly onClearTraces: () => void;
}

export function OtariObservabilityPanel({
  otariConfig,
  hasVirtualKey,
  otariStats,
  traces,
  orders,
  neonStatus,
  neonSyncedIds,
  neonSyncing,
  neonNotice,
  onRefreshNeon,
  testStatus,
  testing,
  onSaveOtari,
  onClearKey,
  onTestConnection,
  onClearTraces,
}: OtariObservabilityPanelProps) {
  const [preset, setPreset] = useState<OtariPreset>(otariConfig.preset);
  const [baseUrl, setBaseUrl] = useState(otariConfig.baseUrl);
  const [primaryModel, setPrimaryModel] = useState(otariConfig.primaryModel);
  const [fallbacks, setFallbacks] = useState(otariConfig.fallbackModels.join(', '));
  const [budgetCapCents, setBudgetCapCents] = useState(otariConfig.budgetCapCents);
  const [keyInput, setKeyInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const baseUrlErrorId = useId();

  useEffect(() => {
    setPreset(otariConfig.preset);
    setBaseUrl(otariConfig.baseUrl);
    setPrimaryModel(otariConfig.primaryModel);
    setFallbacks(otariConfig.fallbackModels.join(', '));
    setBudgetCapCents(otariConfig.budgetCapCents);
  }, [otariConfig]);

  const handlePresetChange = (value: string) => {
    const nextPreset: OtariPreset =
      value === 'otari_us' ||
      value === 'otari_eu' ||
      value === 'otari_self_hosted' ||
      value === 'custom_openai'
        ? value
        : 'local_deterministic';
    setPreset(nextPreset);
    setValidationError(null);
    if (OTARI_PRESET_URLS[nextPreset]) {
      setBaseUrl(OTARI_PRESET_URLS[nextPreset]);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (preset !== 'local_deterministic') {
      try {
        normalizeOtariChatCompletionsUrl(baseUrl, preset);
      } catch (error) {
        setValidationError(error instanceof Error ? error.message : 'Invalid Otari endpoint URL');
        return;
      }
    }
    const nextConfig: OtariPublicConfig = {
      ...otariConfig,
      preset,
      baseUrl: baseUrl.trim(),
      primaryModel: primaryModel.trim() || 'otari/auto-router',
      fallbackModels: fallbacks
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean),
      budgetCapCents,
    };
    onSaveOtari(nextConfig, keyInput.trim() ? keyInput.trim() : undefined);
    setKeyInput('');
  };

  return (
    <section aria-label="Mozilla Otari LLM control plane and execution traces" className="space-y-6">
      <div className="rounded-xl border border-line bg-surface p-5 shadow-xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">Otari Control Plane & Traces</h1>
            <p className="mt-1 max-w-[68ch] text-sm text-ink-muted">
              Optional Bring-Your-Own-Key routing via Mozilla Otari (<span className="font-mono text-xs">/api/v1/chat/completions</span>). Keys stay exclusively in browser <span className="font-mono text-xs">sly_data</span> and never enter prompts or peer calls.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            <div className="rounded-lg border border-line bg-canvas px-3 py-2">
              <p className="text-xs text-ink-subtle">Session Spend</p>
              <p className="tabular-nums font-semibold text-ink">
                {formatUsd(otariStats.sessionSpendCents)} / {formatUsd(otariStats.budgetCapCents)}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-canvas px-3 py-2">
              <p className="text-xs text-ink-subtle">Tokens · Cache Hits</p>
              <p className="tabular-nums font-semibold text-ink">
                {otariStats.totalTokens} · {otariStats.cacheHits}
              </p>
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 rounded-xl border border-line bg-surface p-5 shadow-xs lg:grid-cols-2">
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-base font-semibold text-ink">
            <KeyRound className="h-4 w-4 text-brand" aria-hidden="true" />
            Gateway & Virtual Key (BYOK)
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-ink">Routing Mode</span>
            <div className="relative">
              <select
                value={preset}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="min-h-[44px] w-full appearance-none truncate rounded-lg border border-control-border bg-canvas pr-9 pl-3 text-sm text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <option value="local_deterministic">Local Deterministic (0 LLM calls)</option>
                <option value="otari_us">Mozilla Otari Cloud (US)</option>
                <option value="otari_eu">Mozilla Otari Cloud (EU)</option>
                <option value="otari_self_hosted">Otari Self-Hosted (localhost:8000)</option>
                <option value="custom_openai">Custom OpenAI-Compatible Endpoint</option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
            </div>
          </label>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-ink">Base URL</span>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              disabled={preset === 'local_deterministic'}
              aria-invalid={validationError ? true : undefined}
              aria-describedby={validationError ? baseUrlErrorId : undefined}
              placeholder="https://api.otari.ai/api"
              className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 font-mono text-xs text-ink disabled:opacity-50 focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </label>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-ink">
              Otari Virtual Key {hasVirtualKey && <span className="text-brand-ink">(stored locally)</span>}
            </span>
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={hasVirtualKey ? '•••••••••••••••• (enter new key to replace)' : 'otk_... (or otari-mk-...)'}
              className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 font-mono text-xs text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </label>
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-2 text-base font-semibold text-ink">
            <Cpu className="h-4 w-4 text-brand" aria-hidden="true" />
            Models, Failover & Pre-Flight Budget
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-ink">Primary Model</span>
            <input
              type="text"
              value={primaryModel}
              onChange={(e) => setPrimaryModel(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 font-mono text-xs text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </label>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-ink">Fallback Models (comma-separated)</span>
            <input
              type="text"
              value={fallbacks}
              onChange={(e) => setFallbacks(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 font-mono text-xs text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </label>

          <label className="block space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="font-medium text-ink">Pre-Flight Session Spend Cap</span>
              <span className="tabular-nums font-semibold text-brand-ink">{formatUsd(budgetCapCents)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1000}
              step={25}
              value={budgetCapCents}
              onChange={(e) => setBudgetCapCents(Number(e.target.value))}
              className="min-h-[44px] w-full accent-brand"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4 lg:col-span-2">
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-brand px-5 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover"
          >
            Save Configuration
          </button>
          <button
            type="button"
            disabled={testing || !otariStats.configured}
            onClick={onTestConnection}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-control-border bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface-muted disabled:opacity-50"
          >
            {testing ? 'Testing…' : 'Test Connection'}
          </button>
          {hasVirtualKey && (
            <button
              type="button"
              onClick={onClearKey}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-danger-border bg-danger-soft px-4 text-sm font-semibold text-danger-ink hover:bg-danger-soft-hover"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Clear Stored Key
            </button>
          )}
          {validationError && (
            <span id={baseUrlErrorId} role="alert" className="text-sm font-medium text-danger-ink">
              {validationError}
            </span>
          )}
          {testStatus && !validationError && (
            <span role="status" aria-live="polite" className="text-sm font-medium text-ink-muted">
              {testStatus}
            </span>
          )}
        </div>
      </form>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-line bg-surface p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-brand" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-ink">Execution Traces</h2>
            </div>
            <div className="flex items-center gap-3">
              <ul className="flex flex-wrap items-center gap-2.5 text-[11px] text-ink-muted" aria-label="Trace phase color legend">
                <li className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-phase-prepare" aria-hidden="true" />
                  Prepare
                </li>
                <li className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-phase-reason" aria-hidden="true" />
                  Reason
                </li>
                <li className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-phase-evaluate" aria-hidden="true" />
                  Evaluate
                </li>
              </ul>
              {traces.length > 0 && (
                <button
                  type="button"
                  onClick={onClearTraces}
                  className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-semibold text-ink-subtle hover:bg-danger-soft hover:text-danger-ink"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {traces.length === 0 ? (
            <p className="rounded-lg bg-canvas px-4 py-6 text-center text-sm text-ink-subtle">
              Run a query in the Agent Concierge to inspect Prepare / Reason / Evaluate timing bars.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {traces.map((trace) => {
                const maxMs = Math.max(trace.totalLatencyMs, 1);
                return (
                  <li key={trace.traceId} className="space-y-2 py-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{trace.query}</p>
                        <p className="break-words font-mono text-[11px] text-ink-subtle">
                          {trace.traceId} · {trace.mode} · {trace.agentHops.join(' → ')}
                        </p>
                      </div>
                      <span className="tabular-nums shrink-0 font-mono text-xs font-semibold text-ink">
                        {trace.totalLatencyMs} ms · {trace.tokens} tok
                      </span>
                    </div>
                    <div
                      className="flex h-2 w-full overflow-hidden rounded-full bg-surface-muted"
                      role="img"
                      aria-label={trace.phases.map((p) => `${p.phase} ${p.durationMs}ms`).join(', ')}
                    >
                      {trace.phases.map((phase) => {
                        const pct = Math.max(4, (phase.durationMs / maxMs) * 100);
                        const color =
                          phase.phase === 'prepare'
                            ? 'bg-phase-prepare'
                            : phase.phase === 'reason'
                              ? 'bg-phase-reason'
                              : 'bg-phase-evaluate';
                        return (
                          <div
                            key={phase.phase}
                            style={{ width: `${pct}%` }}
                            className={color}
                            title={`${phase.phase}: ${phase.durationMs}ms`}
                          />
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                      <span>Tools: {trace.toolCalls.join(', ') || 'none'}</span>
                      <span className="rounded border border-brand-border bg-brand-soft px-1.5 py-0.5 font-semibold text-brand-ink">
                        sly_data redacted
                      </span>
                      {trace.outcome === 'awaiting_user_approval' && (
                        <span className="rounded border border-negotiate-border bg-negotiate-soft px-1.5 py-0.5 font-semibold text-negotiate-ink">
                          AP2 Gate Paused
                        </span>
                      )}
                      {trace.outcome === 'blocked_guardrail' && (
                        <span className="rounded border border-danger-border bg-danger-soft px-1.5 py-0.5 font-semibold text-danger-ink">
                          Blocked ({trace.guardrailTriggered ?? 'guardrail'})
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-4 rounded-xl border border-line bg-surface p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-brand" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-ink">Order & Mandate Audit Log</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                role="status"
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  neonStatus.state === 'connected'
                    ? 'border-brand-border bg-brand-soft text-brand-ink'
                    : neonStatus.state === 'error'
                      ? 'border-danger-border bg-danger-soft text-danger-ink'
                      : 'border-line bg-canvas text-ink-muted'
                }`}
              >
                <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {neonStatus.state === 'connected'
                  ? `Neon Postgres · ${neonStatus.orderCount ?? 0} synced${neonStatus.latencyMs !== undefined ? ` (${neonStatus.latencyMs} ms)` : ''}`
                  : neonStatus.state === 'loading'
                    ? 'Checking Neon…'
                    : neonStatus.state === 'error'
                      ? 'Neon Error · Local Fallback'
                      : 'Local IndexedDB Ledger'}
              </span>
              <button
                type="button"
                onClick={onRefreshNeon}
                disabled={neonSyncing}
                aria-label="Refresh Neon order ledger"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-control-border bg-canvas px-3 text-xs font-semibold text-ink hover:border-brand hover:text-brand-ink disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${neonSyncing ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            </div>
          </div>

          {neonNotice && (
            <p
              role="status"
              className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink-muted"
            >
              {neonNotice}
            </p>
          )}

          {orders.length === 0 ? (
            <p className="rounded-lg bg-canvas px-4 py-6 text-center text-sm text-ink-subtle">
              No completed orders yet. Complete an AP2-signed checkout to record a verifiable mandate receipt.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {orders.map((order) => (
                <li key={order.orderId} className="space-y-1 py-3.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-ink">{order.orderId}</span>
                      {neonSyncedIds.has(order.orderId) && (
                        <span className="rounded border border-brand-border bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand-ink">
                          Neon
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums font-bold text-ink">{formatUsd(order.totalCents)}</span>
                      <button
                        type="button"
                        onClick={() => downloadJsonFile(`${order.orderId}-ap2-receipt.json`, order)}
                        aria-label={`Download receipt ${order.orderId}`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-control-border bg-canvas text-ink-muted hover:border-brand hover:text-brand-ink"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-ink-muted">{order.paymentMethodLabel}</p>
                  <p className="font-mono text-[11px] text-ink-subtle break-all">
                    {order.mandateId} · sha256:{order.quoteHash.slice(0, 16)}…
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
