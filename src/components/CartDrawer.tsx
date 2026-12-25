import { useId, useRef, useState } from 'react';
import { Lock, Minus, Plus, ShoppingCart, Tag, Trash2, X } from 'lucide-react';
import { formatUsd, type CartTotals, type NegotiationRound, type ProductId, type ShippingQuote } from '../domain/types';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useRovingKeys } from '../hooks/useRovingKeys';

interface CartDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly totals: CartTotals;
  readonly shippingQuotes: readonly ShippingQuote[];
  readonly selectedShipping: ShippingQuote;
  readonly negotiationHistory: readonly NegotiationRound[];
  readonly onSelectShipping: (optionId: string) => void;
  readonly onSetQuantity: (productId: ProductId, quantity: number) => void;
  readonly onRemoveItem: (productId: ProductId) => void;
  readonly onNegotiate: (pct: number) => void;
  readonly onProceedToApproval: () => void;
}

export function CartDrawer({
  open,
  onClose,
  totals,
  shippingQuotes,
  selectedShipping,
  negotiationHistory,
  onSelectShipping,
  onSetQuantity,
  onRemoveItem,
  onNegotiate,
  onProceedToApproval,
}: CartDrawerProps) {
  const [targetPct, setTargetPct] = useState('12');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const shippingLabelId = useId();
  const shippingIds = shippingQuotes.map((q) => q.id);
  const { registerRef: registerShippingRef, handleKeyDown: handleShippingKeyDown } = useRovingKeys(
    shippingIds,
    onSelectShipping,
    'both',
  );

  useDialogFocus(open, dialogRef, onClose);

  if (!open) return null;

  const latestRound = negotiationHistory[negotiationHistory.length - 1];
  const parsedPct = Number(targetPct);
  const validPct = targetPct.trim() !== '' && Number.isFinite(parsedPct) && parsedPct >= 1 && parsedPct <= 40;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-scrim"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full max-w-md flex-col bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 id={titleId} className="text-lg font-semibold text-ink">
              Cart <span className="tabular-nums text-ink-muted">({totals.itemCount})</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 overscroll-contain">
          {totals.items.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-base font-medium text-ink">Your cart is empty.</p>
              <p className="mt-1 text-sm text-ink-muted">
                Add items from the catalog or ask the Agent Concierge to assemble a kit.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-line">
                {totals.items.map((line) => (
                  <li key={line.product.id} className="flex items-start justify-between gap-3 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink">{line.product.name}</p>
                      <p className="mt-0.5 font-mono text-xs text-ink-subtle">
                        {line.product.sku} · {formatUsd(line.unitPriceCents)} each
                      </p>
                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSetQuantity(line.product.id, line.quantity - 1)}
                          aria-label={`Decrease quantity of ${line.product.name}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-control-border bg-canvas text-ink hover:bg-surface-muted"
                        >
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="tabular-nums w-7 text-center text-sm font-semibold">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={line.quantity >= line.product.stock}
                          onClick={() => onSetQuantity(line.product.id, line.quantity + 1)}
                          aria-label={`Increase quantity of ${line.product.name}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-control-border bg-canvas text-ink hover:bg-surface-muted disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(line.product.id)}
                          aria-label={`Remove ${line.product.name}`}
                          className="ml-1 inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-subtle hover:bg-danger-soft hover:text-danger-ink"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <p className="tabular-nums text-sm font-semibold text-ink">
                      {formatUsd(line.lineSubtotalCents)}
                    </p>
                  </li>
                ))}
              </ul>

              <div className="space-y-2.5 rounded-lg border border-negotiate-border bg-negotiate-soft p-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-negotiate-ink">
                  <Tag className="h-4 w-4" aria-hidden="true" />
                  Floor-Protected Negotiation
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={40}
                    step={1}
                    aria-label="Requested discount percent"
                    value={targetPct}
                    onChange={(e) => setTargetPct(e.target.value)}
                    className="min-h-[44px] w-24 rounded-md border border-control-border bg-surface px-2.5 text-sm tabular-nums text-ink focus-visible:border-negotiate focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-negotiate"
                  />
                  <button
                    type="button"
                    disabled={!validPct}
                    onClick={() => {
                      if (validPct) onNegotiate(Math.round(parsedPct));
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-md bg-negotiate px-3 text-sm font-semibold text-negotiate-on transition-colors hover:bg-negotiate-hover disabled:opacity-50"
                  >
                    {validPct ? `Request ${Math.round(parsedPct)}% Off` : 'Request Discount'}
                  </button>
                </div>
                {latestRound && (
                  <p aria-live="polite" className="text-xs leading-relaxed text-negotiate-ink">
                    {latestRound.rationale}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <p id={shippingLabelId} className="text-sm font-semibold text-ink">
                  Shipping Option
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby={shippingLabelId}
                  className="space-y-2"
                >
                  {shippingQuotes.map((option, idx) => {
                    const selected = option.id === selectedShipping.id;
                    return (
                      <button
                        key={option.id}
                        ref={registerShippingRef(option.id)}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => onSelectShipping(option.id)}
                        onKeyDown={(e) => handleShippingKeyDown(e, idx)}
                        className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors duration-[var(--duration-fast)] ${
                          selected
                            ? 'border-brand bg-brand-soft text-ink'
                            : 'border-control-border bg-canvas text-ink-muted hover:border-brand'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            aria-hidden="true"
                            className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                              selected ? 'border-brand' : 'border-control-border'
                            }`}
                          >
                            {selected && (
                              <span className="h-2 w-2 rounded-full bg-brand forced-color-adjust-none" />
                            )}
                          </span>
                          <div>
                            <p className="font-semibold text-ink">{option.label}</p>
                            <p className="text-xs text-ink-subtle tabular-nums">
                              {option.provider} · {option.etaDays}d · {option.carbonGrams}g CO₂
                            </p>
                          </div>
                        </div>
                        <span className="tabular-nums shrink-0 font-semibold text-ink">
                          {option.priceCents === 0 ? 'Free' : formatUsd(option.priceCents)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {totals.items.length > 0 && (
          <div className="space-y-3 border-t border-line bg-canvas px-5 pt-4 pb-4 safe-bottom">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Subtotal</dt>
                <dd className="tabular-nums font-medium">{formatUsd(totals.subtotalCents)}</dd>
              </div>
              {totals.bundleDiscountCents > 0 && (
                <div className="flex justify-between text-brand-ink">
                  <dt>Studio bundle (5%)</dt>
                  <dd className="tabular-nums font-medium">-{formatUsd(totals.bundleDiscountCents)}</dd>
                </div>
              )}
              {totals.negotiatedDiscountCents > 0 && (
                <div className="flex justify-between text-negotiate-ink">
                  <dt>Negotiated discount</dt>
                  <dd className="tabular-nums font-medium">-{formatUsd(totals.negotiatedDiscountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-muted">Shipping</dt>
                <dd className="tabular-nums font-medium">{formatUsd(totals.shippingCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Estimated tax (8.25%)</dt>
                <dd className="tabular-nums font-medium">{formatUsd(totals.taxCents)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-bold text-ink">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatUsd(totals.totalCents)}</dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={onProceedToApproval}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-negotiate px-4 text-sm font-semibold text-negotiate-on transition-colors hover:bg-negotiate-hover"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Proceed to AP2 Approval Gate
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
