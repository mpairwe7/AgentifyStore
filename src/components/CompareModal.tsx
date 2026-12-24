import { useEffect } from 'react';
import { Plus, X } from 'lucide-react';
import { formatUsd, type PublicProduct } from '../domain/types';

interface CompareModalProps {
  readonly open: boolean;
  readonly products: readonly PublicProduct[];
  readonly onClose: () => void;
  readonly onAddToCart: (productId: string) => void;
}

export function CompareModal({ open, products, onClose, onAddToCart }: CompareModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || products.length < 2) return null;

  const specKeys = [...new Set(products.flatMap((p) => Object.keys(p.specs)))];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Compare hardware specifications"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] overflow-auto rounded-xl border border-line bg-surface p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-ink">Compare Specifications</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="py-2 pr-4 text-xs font-semibold text-ink-subtle">Attribute</th>
                {products.map((product) => (
                  <th key={product.id} className="min-w-[180px] py-2 pr-4 font-semibold text-ink">
                    {product.name}
                    <div className="mt-0.5 tabular-nums text-brand-hover">{formatUsd(product.priceCents)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="py-2.5 pr-4 font-medium text-ink-muted">SKU</td>
                {products.map((p) => (
                  <td key={p.id} className="py-2.5 pr-4 font-mono text-xs text-ink">
                    {p.sku}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-ink-muted">Weight</td>
                {products.map((p) => (
                  <td key={p.id} className="tabular-nums py-2.5 pr-4 text-ink">
                    {p.weightGrams} g
                  </td>
                ))}
              </tr>
              {specKeys.map((key) => (
                <tr key={key}>
                  <td className="py-2.5 pr-4 font-medium text-ink-muted">{key}</td>
                  {products.map((p) => (
                    <td key={p.id} className="py-2.5 pr-4 text-ink">
                      {p.specs[key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td className="py-3 pr-4" />
                {products.map((p) => (
                  <td key={p.id} className="py-3 pr-4">
                    <button
                      type="button"
                      onClick={() => onAddToCart(p.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover"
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
