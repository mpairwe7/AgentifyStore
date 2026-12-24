import { useState } from 'react';
import { Globe, Plus, ShieldAlert, ShieldCheck, ShieldOff, Zap } from 'lucide-react';
import type { PeerConsentGrant, PeerFirewallReport, PeerLinkDescriptor } from '../runtime/peers';
import type { ManifestVerificationResult } from '../crypto/jws';

interface PeerFederationPanelProps {
  readonly peers: readonly PeerLinkDescriptor[];
  readonly consents: ReadonlyMap<string, PeerConsentGrant>;
  readonly verifications: ReadonlyMap<string, ManifestVerificationResult>;
  readonly lastFirewallReport: PeerFirewallReport | null;
  readonly busyPeerId: string | null;
  readonly statusMessage: string | null;
  readonly errorMessage: string | null;
  readonly onGrantConsent: (peerId: string) => void;
  readonly onRevokeConsent: (peerId: string) => void;
  readonly onTestPeer: (peerId: string) => void;
  readonly onAddCustomPeer: (url: string) => void;
}

export function PeerFederationPanel({
  peers,
  consents,
  verifications,
  lastFirewallReport,
  busyPeerId,
  statusMessage,
  errorMessage,
  onGrantConsent,
  onRevokeConsent,
  onTestPeer,
  onAddCustomPeer,
}: PeerFederationPanelProps) {
  const [customUrl, setCustomUrl] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customUrl.trim()) return;
    onAddCustomPeer(customUrl.trim());
    setCustomUrl('');
  };

  return (
    <section aria-label="Peer Agent Networks" className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-line bg-surface p-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Peer Agent Networks</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Declared in <span className="font-mono text-xs">/links.json</span>. Every peer requires Ed25519 signature verification and explicit visitor consent before any capability runs.
          </p>
        </div>
        <form onSubmit={handleAdd} className="flex w-full gap-2 sm:w-auto sm:min-w-[340px]">
          <input
            type="url"
            value={customUrl}
            onChange={(e) => setCustomUrl(e.target.value)}
            placeholder="https://peer.example/agent-manifest.json"
            aria-label="Custom peer manifest URL"
            className="min-h-[44px] flex-1 rounded-lg border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-subtle focus:border-brand focus:outline-none"
          />
          <button
            type="submit"
            disabled={!customUrl.trim()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Load Peer
          </button>
        </form>
      </div>

      {statusMessage && (
        <div role="status" className="rounded-lg border border-brand-border bg-brand-soft px-4 py-3 text-sm font-medium text-emerald-950">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {peers.map((peer) => {
          const consent = consents.get(peer.id);
          const verification = verifications.get(peer.id);
          const busy = busyPeerId === peer.id;

          return (
            <article key={peer.id} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-muted text-ink">
                    <Globe className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold text-ink">{peer.name}</h2>
                    <p className="font-mono text-xs text-ink-subtle">{peer.manifest_url}</p>
                  </div>
                </div>
                {consent ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-hover">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Consented
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1 text-xs font-semibold text-ink-muted">
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    Consent Required
                  </span>
                )}
              </div>

              <p className="text-sm text-ink-muted">{peer.description}</p>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="font-semibold text-ink">Origin Policy</dt>
                  <dd className="mt-0.5 font-mono text-ink-muted">{peer.origin}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-ink">Signature Status</dt>
                  <dd className="mt-0.5 font-mono text-ink-muted">
                    {verification ? (verification.ok ? `Valid (${verification.alg ?? 'EdDSA'})` : verification.reason ?? 'Invalid') : 'Verified on consent'}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-1.5">
                {peer.requested_scopes.map((scope) => (
                  <span key={scope} className="rounded bg-canvas px-2 py-1 font-mono text-xs text-ink-muted border border-line">
                    {scope}
                  </span>
                ))}
              </div>

              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                {consent ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onTestPeer(peer.id)}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                    >
                      <Zap className="h-4 w-4" aria-hidden="true" />
                      {busy ? 'Calling Peer…' : `Run ${peer.capabilities[0] ?? 'capability'}`}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRevokeConsent(peer.id)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-4 text-sm font-semibold text-ink-muted hover:border-danger hover:text-danger"
                    >
                      <ShieldOff className="h-4 w-4" aria-hidden="true" />
                      Revoke
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onGrantConsent(peer.id)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-negotiate px-4 text-sm font-semibold text-white hover:bg-negotiate-hover disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    {busy ? 'Verifying Ed25519…' : 'Verify Signature & Grant Consent'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
        <h2 className="text-lg font-semibold text-ink">sly_data Privacy Firewall Audit</h2>
        <p className="text-sm text-ink-muted">
          Before every peer call, AgentifyStore strips private keys, Otari virtual keys, payment tokens, shipping addresses, and customer emails.
        </p>
        {lastFirewallReport ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-danger">
                Stripped Keys ({lastFirewallReport.redactedKeys.length})
              </p>
              <pre className="overflow-x-auto rounded-lg bg-danger-soft p-3 font-mono text-xs text-red-900">
                {JSON.stringify(
                  {
                    peerId: lastFirewallReport.peerId,
                    capability: lastFirewallReport.capability,
                    redactedKeys: lastFirewallReport.redactedKeys,
                    secretValueHits: lastFirewallReport.secretValueHits,
                  },
                  null,
                  2,
                )}
              </pre>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-semibold text-brand-hover">
                Allowed Outbound Payload
              </p>
              <pre className="overflow-x-auto rounded-lg bg-brand-soft p-3 font-mono text-xs text-emerald-950">
                {JSON.stringify(lastFirewallReport.allowedPayload, null, 2)}
              </pre>
            </div>
          </div>
        ) : (
          <p className="rounded-lg bg-canvas px-4 py-3 text-sm text-ink-subtle">
            Grant consent and invoke a peer capability above to inspect a live firewall diff.
          </p>
        )}
      </div>
    </section>
  );
}
