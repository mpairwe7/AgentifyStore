import { useId, useState } from 'react';
import { ChevronDown, ChevronUp, Network, ShieldAlert } from 'lucide-react';
import type { TraceRecord } from '../runtime/orchestrator';

interface NeuroSanGraphProps {
  readonly latestTrace: TraceRecord | undefined;
}

interface GraphNode {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly gated?: boolean;
}

const AGENTS: readonly GraphNode[] = [
  { id: 'store_concierge', label: 'store_concierge', x: 120, y: 12, w: 120 },
  { id: 'catalog_specialist', label: 'catalog', x: 6, y: 66, w: 76 },
  { id: 'negotiation_agent', label: 'negotiate', x: 88, y: 66, w: 78 },
  { id: 'peer_federator', label: 'peers', x: 172, y: 66, w: 94 },
  { id: 'checkout_guardian', label: 'checkout', x: 272, y: 66, w: 82, gated: true },
];

const TOOLS: readonly GraphNode[] = [
  { id: 'search_catalog', label: 'search/cart', x: 6, y: 118, w: 76 },
  { id: 'evaluate_negotiation', label: 'floor check', x: 88, y: 118, w: 78 },
  { id: 'invoke_peer_capability', label: 'sly_data gate', x: 172, y: 118, w: 94, gated: true },
  { id: 'build_checkout_quote', label: 'AP2 sign', x: 272, y: 118, w: 82, gated: true },
];

const EDGES: readonly { from: string; to: string }[] = [
  { from: 'store_concierge', to: 'catalog_specialist' },
  { from: 'store_concierge', to: 'negotiation_agent' },
  { from: 'store_concierge', to: 'peer_federator' },
  { from: 'store_concierge', to: 'checkout_guardian' },
  { from: 'catalog_specialist', to: 'search_catalog' },
  { from: 'negotiation_agent', to: 'evaluate_negotiation' },
  { from: 'peer_federator', to: 'invoke_peer_capability' },
  { from: 'checkout_guardian', to: 'build_checkout_quote' },
];

function findNode(id: string): GraphNode | undefined {
  return AGENTS.find((n) => n.id === id) ?? TOOLS.find((n) => n.id === id);
}

export function NeuroSanGraph({ latestTrace }: NeuroSanGraphProps) {
  const [expanded, setExpanded] = useState(true);
  const panelId = useId();
  const activeAgents = new Set(latestTrace?.agentHops ?? ['store_concierge']);
  const activeTools = new Set(
    (latestTrace?.toolCalls ?? []).map((t) => {
      if (t.startsWith('invoke_peer_capability')) return 'invoke_peer_capability';
      if (t === 'add_to_cart' || t === 'compare_products') return 'search_catalog';
      if (t === 'finalize_checkout') return 'build_checkout_quote';
      return t;
    }),
  );
  const blocked = latestTrace?.outcome === 'blocked_guardrail';
  const graphAriaLabel = blocked
    ? `Neuro SAN topology blocked by guardrail ${latestTrace.guardrailTriggered ?? 'policy'}`
    : `Neuro SAN topology with active hops: ${[...activeAgents].join(', ')}`;

  return (
    <div className="border-b border-line bg-canvas/60 px-4 py-1.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="flex min-h-[44px] w-full items-center justify-between text-xs font-semibold text-ink-muted transition-colors hover:text-ink"
      >
        <span className="inline-flex items-center gap-1.5">
          <Network className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          Live Neuro SAN Topology
          {blocked && (
            <span className="inline-flex items-center gap-1 rounded border border-danger-border bg-danger-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-danger-ink">
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
              {latestTrace.guardrailTriggered}
            </span>
          )}
        </span>
        {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
      </button>

      {expanded && (
        <div id={panelId} className="overflow-x-auto pb-2">
          <svg
            viewBox="0 0 360 150"
            className="h-auto w-full min-w-[320px]"
            role="img"
            aria-label={graphAriaLabel}
          >
            {EDGES.map((edge) => {
              const from = findNode(edge.from);
              const to = findNode(edge.to);
              if (!from || !to) return null;
              const isEdgeActive =
                !blocked &&
                activeAgents.has(from.id) &&
                (activeAgents.has(to.id) || activeTools.has(to.id));
              const stroke = isEdgeActive
                ? to.gated
                  ? 'var(--color-negotiate)'
                  : 'var(--color-brand)'
                : 'var(--color-line-strong)';
              return (
                <line
                  key={`${edge.from}-${edge.to}`}
                  x1={from.x + from.w / 2}
                  y1={from.y + 24}
                  x2={to.x + to.w / 2}
                  y2={to.y}
                  stroke={stroke}
                  strokeWidth={isEdgeActive ? 2 : 1.2}
                  strokeDasharray={to.gated ? '3 2' : undefined}
                />
              );
            })}

            {AGENTS.map((node) => {
              const active = activeAgents.has(node.id);
              const isBlockedRoot = blocked && node.id === 'store_concierge';
              const fill = isBlockedRoot
                ? 'var(--color-danger-soft)'
                : active
                  ? node.gated
                    ? 'var(--color-negotiate-soft)'
                    : 'var(--color-brand-soft)'
                  : 'var(--color-surface)';
              const stroke = isBlockedRoot
                ? 'var(--color-danger)'
                : active
                  ? node.gated
                    ? 'var(--color-negotiate)'
                    : 'var(--color-brand)'
                  : 'var(--color-line-strong)';
              const textColor = isBlockedRoot
                ? 'var(--color-danger-ink)'
                : active
                  ? node.gated
                    ? 'var(--color-negotiate-ink)'
                    : 'var(--color-brand-ink)'
                  : 'var(--color-ink-muted)';
              return (
                <g key={node.id}>
                  <rect
                    x={node.x}
                    y={node.y}
                    width={node.w}
                    height={24}
                    rx={6}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={active ? 1.8 : 1}
                  />
                  <text
                    x={node.x + node.w / 2}
                    y={node.y + 15.5}
                    textAnchor="middle"
                    fill={textColor}
                    fontSize="9.5"
                    fontFamily="var(--font-mono)"
                    fontWeight={active ? 600 : 500}
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}

            {TOOLS.map((node) => {
              const active = !blocked && activeTools.has(node.id);
              const fill = active
                ? node.gated
                  ? 'var(--color-negotiate-soft)'
                  : 'var(--color-brand-soft)'
                : 'var(--color-surface-muted)';
              const stroke = active
                ? node.gated
                  ? 'var(--color-negotiate)'
                  : 'var(--color-brand)'
                : 'var(--color-line)';
              const textColor = active
                ? node.gated
                  ? 'var(--color-negotiate-ink)'
                  : 'var(--color-brand-ink)'
                : 'var(--color-ink-subtle)';
              return (
                <g key={node.id}>
                  <rect
                    x={node.x}
                    y={node.y}
                    width={node.w}
                    height={22}
                    rx={5}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={active ? 1.5 : 1}
                  />
                  <text
                    x={node.x + node.w / 2}
                    y={node.y + 14}
                    textAnchor="middle"
                    fill={textColor}
                    fontSize="8.5"
                    fontFamily="var(--font-mono)"
                    fontWeight={active ? 600 : 400}
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
