import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Download, FileCode2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { verifySignedManifest, type JwksDocument, type ManifestVerificationResult } from '../crypto/jws';
import { auditAgenticSite, type OawConformanceReport } from '../runtime/conformance';
import type { WebMcpRegistrationStatus } from '../runtime/webmcp';
import { downloadJsonFile } from '../utils/download';

interface ProtocolTab {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly signed: boolean;
}

const DEFAULT_TAB: ProtocolTab = { id: 'oaw', label: 'OAW Manifest', path: '/agent-manifest.json', signed: true };

const TABS: readonly ProtocolTab[] = [
  DEFAULT_TAB,
  { id: 'links', label: 'links.json', path: '/links.json', signed: true },
  { id: 'hocon', label: 'Neuro SAN HOCON', path: '/networks/agentify_store.hocon', signed: false },
  { id: 'a2a', label: 'A2A Agent Card', path: '/.well-known/agent-card.json', signed: true },
  { id: 'ucp', label: 'UCP 2026-08-25', path: '/.well-known/ucp', signed: true },
  { id: 'catalog', label: 'AI Catalog', path: '/.well-known/ai-catalog.json', signed: true },
  { id: 'ard', label: 'ARD 1.0', path: '/.well-known/ard.json', signed: true },
  { id: 'facts', label: 'AgentFacts (KYA)', path: '/.well-known/agentfacts.json', signed: true },
];

interface ProtocolInspectorPanelProps {
  readonly webMcpStatus: WebMcpRegistrationStatus | null;
}

export function ProtocolInspectorPanel({ webMcpStatus }: ProtocolInspectorPanelProps) {
  const [activeId, setActiveId] = useState<string>('oaw');
  const [contents, setContents] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, ManifestVerificationResult>>({});
  const [tamperSimulated, setTamperSimulated] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [auditUrl, setAuditUrl] = useState('');
  const [auditReport, setAuditReport] = useState<OawConformanceReport | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const auditRequestIdRef = useRef(0);

  const runConformanceAudit = useCallback(async (targetOrigin: string) => {
    const requestId = auditRequestIdRef.current + 1;
    auditRequestIdRef.current = requestId;
    setAuditing(true);
    setAuditError(null);
    try {
      const report = await auditAgenticSite(targetOrigin);
      if (auditRequestIdRef.current !== requestId) return;
      setAuditReport(report);
    } catch (error) {
      if (auditRequestIdRef.current !== requestId) return;
      setAuditError(error instanceof Error ? error.message : 'Conformance audit failed');
    } finally {
      if (auditRequestIdRef.current === requestId) {
        setAuditing(false);
      }
    }
  }, []);

  useEffect(() => {
    void runConformanceAudit('');
  }, [runConformanceAudit]);

  const loadAndVerifyAll = useCallback(async (simulateTamper: boolean) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setVerifying(true);
    setFetchError(null);
    try {
      const jwksRes = await fetch('/.well-known/jwks.json');
      if (!jwksRes.ok) throw new Error(`Failed to fetch /.well-known/jwks.json (${jwksRes.status})`);
      const jwks = (await jwksRes.json()) as JwksDocument;

      const nextContents: Record<string, string> = {};
      const nextResults: Record<string, ManifestVerificationResult> = {};

      await Promise.all(
        TABS.map(async (tab) => {
          try {
            const res = await fetch(tab.path);
            if (!res.ok) {
              nextContents[tab.id] = `HTTP ${res.status} fetching ${tab.path}`;
              if (tab.signed) {
                nextResults[tab.id] = { ok: false, reason: `HTTP ${res.status}` };
              }
              return;
            }
            const rawText = await res.text();
            nextContents[tab.id] = rawText;

            if (tab.signed) {
              const parsed = JSON.parse(rawText) as Record<string, unknown>;
              const candidate =
                simulateTamper && tab.id === 'oaw'
                  ? { ...parsed, description: `${String(parsed['description'] ?? '')} [TAMPERED]` }
                  : parsed;
              nextResults[tab.id] = await verifySignedManifest(candidate, jwks);
            }
          } catch (error) {
            if (!nextContents[tab.id]) {
              nextContents[tab.id] = error instanceof Error ? error.message : 'Failed to load artifact';
            }
            if (tab.signed) {
              nextResults[tab.id] = {
                ok: false,
                reason: error instanceof Error ? error.message : 'Invalid JSON or verification error',
              };
            }
          }
        }),
      );

      if (requestIdRef.current !== requestId) return;
      setContents(nextContents);
      setResults(nextResults);
    } catch (error) {
      if (requestIdRef.current !== requestId) return;
      setFetchError(error instanceof Error ? error.message : 'Verification error');
    } finally {
      if (requestIdRef.current === requestId) {
        setVerifying(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadAndVerifyAll(tamperSimulated);
  }, [loadAndVerifyAll, tamperSimulated]);

  const activeTab = TABS.find((t) => t.id === activeId) ?? DEFAULT_TAB;
  const activeResult = results[activeTab.id];
  const signedTabs = TABS.filter((t) => t.signed);
  const validCount = signedTabs.filter((t) => results[t.id]?.ok).length;

  return (
    <section aria-label="Protocols and cryptographic trust inspector" className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-line bg-surface p-5 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Protocols & Cryptographic Trust</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Live Ed25519 + RFC 8785 JCS verification executed in your browser against <span className="font-mono text-xs">/.well-known/jwks.json</span>.{' '}
            <span className="tabular-nums font-semibold text-ink">
              {validCount}/{signedTabs.length}
            </span>{' '}
            manifests valid.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTamperSimulated((prev) => !prev)}
            aria-pressed={tamperSimulated}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors ${
              tamperSimulated
                ? 'border-danger bg-danger-soft text-danger'
                : 'border-line bg-canvas text-ink hover:bg-surface-muted'
            }`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            {tamperSimulated ? 'Tamper Active (1 byte changed)' : 'Simulate Tamper'}
          </button>
          <button
            type="button"
            disabled={verifying}
            onClick={() => void loadAndVerifyAll(tamperSimulated)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${verifying ? 'animate-spin' : ''}`} aria-hidden="true" />
            Verify All Signatures
          </button>
        </div>
      </div>

      {fetchError && (
        <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger">
          {fetchError}
        </div>
      )}

      <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="h-5 w-5 text-brand" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold text-ink">OAW 0.3 Conformance Auditor</h2>
              <p className="text-xs text-ink-muted">
                {auditReport
                  ? `${auditReport.stageOnePass ? 'Stage 1 PASS' : 'Stage 1 FAIL'} · ${auditReport.passedCount}/${auditReport.totalCount} (${auditReport.scorePct}%) on ${auditReport.origin}`
                  : 'Running deterministic conformance suite…'}
              </p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runConformanceAudit(auditUrl.trim());
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={auditUrl}
              onChange={(e) => setAuditUrl(e.target.value)}
              placeholder="Leave blank for this store, or https://other-oaw.example"
              aria-label="Open Agentic Web origin URL to audit"
              className="min-h-[40px] w-full sm:w-72 rounded-lg border border-line bg-canvas px-3 font-mono text-xs text-ink placeholder:text-ink-subtle focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={auditing}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {auditing ? 'Auditing…' : 'Run Audit'}
            </button>
            {auditReport && (
              <button
                type="button"
                onClick={() => downloadJsonFile('oaw-conformance-report.json', auditReport)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export JSON
              </button>
            )}
          </form>
        </div>

        {auditError && (
          <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
            {auditError}
          </p>
        )}

        {auditReport && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {auditReport.checks.map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
              >
                {item.status === 'pass' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                ) : item.status === 'info' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{item.label}</p>
                  <p className="mt-0.5 text-[11px] text-ink-muted break-words">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="flex flex-wrap gap-1 border-b border-line bg-canvas p-2" role="tablist" aria-label="Protocol manifests">
          {TABS.map((tab) => {
            const active = tab.id === activeId;
            const res = results[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveId(tab.id)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-surface text-ink border border-line shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.signed && res && (
                  res.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                  )
                )}
                {!tab.signed && <FileCode2 className="h-3.5 w-3.5 text-ink-subtle" aria-hidden="true" />}
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-xs">
          <span className="font-mono text-ink-muted">{activeTab.path}</span>
          {activeTab.signed && activeResult ? (
            activeResult.ok ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-brand-hover">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Verified ({activeResult.alg} · kid: {activeResult.kid})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-danger">
                <XCircle className="h-4 w-4" aria-hidden="true" />
                Rejected: {activeResult.reason}
              </span>
            )
          ) : (
            <span className="text-ink-subtle">Declarative Neuro SAN source</span>
          )}
        </div>

        <pre className="max-h-[440px] overflow-auto bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
          {contents[activeTab.id] ?? 'Loading artifact…'}
        </pre>
      </div>

      <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-ink">W3C WebMCP Registration (document.modelContext)</h2>
            <p className="text-sm text-ink-muted">
              Uses the late-2026 <span className="font-mono text-xs">document.modelContext.registerTool</span> specification with <span className="font-mono text-xs">AbortSignal</span> teardown.
            </p>
          </div>
          <span className="rounded-md bg-brand-soft px-2.5 py-1 font-mono text-xs font-semibold text-brand-hover">
            {webMcpStatus?.mode ?? 'initializing'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs font-semibold text-ink-subtle">
                <th className="py-2 pr-4">Tool Name</th>
                <th className="py-2 pr-4">Description</th>
                <th className="py-2 pr-4">Mode</th>
                <th className="py-2">Human Gate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(webMcpStatus?.tools ?? []).map((tool) => (
                <tr key={tool.name}>
                  <td className="py-2.5 pr-4 font-mono text-xs font-medium text-ink">{tool.name}</td>
                  <td className="py-2.5 pr-4 text-ink-muted">{tool.description}</td>
                  <td className="py-2.5 pr-4 text-xs text-ink-muted">
                    {tool.readOnlyHint ? 'Read-only' : 'State-mutating'}
                  </td>
                  <td className="py-2.5 text-xs font-semibold">
                    {tool.requiresApproval ? (
                      <span className="text-negotiate">Required (AP2)</span>
                    ) : (
                      <span className="text-brand-hover">Autonomous</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
