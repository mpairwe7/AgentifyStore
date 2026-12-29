import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Download, FileCode2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { isPlainObject, verifySignedManifest, type JwksDocument, type ManifestVerificationResult } from '../crypto/jws';
import { useRovingKeys } from '../hooks/useRovingKeys';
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
  const [verifiedTamper, setVerifiedTamper] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [auditUrl, setAuditUrl] = useState('');
  const [auditReport, setAuditReport] = useState<OawConformanceReport | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [mcpProbe, setMcpProbe] = useState<{ busy: boolean; ok?: boolean; detail?: string }>({ busy: false });
  const requestIdRef = useRef(0);
  const auditRequestIdRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const panelPrefix = useId();
  const { registerRef, handleKeyDown } = useRovingKeys(
    TABS.map((t) => t.id),
    setActiveId,
  );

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
      const jwksRaw: unknown = await jwksRes.json();
      if (!isPlainObject(jwksRaw) || !Array.isArray(jwksRaw['keys'])) {
        throw new Error('Invalid /.well-known/jwks.json structure');
      }
      const jwks: JwksDocument = { keys: jwksRaw['keys'] as JwksDocument['keys'] };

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
            if (tab.signed) {
              const parsed = JSON.parse(rawText) as Record<string, unknown>;
              const candidate =
                simulateTamper && tab.id === 'oaw'
                  ? { ...parsed, description: `${String(parsed['description'] ?? '')} [TAMPERED]` }
                  : parsed;
              nextContents[tab.id] =
                simulateTamper && tab.id === 'oaw' ? JSON.stringify(candidate, null, 2) : rawText;
              nextResults[tab.id] = await verifySignedManifest(candidate, jwks);
            } else {
              nextContents[tab.id] = rawText;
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
      setVerifiedTamper(simulateTamper);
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
  const activeTabDomId = `${panelPrefix}-tab-${activeTab.id}`;
  const activePanelDomId = `${panelPrefix}-panel`;

  return (
    <section aria-label="Protocols and cryptographic trust inspector" className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-line bg-surface p-5 shadow-xs lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Protocols & Cryptographic Trust</h1>
          <p className="mt-1 max-w-[68ch] text-sm text-ink-muted">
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
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors duration-[var(--duration-fast)] ${
              tamperSimulated
                ? 'border-danger bg-danger-soft text-danger-ink'
                : 'border-control-border bg-canvas text-ink hover:bg-surface-muted'
            }`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            {tamperSimulated ? 'Tamper Active ([TAMPERED] appended)' : 'Simulate Tamper'}
          </button>
          <button
            type="button"
            disabled={verifying}
            onClick={() => void loadAndVerifyAll(tamperSimulated)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${verifying ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
            Verify All Signatures
          </button>
        </div>
      </div>

      {fetchError && (
        <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger-ink">
          {fetchError}
        </div>
      )}

      <div className="space-y-4 rounded-xl border border-line bg-surface p-5 shadow-xs">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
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
            className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto"
          >
            <input
              type="text"
              value={auditUrl}
              onChange={(e) => setAuditUrl(e.target.value)}
              placeholder="Blank for this store, or https://other-oaw.example"
              aria-label="Open Agentic Web origin URL to audit"
              className="min-h-[44px] w-full min-w-0 rounded-lg border border-control-border bg-canvas px-3 font-mono text-xs text-ink placeholder:text-ink-subtle focus-visible:border-brand focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:w-72"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={auditing}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-brand-on transition-colors hover:bg-brand-hover disabled:opacity-60 sm:flex-none"
              >
                {auditing ? 'Auditing…' : 'Run Audit'}
              </button>
              {auditReport && (
                <button
                  type="button"
                  onClick={() => downloadJsonFile('oaw-conformance-report.json', auditReport)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-control-border bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export JSON
                </button>
              )}
            </div>
          </form>
        </div>

        {auditError && (
          <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
            {auditError}
          </p>
        )}

        {auditing && !auditReport ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-16 rounded-lg border border-line bg-surface-muted motion-safe:animate-pulse" />
            ))}
          </div>
        ) : (
          auditReport && (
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
                    <p className="mt-0.5 break-words text-[11px] text-ink-muted">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
        <div
          className="flex flex-nowrap gap-1 overflow-x-auto border-b border-line bg-canvas p-2"
          role="tablist"
          aria-label="Protocol manifests"
        >
          {TABS.map((tab, idx) => {
            const active = tab.id === activeId;
            const res = results[tab.id];
            return (
              <button
                key={tab.id}
                id={`${panelPrefix}-tab-${tab.id}`}
                ref={registerRef(tab.id)}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={activePanelDomId}
                tabIndex={active ? 0 : -1}
                onClick={() => setActiveId(tab.id)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors duration-[var(--duration-fast)] ${
                  active
                    ? 'border border-control-border bg-surface text-ink'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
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

        <div
          id={activePanelDomId}
          role="tabpanel"
          aria-labelledby={activeTabDomId}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-xs">
            <span className="font-mono text-ink-muted">{activeTab.path}</span>
            {activeTab.signed && activeResult ? (
              activeResult.ok ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-brand-ink">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Verified ({activeResult.alg} · kid: {activeResult.kid})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-semibold text-danger-ink">
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  Rejected: {activeResult.reason}
                </span>
              )
            ) : (
              <span className="text-ink-subtle">Declarative Neuro SAN source</span>
            )}
          </div>

          {verifiedTamper && activeTab.id === 'oaw' && activeResult && !activeResult.ok ? (
            <p role="status" className="border-b border-danger-border bg-danger-soft px-4 py-2 text-xs font-medium text-danger-ink">
              Simulated mutation active: appended <span className="font-mono">[TAMPERED]</span> to <span className="font-mono">description</span> below; Ed25519 verification rejected the modified payload.
            </p>
          ) : tamperSimulated && !verifiedTamper && activeTab.id === 'oaw' ? (
            <p role="status" className="border-b border-line bg-canvas px-4 py-2 text-xs font-medium text-ink-muted">
              {verifying
                ? 'Applying simulated tamper and re-verifying against JWKS…'
                : 'Simulated tamper has not been verified (artifact load failed); showing previous verified payload.'}
            </p>
          ) : null}
          <pre
            tabIndex={0}
            role="region"
            aria-label={`Contents of ${activeTab.path}`}
            className="max-h-[440px] overflow-auto bg-code-bg p-4 font-mono text-xs leading-relaxed text-code-ink"
          >
            {contents[activeTab.id] ?? 'Loading artifact…'}
          </pre>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-line bg-surface p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-ink">W3C WebMCP Registration (document.modelContext)</h2>
            <p className="text-sm text-ink-muted">
              Uses the late-2026 <span className="font-mono text-xs">document.modelContext.registerTool</span> specification with <span className="font-mono text-xs">AbortSignal</span> teardown, plus a live remote <span className="font-mono text-xs">POST /mcp</span> JSON-RPC 2.0 endpoint.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={mcpProbe.busy}
              onClick={() => {
                setMcpProbe({ busy: true });
                void (async () => {
                  try {
                    const signal = AbortSignal.timeout(8000);
                    const initRes = await fetch('/mcp', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
                      signal,
                    });
                    if (!initRes.ok) {
                      if (!mountedRef.current) return;
                      setMcpProbe({ busy: false, ok: false, detail: `HTTP ${initRes.status} (static preview without /mcp route)` });
                      return;
                    }
                    const initJson = (await initRes.json()) as { result?: { protocolVersion?: string }; error?: { message?: string } };
                    if (initJson.error) {
                      if (!mountedRef.current) return;
                      setMcpProbe({ busy: false, ok: false, detail: `MCP initialize error: ${initJson.error.message ?? 'unknown'}` });
                      return;
                    }
                    const listRes = await fetch('/mcp', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
                      signal,
                    });
                    if (!listRes.ok) {
                      if (!mountedRef.current) return;
                      setMcpProbe({ busy: false, ok: false, detail: `HTTP ${listRes.status} calling tools/list` });
                      return;
                    }
                    const listJson = (await listRes.json()) as { result?: { tools?: { name: string }[] }; error?: { message?: string } };
                    if (listJson.error) {
                      if (!mountedRef.current) return;
                      setMcpProbe({ busy: false, ok: false, detail: `MCP tools/list error: ${listJson.error.message ?? 'unknown'}` });
                      return;
                    }
                    const names = (listJson.result?.tools ?? []).map((t) => t.name).join(', ');
                    if (!mountedRef.current) return;
                    setMcpProbe({
                      busy: false,
                      ok: true,
                      detail: `Live /mcp OK (protocol ${initJson.result?.protocolVersion ?? 'unknown'}): ${names}`,
                    });
                  } catch {
                    if (!mountedRef.current) return;
                    setMcpProbe({ busy: false, ok: false, detail: 'Unable to reach /mcp endpoint in this environment.' });
                  }
                })();
              }}
              className="inline-flex min-h-[44px] items-center rounded-lg border border-control-border bg-canvas px-3 text-xs font-semibold text-ink hover:border-brand hover:text-brand-ink disabled:opacity-60"
            >
              {mcpProbe.busy ? 'Probing /mcp…' : 'Probe Live /mcp'}
            </button>
            <span className="rounded-md border border-brand-border bg-brand-soft px-2.5 py-1 font-mono text-xs font-semibold text-brand-ink">
              {webMcpStatus?.mode ?? 'initializing'}
            </span>
          </div>
        </div>
        {mcpProbe.detail && (
          <p
            role="status"
            className={`rounded-lg border px-3 py-2 font-mono text-xs ${
              mcpProbe.ok
                ? 'border-brand-border bg-brand-soft text-brand-ink'
                : 'border-line bg-canvas text-ink-muted'
            }`}
          >
            {mcpProbe.detail}
          </p>
        )}

        <div
          tabIndex={0}
          role="region"
          aria-label="WebMCP registered tools table"
          className="overflow-x-auto"
        >
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs font-semibold text-ink-subtle">
                <th scope="col" className="py-2 pr-4">Tool Name</th>
                <th scope="col" className="py-2 pr-4">Description</th>
                <th scope="col" className="py-2 pr-4">Mode</th>
                <th scope="col" className="py-2">Human Gate</th>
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
                      <span className="text-negotiate-ink">Required (AP2)</span>
                    ) : (
                      <span className="text-brand-ink">Autonomous</span>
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
