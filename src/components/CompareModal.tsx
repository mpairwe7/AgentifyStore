import { useId, useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { formatUsd, type PublicProduct } from '../domain/types';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface CompareModalProps {
  readonly open: boolean;
  readonly products: readonly PublicProduct[];
  readonly onClose: () => void;
  readonly onAddToCart: (productId: string) => void;
}

export function CompareModal({ open, products, onClose, onAddToCart }: CompareModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const isOpen = open && products.length >= 2;
  useDialogFocus(isOpen, dialogRef, onClose);

  if (!isOpen) return null;

  const specKeys = [...new Set(products.flatMap((p) => Object.keys(p.specs)))];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-0 sm:items-center sm:p-4"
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
        className="max-h-[90dvh] w-full max-w-4xl space-y-4 overflow-auto rounded-t-2xl border border-line bg-surface p-5 shadow-2xl overscroll-contain safe-bottom sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="text-xl font-semibold text-ink">Compare Specifications</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Specification comparison table"
          className="overflow-x-auto"
        >
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line">
                <th
                  scope="col"
                  className="sticky left-0 bg-surface py-2 pr-4 text-xs font-semibold text-ink-subtle"
                >
                  Attribute
                </th>
                {products.map((product) => (
                  <th key={product.id} scope="col" className="min-w-[180px] py-2 pr-4 font-semibold text-ink">
                    {product.name}
                    <div className="mt-0.5 tabular-nums text-brand-ink">{formatUsd(product.priceCents)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <th scope="row" className="sticky left-0 bg-surface py-2.5 pr-4 font-medium text-ink-muted">
                  SKU
                </th>
                {products.map((p) => (
                  <td key={p.id} className="py-2.5 pr-4 font-mono text-xs text-ink">
                    {p.sku}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="sticky left-0 bg-surface py-2.5 pr-4 font-medium text-ink-muted">
                  Weight
                </th>
                {products.map((p) => (
                  <td key={p.id} className="tabular-nums py-2.5 pr-4 text-ink">
                    {p.weightGrams} g
                  </td>
                ))}
              </tr>
              {specKeys.map((key) => (
                <tr key={key}>
                  <th scope="row" className="sticky left-0 bg-surface py-2.5 pr-4 font-medium text-ink-muted">
                    {key}
                  </th>
                  {products.map((p) => (
                    <td key={p.id} className="py-2.5 pr-4 text-ink">
                      {p.specs[key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row" className="sticky left-0 bg-surface py-3 pr-4">
                  <span className="sr-only">Action</span>
                </th>
                {products.map((p) => (
                  <td key={p.id} className="py-3 pr-4">
                    <button
                      type="button"
                      onClick={() => onAddToCart(p.id)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-brand-on transition-colors hover:bg-brand-hover"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add to Cart
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
