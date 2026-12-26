import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Lock, Send, ShieldAlert, Sparkles, Tag, User } from 'lucide-react';
import { formatUsd, type CartTotals } from '../domain/types';
import type { TraceExecutionMode, TraceRecord } from '../runtime/orchestrator';
import { NeuroSanGraph } from './NeuroSanGraph';
import { prefersReducedMotion } from '../utils/ui';

export interface ConciergeMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly mode?: TraceExecutionMode;
  readonly agentHops?: readonly string[];
  readonly tokens?: number;
  readonly latencyMs?: number;
  readonly requiresApproval?: boolean;
  readonly guardrailTriggered?: string;
}

interface AgentConciergePanelProps {
  readonly messages: readonly ConciergeMessage[];
  readonly latestTrace: TraceRecord | undefined;
  readonly busy: boolean;
  readonly totals: CartTotals;
  readonly onSendPrompt: (prompt: string) => void;
  readonly onNegotiateQuick: (pct: number) => void;
  readonly onRequestCheckout: () => void;
}

const DEMO_PROMPTS = [
  'Assemble a creator desk kit under $650 and negotiate 12% off',
  'Compare edge AI compute kits and quote peer shipping',
  'Prepare my cart for AP2-signed checkout approval',
] as const;

export function AgentConciergePanel({
  messages,
  latestTrace,
  busy,
  totals,
  onSendPrompt,
  onNegotiateQuick,
  onRequestCheckout,
}: AgentConciergePanelProps) {
  const [input, setInput] = useState('');
  const logRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef(messages.length);

  useEffect(() => {
    if (messages.length <= prevCountRef.current) {
      prevCountRef.current = messages.length;
      return;
    }
    prevCountRef.current = messages.length;
    const log = logRef.current;
    if (!log) return;
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    if (typeof log.scrollTo === 'function') {
      log.scrollTo({ top: log.scrollHeight, behavior });
    } else {
      log.scrollTop = log.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    onSendPrompt(input.trim());
    setInput('');
  };

  return (
    <aside
      id="concierge-pane"
      aria-label="Neuro SAN Agent Concierge"
      className="flex h-full min-h-[540px] scroll-mt-20 flex-col rounded-xl border border-line bg-surface shadow-xs"
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-soft text-brand-ink">
            <Bot className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold leading-tight text-ink">Agent Concierge</h2>
            <p className="font-mono text-xs text-ink-subtle">store_concierge · Neuro SAN</p>
          </div>
        </div>
        <span className="rounded-md bg-surface-muted px-2 py-1 text-xs font-semibold text-ink-muted tabular-nums">
          {formatUsd(totals.totalCents)}
        </span>
      </div>

      <NeuroSanGraph latestTrace={latestTrace} />

      <div className="border-b border-line bg-canvas/70 px-4 py-3">
        <div className="flex flex-col gap-2">
          {DEMO_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={busy}
              onClick={() => onSendPrompt(prompt)}
              className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-control-border bg-surface px-3 py-2 text-left text-xs font-medium text-ink transition-colors duration-[var(--duration-fast)] hover:border-brand hover:bg-brand-soft disabled:opacity-60"
            >
              <span className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                {prompt}
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      <div
        ref={logRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4 overscroll-contain"
        role="log"
        aria-live="polite"
        aria-busy={busy}
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col gap-1.5 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div className="flex items-center gap-1.5 text-xs text-ink-subtle">
              {msg.role === 'user' ? (
                <>
                  <span>You</span>
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              ) : (
                <>
                  <Bot className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  <span>Concierge</span>
                  {msg.latencyMs !== undefined && (
                    <span className="font-mono tabular-nums">{msg.latencyMs}ms</span>
                  )}
                  {msg.tokens !== undefined && (
                    <span className="font-mono tabular-nums">{msg.tokens} tok</span>
                  )}
                </>
              )}
            </div>

            <div
              className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-user-bubble text-user-bubble-ink'
                  : msg.guardrailTriggered
                    ? 'border border-danger-border bg-danger-soft text-danger-ink'
                    : 'bg-surface-muted text-ink'
              }`}
            >
              {msg.guardrailTriggered && (
                <span className="mb-1 inline-flex items-center gap-1 rounded border border-danger-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-danger-ink">
                  <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  Blocked by {msg.guardrailTriggered}
                </span>
              )}
              <p>{msg.text}</p>
            </div>

            {msg.agentHops && msg.agentHops.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {msg.agentHops.map((hop, idx, list) => (
                  <span
                    key={`${msg.id}-${hop}-${idx}`}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-subtle"
                  >
                    <span className="rounded border border-line bg-canvas px-1.5 py-0.5 text-ink-muted">
                      {hop}
                    </span>
                    {idx < list.length - 1 && <span aria-hidden="true">→</span>}
                  </span>
                ))}
              </div>
            )}

            {msg.requiresApproval && (
              <button
                type="button"
                disabled={busy || totals.itemCount === 0}
                onClick={onRequestCheckout}
                className="mt-1 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-negotiate px-4 text-sm font-semibold text-negotiate-on transition-colors duration-[var(--duration-fast)] hover:bg-negotiate-hover disabled:opacity-50"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                Open AP2 Approval Gate
              </button>
            )}
          </div>
        ))}
        {busy && (
          <p className="text-xs font-medium text-ink-subtle motion-safe:animate-pulse">
            Running Neuro SAN agent graph…
          </p>
        )}
      </div>

      <div className="space-y-3 border-t border-line p-4">
        {totals.itemCount > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onNegotiateQuick(12)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-negotiate-border bg-negotiate-soft px-3 text-sm font-semibold text-negotiate-ink transition-colors duration-[var(--duration-fast)] hover:bg-negotiate-soft-hover disabled:opacity-60"
            >
              <Tag className="h-4 w-4" aria-hidden="true" />
              Negotiate 12%
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onRequestCheckout}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-negotiate px-3 text-sm font-semibold text-negotiate-on transition-colors duration-[var(--duration-fast)] hover:bg-negotiate-hover disabled:opacity-60"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Checkout
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask the agent network to search, compare, or negotiate…"
            aria-label="Message Agent Concierge"
            className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-control-border bg-canvas px-3 text-sm text-ink placeholder:text-ink-subtle focus-visible:border-brand focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send message to concierge"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-brand text-brand-on transition-colors duration-[var(--duration-fast)] hover:bg-brand-hover disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </aside>
  );
}
