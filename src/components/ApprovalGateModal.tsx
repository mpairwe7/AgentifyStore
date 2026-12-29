import { useEffect, useId, useRef, useState } from 'react';
import { Check, CheckCircle2, ChevronDown, Copy, Database, Download, Lock, ShieldCheck, X } from 'lucide-react';
import { formatUsd, type OrderReceipt } from '../domain/types';
import { useClipboardCopy } from '../hooks/useClipboardCopy';
import { useDialogFocus } from '../hooks/useDialogFocus';
import type { PendingApprovalRequest } from '../runtime/orchestrator';
import { downloadJsonFile } from '../utils/download';

interface ApprovalGateModalProps {
  readonly pending: PendingApprovalRequest | null;
  readonly completedReceipt: OrderReceipt | null;
  readonly signing: boolean;
  readonly error: string | null;
  readonly receiptNeonSync?: {
    readonly state: 'idle' | 'syncing' | 'synced' | 'local' | 'error';
    readonly orderId?: string;
    readonly message: string | null;
  };
  readonly onVerifyReplayGuard?: (receipt: OrderReceipt) => Promise<{ blocked: boolean; detail: string }>;
  readonly onQuickAssemble?: () => void;
  readonly onApproveAndSign: (paymentMethodLabel: string) => void;
  readonly onDecline: () => void;
  readonly onCloseReceipt: () => void;
}

const PAYMENT_RAILS = [
  'Demo Card · Visa 4242 (sandbox)',
  'Demo Bank · ACH Instant Sandbox',
  'VaultSig Hardware Token (sim)',
] as const;

export function ApprovalGateModal({
  pending,
  completedReceipt,
  signing,
  error,
  receiptNeonSync,
  onVerifyReplayGuard,
  onQuickAssemble,
  onApproveAndSign,
  onDecline,
  onCloseReceipt,
}: ApprovalGateModalProps) {
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_RAILS[0]);
  const [replayProof, setReplayProof] = useState<{ checking: boolean; blocked?: boolean; detail?: string }>({ checking: false });
  const activeOrderIdRef = useRef<string | undefined>(undefined);
  activeOrderIdRef.current = completedReceipt?.orderId;
  const { copied: hashCopied, copyError, copy: copyHash } = useClipboardCopy();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const descId = useId();
  const receiptDescId = useId();

  useEffect(() => {
    setReplayProof({ checking: false });
  }, [completedReceipt?.orderId]);

  const phase = completedReceipt ? 'receipt' : pending ? 'pending' : error ? 'error' : 'closed';
  const isOpen = phase !== 'closed';

  useDialogFocus(
    isOpen,
    dialogRef,
    () => {
      if (completedReceipt) onCloseReceipt();
      else onDecline();
    },
    { initialFocusRef: dialogRef, closeDisabled: signing },
  );

  useEffect(() => {
    if (isOpen && dialogRef.current) {
      dialogRef.current.scrollTop = 0;
      dialogRef.current.focus({ preventScroll: true });
    }
  }, [isOpen, phase]);

  if (!isOpen) return null;

  if (!pending && !completedReceipt && error) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-0 sm:items-center sm:p-4" role="presentation">
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="Checkout quote error"
          className="w-full max-w-md space-y-4 rounded-t-2xl border border-line bg-surface p-6 shadow-2xl overscroll-contain safe-bottom sm:rounded-xl sm:pb-6"
        >
          <h2 className="text-lg font-semibold text-ink">Unable to Open Checkout Gate</h2>
          <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">
            {error}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onDecline}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-control-border bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
            >
              Dismiss
            </button>
            {onQuickAssemble && /empty cart/i.test(error) && (
              <button
                type="button"
                onClick={onQuickAssemble}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover"
              >
                Assemble Demo Kit
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (completedReceipt) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-0 sm:items-center sm:p-4" role="presentation">
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="Order verified and confirmed"
          aria-describedby={receiptDescId}
          className="max-h-[92dvh] w-full max-w-xl space-y-5 overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-2xl overscroll-contain safe-bottom sm:rounded-xl sm:p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-xl font-semibold text-ink">Order Confirmed & AP2 Verified</h2>
                <p className="font-mono text-xs text-ink-subtle">{completedReceipt.orderId}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseReceipt}
              aria-label="Close confirmation"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div
            id={receiptDescId}
            className="space-y-1 rounded-lg border border-brand-border bg-brand-soft p-4 text-sm text-brand-ink"
          >
            <p className="font-semibold">Both ECDSA P-256 AP2 mandates verified deterministically.</p>
            <p className="font-mono text-xs break-all">Mandate ID: {completedReceipt.mandateId}</p>
            <p className="font-mono text-xs break-all">Quote SHA-256: {completedReceipt.quoteHash}</p>
          </div>

          {receiptNeonSync &&
            receiptNeonSync.state !== 'idle' &&
            (!receiptNeonSync.orderId || receiptNeonSync.orderId === completedReceipt.orderId) && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
                receiptNeonSync.state === 'synced'
                  ? 'border-brand-border bg-brand-soft text-brand-ink'
                  : receiptNeonSync.state === 'error'
                    ? 'border-danger-border bg-danger-soft text-danger-ink'
                    : 'border-line bg-canvas text-ink-muted'
              }`}
            >
              <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {receiptNeonSync.message}
              </span>
              {onVerifyReplayGuard && (
                <button
                  type="button"
                  disabled={replayProof.checking || receiptNeonSync.state === 'syncing'}
                  onClick={() => {
                    const targetOrderId = completedReceipt.orderId;
                    setReplayProof({ checking: true });
                    void onVerifyReplayGuard(completedReceipt)
                      .then((res) => {
                        if (activeOrderIdRef.current !== targetOrderId) return;
                        setReplayProof({ checking: false, blocked: res.blocked, detail: res.detail });
                      })
                      .catch((err) => {
                        if (activeOrderIdRef.current !== targetOrderId) return;
                        setReplayProof({
                          checking: false,
                          blocked: false,
                          detail: err instanceof Error ? err.message : 'Replay verification failed.',
                        });
                      });
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-control-border bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-60"
                >
                  {replayProof.checking ? 'Checking…' : 'Verify Replay Block'}
                </button>
              )}
            </div>
          )}

          {replayProof.detail && (
            <p
              role="status"
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                replayProof.blocked
                  ? 'border-brand-border bg-brand-soft text-brand-ink'
                  : 'border-danger-border bg-danger-soft text-danger-ink'
              }`}
            >
              {replayProof.detail}
            </p>
          )}

          <dl className="divide-y divide-line text-sm">
            {completedReceipt.lines.map((line) => (
              <div key={line.productId} className="flex items-baseline justify-between gap-3 py-2">
                <dt className="min-w-0 text-ink">
                  {line.name} <span className="tabular-nums text-ink-subtle">×{line.quantity}</span>
                </dt>
                <dd className="tabular-nums shrink-0 font-medium">{formatUsd(line.lineSubtotalCents)}</dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-3 py-2.5 text-base font-bold">
              <dt>Total Authorized</dt>
              <dd className="tabular-nums shrink-0">{formatUsd(completedReceipt.totalCents)}</dd>
            </div>
          </dl>

          <details className="rounded-lg border border-line bg-canvas p-3">
            <summary className="min-h-[44px] py-2 text-sm font-semibold text-ink">
              Inspect Signed AP2 SD-JWT Mandates
            </summary>
            <div className="mt-2 space-y-2">
              <p className="text-xs font-semibold text-ink-muted">CheckoutMandateSdJwt</p>
              <pre
                tabIndex={0}
                role="region"
                aria-label="Checkout mandate SD-JWT"
                className="overflow-x-auto rounded bg-code-bg p-2.5 font-mono text-[11px] text-code-accent break-all whitespace-pre-wrap"
              >
                {completedReceipt.mandateBundle.checkoutMandateSdJwt}
              </pre>
              <p className="text-xs font-semibold text-ink-muted">PaymentMandateSdJwt</p>
              <pre
                tabIndex={0}
                role="region"
                aria-label="Payment mandate SD-JWT"
                className="overflow-x-auto rounded bg-code-bg p-2.5 font-mono text-[11px] text-code-warn break-all whitespace-pre-wrap"
              >
                {completedReceipt.mandateBundle.paymentMandateSdJwt}
              </pre>
            </div>
          </details>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() =>
                downloadJsonFile(`${completedReceipt.orderId}-ap2-receipt.json`, completedReceipt)
              }
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg border border-control-border bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
            >
              <Download className="h-4 w-4 text-brand" aria-hidden="true" />
              Download Verified Receipt JSON
            </button>
            <button
              type="button"
              onClick={onCloseReceipt}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover"
            >
              Return to Storefront
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!pending) return null;
  const { quote } = pending;
  const itemCount = quote.lines.reduce((sum, line) => sum + line.quantity, 0);
  const savingsCents = quote.bundleDiscountCents + quote.negotiatedDiscountCents;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-0 sm:items-center sm:p-4" role="presentation">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Human approval gate for AP2 checkout"
        aria-describedby={descId}
        className="max-h-[92dvh] w-full max-w-xl space-y-5 overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-2xl overscroll-contain safe-bottom sm:rounded-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-negotiate-soft text-negotiate-ink">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-ink">Authorize AP2 Checkout Mandate</h2>
              <p id={descId} className="text-sm text-ink-muted">
                No payment runs until you sign this exact canonical quote. Sandbox mode only — no real charge is created.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={signing}
            onClick={onDecline}
            aria-label="Cancel checkout approval"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-canvas p-2.5">
            <dt className="text-xs font-medium text-ink-subtle">Merchant</dt>
            <dd className="mt-0.5 text-sm font-semibold text-ink">AgentifyStore</dd>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2.5">
            <dt className="text-xs font-medium text-ink-subtle">Items</dt>
            <dd className="mt-0.5 tabular-nums text-sm font-semibold text-ink">{itemCount}</dd>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2.5">
            <dt className="text-xs font-medium text-ink-subtle">Savings</dt>
            <dd className="mt-0.5 tabular-nums text-sm font-semibold text-brand-ink">
              {savingsCents > 0 ? `-${formatUsd(savingsCents)}` : '$0.00'}
            </dd>
          </div>
          <div className="rounded-lg border border-negotiate-border bg-negotiate-soft p-2.5">
            <dt className="text-xs font-medium text-negotiate-ink">Authorized</dt>
            <dd className="mt-0.5 tabular-nums text-sm font-bold text-negotiate-ink">
              {formatUsd(quote.totalCents)}
            </dd>
          </div>
        </dl>

        <dl className="divide-y divide-line rounded-lg border border-line bg-canvas px-4 text-sm">
          {quote.lines.map((line) => (
            <div key={line.productId} className="flex items-baseline justify-between gap-3 py-2.5">
              <dt className="min-w-0 text-ink">
                {line.name} <span className="tabular-nums text-ink-subtle">×{line.quantity}</span>
              </dt>
              <dd className="tabular-nums shrink-0 font-medium">{formatUsd(line.lineSubtotalCents)}</dd>
            </div>
          ))}
          {savingsCents > 0 && (
            <div className="flex items-baseline justify-between gap-3 py-2 text-brand-ink">
              <dt>Bundle & Negotiated Savings</dt>
              <dd className="tabular-nums shrink-0 font-semibold">-{formatUsd(savingsCents)}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-3 py-2 text-ink-muted">
            <dt className="min-w-0">{quote.shippingLabel}</dt>
            <dd className="tabular-nums shrink-0">{formatUsd(quote.shippingCents)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-2 text-ink-muted">
            <dt>Tax (8.25%)</dt>
            <dd className="tabular-nums shrink-0">{formatUsd(quote.taxCents)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-3 text-base font-bold text-ink">
            <dt>Exact Authorized Total</dt>
            <dd className="tabular-nums shrink-0">{formatUsd(quote.totalCents)}</dd>
          </div>
        </dl>

        <div className="space-y-2 rounded-lg border border-line bg-surface-muted p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
              RFC 8785 Canonical Quote Hash (SHA-256)
            </span>
            <button
              type="button"
              onClick={() => void copyHash(quote.quoteHash)}
              aria-label="Copy quote hash"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-control-border bg-surface px-3 text-xs font-semibold text-ink hover:bg-canvas"
            >
              {hashCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </>
              )}
            </button>
          </div>
          <p className="font-mono text-xs text-ink-muted break-all">{quote.quoteHash}</p>
          {copyError && (
            <p role="alert" className="text-xs font-medium text-danger-ink">
              {copyError}
            </p>
          )}
        </div>

        <label className="block space-y-1.5 text-sm">
          <span className="font-semibold text-ink">Demo Payment Rail</span>
          <div className="relative">
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="min-h-[44px] w-full appearance-none truncate rounded-lg border border-control-border bg-canvas pr-9 pl-3 text-sm text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {PAYMENT_RAILS.map((rail) => (
                <option key={rail} value={rail}>
                  {rail}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-ink-subtle"
              aria-hidden="true"
            />
          </div>
        </label>

        {error && (
          <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={signing}
            onClick={onDecline}
            className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-control-border bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface-muted disabled:opacity-60"
          >
            Decline
          </button>
          <button
            type="button"
            disabled={signing}
            onClick={() => onApproveAndSign(paymentMethod)}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-negotiate px-3.5 text-sm font-semibold text-negotiate-on transition-colors hover:bg-negotiate-hover disabled:opacity-60"
          >
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            {signing ? 'Signing ECDSA P-256 Mandates…' : 'Sign AP2 Mandate & Complete Order'}
          </button>
        </div>
      </div>
    </div>
  );
}
