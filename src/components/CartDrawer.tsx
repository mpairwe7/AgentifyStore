import { useEffect, useState } from 'react';
import { Lock, Minus, Plus, ShoppingCart, Tag, Trash2, X } from 'lucide-react';
import { formatUsd, type CartTotals, type NegotiationRound, type ProductId, type ShippingQuote } from '../domain/types';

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

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const latestRound = negotiationHistory[negotiationHistory.length - 1];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/40" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Shopping cart"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-ink">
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

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {totals.items.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-base font-medium text-ink">Your cart is empty.</p>
              <p className="mt-1 text-sm text-ink-muted">Add items from the catalog or ask the Agent Concierge to assemble a kit.</p>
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
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSetQuantity(line.product.id, line.quantity - 1)}
                          aria-label={`Decrease quantity of ${line.product.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-canvas text-ink hover:bg-surface-muted"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span className="tabular-nums w-6 text-center text-sm font-semibold">{line.quantity}</span>
                        <button
                          type="button"
                          disabled={line.quantity >= line.product.stock}
                          onClick={() => onSetQuantity(line.product.id, line.quantity + 1)}
                          aria-label={`Increase quantity of ${line.product.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-canvas text-ink hover:bg-surface-muted disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(line.product.id)}
                          aria-label={`Remove ${line.product.name}`}
                          className="ml-2 inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-subtle hover:bg-danger-soft hover:text-danger"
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

              <div className="rounded-lg border border-negotiate-border bg-negotiate-soft p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Tag className="h-4 w-4 text-negotiate" aria-hidden="true" />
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
                    className="min-h-[40px] w-24 rounded-md border border-line bg-surface px-2.5 text-sm tabular-nums text-ink focus:border-negotiate focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const pct = Number(targetPct);
                      if (Number.isFinite(pct) && pct > 0) onNegotiate(pct);
                    }}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-md bg-negotiate px-3 text-sm font-semibold text-white transition-colors hover:bg-negotiate-hover"
                  >
                    Request {targetPct}% Off
                  </button>
                </div>
                {latestRound && (
                  <p className="text-xs leading-relaxed text-ink-muted">{latestRound.rationale}</p>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold text-ink">Shipping Option</p>
                <div className="space-y-2">
                  {shippingQuotes.map((option) => {
                    const selected = option.id === selectedShipping.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => onSelectShipping(option.id)}
                        aria-pressed={selected}
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
                          selected
                            ? 'border-brand bg-brand-soft/60 text-ink'
                            : 'border-line bg-canvas text-ink-muted hover:border-line-strong'
                        }`}
                      >
                        <div>
                          <p className="font-semibold text-ink">{option.label}</p>
                          <p className="text-xs text-ink-subtle tabular-nums">
                            {option.provider} · {option.etaDays}d · {option.carbonGrams}g CO₂
                          </p>
                        </div>
                        <span className="tabular-nums font-semibold text-ink">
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
          <div className="border-t border-line bg-canvas px-5 py-4 space-y-3">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Subtotal</dt>
                <dd className="tabular-nums font-medium">{formatUsd(totals.subtotalCents)}</dd>
              </div>
              {totals.bundleDiscountCents > 0 && (
                <div className="flex justify-between text-brand-hover">
                  <dt>Studio bundle (5%)</dt>
                  <dd className="tabular-nums font-medium">-{formatUsd(totals.bundleDiscountCents)}</dd>
                </div>
              )}
              {totals.negotiatedDiscountCents > 0 && (
                <div className="flex justify-between text-negotiate">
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
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-negotiate px-4 text-sm font-semibold text-white transition-colors hover:bg-negotiate-hover"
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
