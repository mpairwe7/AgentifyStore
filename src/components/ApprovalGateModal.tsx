import { useRef, useState } from 'react';
import { CheckCircle2, Download, Lock, ShieldCheck, X } from 'lucide-react';
import { formatUsd, type OrderReceipt } from '../domain/types';
import { useDialogFocus } from '../hooks/useDialogFocus';
import type { PendingApprovalRequest } from '../runtime/orchestrator';
import { downloadJsonFile } from '../utils/download';

interface ApprovalGateModalProps {
  readonly pending: PendingApprovalRequest | null;
  readonly completedReceipt: OrderReceipt | null;
  readonly signing: boolean;
  readonly error: string | null;
  readonly onApproveAndSign: (paymentMethodLabel: string) => void;
  readonly onDecline: () => void;
  readonly onCloseReceipt: () => void;
}

const PAYMENT_RAILS = [
  'Demo Card · Visa ending 4242 (no real charge)',
  'Demo Bank · ACH Instant Sandbox',
  'VaultSig Hardware Token Simulation',
] as const;

export function ApprovalGateModal({
  pending,
  completedReceipt,
  signing,
  error,
  onApproveAndSign,
  onDecline,
  onCloseReceipt,
}: ApprovalGateModalProps) {
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_RAILS[0]);
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const isOpen = pending !== null || completedReceipt !== null || error !== null;

  useDialogFocus(
    isOpen,
    dialogRef,
    () => {
      if (completedReceipt) onCloseReceipt();
      else onDecline();
    },
    { initialFocusRef: primaryButtonRef, closeDisabled: signing },
  );

  if (!isOpen) return null;

  if (!pending && !completedReceipt && error) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4" role="presentation">
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="Checkout quote error"
          className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-2xl space-y-4"
        >
          <h2 className="text-lg font-semibold text-ink">Unable to Open Checkout Gate</h2>
          <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
          <button
            ref={primaryButtonRef}
            type="button"
            onClick={onDecline}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  if (completedReceipt) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4" role="presentation">
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="Order verified and confirmed"
          className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-line bg-surface p-6 shadow-2xl space-y-5"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand-hover">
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
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="rounded-lg border border-brand-border bg-brand-soft p-4 text-sm text-emerald-950 space-y-1">
            <p className="font-semibold">Both ECDSA P-256 AP2 mandates verified deterministically.</p>
            <p className="font-mono text-xs break-all">Mandate ID: {completedReceipt.mandateId}</p>
            <p className="font-mono text-xs break-all">Quote SHA-256: {completedReceipt.quoteHash}</p>
          </div>

          <dl className="divide-y divide-line text-sm">
            {completedReceipt.lines.map((line) => (
              <div key={line.productId} className="flex justify-between py-2">
                <dt className="text-ink">
                  {line.name} <span className="tabular-nums text-ink-subtle">×{line.quantity}</span>
                </dt>
                <dd className="tabular-nums font-medium">{formatUsd(line.lineSubtotalCents)}</dd>
              </div>
            ))}
            <div className="flex justify-between py-2.5 text-base font-bold">
              <dt>Total Authorized</dt>
              <dd className="tabular-nums">{formatUsd(completedReceipt.totalCents)}</dd>
            </div>
          </dl>

          <details className="rounded-lg border border-line bg-canvas p-3">
            <summary className="text-sm font-semibold text-ink">Inspect Signed AP2 SD-JWT Mandates</summary>
            <div className="mt-3 space-y-2">
              <p className="text-xs font-semibold text-ink-muted">CheckoutMandateSdJwt</p>
              <pre className="overflow-x-auto rounded bg-ink p-2.5 font-mono text-[11px] text-emerald-300 break-all whitespace-pre-wrap">
                {completedReceipt.mandateBundle.checkoutMandateSdJwt}
              </pre>
              <p className="text-xs font-semibold text-ink-muted">PaymentMandateSdJwt</p>
              <pre className="overflow-x-auto rounded bg-ink p-2.5 font-mono text-[11px] text-orange-200 break-all whitespace-pre-wrap">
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
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg border border-line bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
            >
              <Download className="h-4 w-4 text-brand" aria-hidden="true" />
              Download Verified Receipt JSON
            </button>
            <button
              ref={primaryButtonRef}
              type="button"
              onClick={onCloseReceipt}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4" role="presentation">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Human approval gate for AP2 checkout"
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-line bg-surface p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-negotiate-soft text-negotiate">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-ink">Authorize AP2 Checkout Mandate</h2>
              <p className="text-sm text-ink-muted">No payment runs until you sign this exact canonical quote.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={signing}
            onClick={onDecline}
            aria-label="Cancel checkout approval"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <dl className="divide-y divide-line rounded-lg border border-line bg-canvas px-4 text-sm">
          {quote.lines.map((line) => (
            <div key={line.productId} className="flex justify-between py-2.5">
              <dt className="text-ink">
                {line.name} <span className="tabular-nums text-ink-subtle">×{line.quantity}</span>
              </dt>
              <dd className="tabular-nums font-medium">{formatUsd(line.lineSubtotalCents)}</dd>
            </div>
          ))}
          {quote.bundleDiscountCents + quote.negotiatedDiscountCents > 0 && (
            <div className="flex justify-between py-2 text-brand-hover">
              <dt>Bundle & Negotiated Savings</dt>
              <dd className="tabular-nums font-semibold">
                -{formatUsd(quote.bundleDiscountCents + quote.negotiatedDiscountCents)}
              </dd>
            </div>
          )}
          <div className="flex justify-between py-2 text-ink-muted">
            <dt>{quote.shippingLabel}</dt>
            <dd className="tabular-nums">{formatUsd(quote.shippingCents)}</dd>
          </div>
          <div className="flex justify-between py-2 text-ink-muted">
            <dt>Tax (8.25%)</dt>
            <dd className="tabular-nums">{formatUsd(quote.taxCents)}</dd>
          </div>
          <div className="flex justify-between py-3 text-base font-bold text-ink">
            <dt>Exact Authorized Total</dt>
            <dd className="tabular-nums">{formatUsd(quote.totalCents)}</dd>
          </div>
        </dl>

        <div className="rounded-lg border border-line bg-surface-muted p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
            RFC 8785 Canonical Quote Hash (SHA-256)
          </div>
          <p className="font-mono text-xs text-ink-muted break-all">{quote.quoteHash}</p>
        </div>

        <label className="block space-y-1.5 text-sm">
          <span className="font-semibold text-ink">Demo Payment Rail</span>
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className="min-h-[44px] w-full rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-brand focus:outline-none"
          >
            {PAYMENT_RAILS.map((rail) => (
              <option key={rail} value={rail}>
                {rail}
              </option>
            ))}
          </select>
        </label>

        {error && (
          <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={signing}
            onClick={onDecline}
            className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-line bg-canvas px-5 text-sm font-semibold text-ink hover:bg-surface-muted disabled:opacity-60"
          >
            Decline
          </button>
          <button
            ref={primaryButtonRef}
            type="button"
            disabled={signing}
            onClick={() => onApproveAndSign(paymentMethod)}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-negotiate px-5 text-sm font-semibold text-white transition-colors hover:bg-negotiate-hover disabled:opacity-60"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            {signing ? 'Signing ECDSA P-256 Mandates…' : 'Sign AP2 Mandate & Complete Order'}
          </button>
        </div>
      </div>
    </div>
  );
}
