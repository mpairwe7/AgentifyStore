import { useId, useRef } from 'react';
import { MessageSquare, Plus, ShieldCheck, X } from 'lucide-react';
import { CATEGORY_LABELS } from '../domain/catalog';
import { formatUsd, type PublicProduct } from '../domain/types';
import { useDialogFocus } from '../hooks/useDialogFocus';
import type { PeerReliabilityScore } from '../runtime/peers';
import { ProductArtwork } from './ProductArtwork';

interface ProductDetailModalProps {
  readonly product: PublicProduct | null;
  readonly trustScore: PeerReliabilityScore | undefined;
  readonly conciergeBusy: boolean;
  readonly onClose: () => void;
  readonly onAddToCart: (productId: string) => void;
  readonly onAskConcierge: (prompt: string) => void;
}

export function ProductDetailModal({
  product,
  trustScore,
  conciergeBusy,
  onClose,
  onAddToCart,
  onAskConcierge,
}: ProductDetailModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const descId = useId();
  const isOpen = product !== null;
  useDialogFocus(isOpen, dialogRef, onClose);

  if (!product) return null;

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
        aria-label={`Product details for ${product.name}`}
        aria-describedby={descId}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-2xl overscroll-contain safe-bottom sm:rounded-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-ink">{product.name}</h2>
            <p className="mt-0.5 font-mono text-xs text-ink-subtle">
              {product.sku} · {CATEGORY_LABELS[product.category]} · {product.weightGrams} g
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <ProductArtwork variant={product.artworkVariant} className="max-h-60" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="tabular-nums text-2xl font-bold text-ink">{formatUsd(product.priceCents)}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md bg-surface-muted px-2.5 py-1 font-medium text-ink-muted tabular-nums">
              {product.stock} in stock
            </span>
            {trustScore && (
              <span className="inline-flex items-center gap-1 rounded-md border border-brand-border bg-brand-soft px-2.5 py-1 font-semibold text-brand-ink tabular-nums">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {trustScore.score}/5 · {trustScore.sampleCount} checks · {trustScore.warrantyClaimRatePct}% claims
              </span>
            )}
          </div>
        </div>

        <p id={descId} className="max-w-[68ch] text-sm leading-relaxed text-ink-muted">
          {product.description}
        </p>

        <dl className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-canvas p-4 text-sm sm:grid-cols-2">
          {Object.entries(product.specs).map(([key, value]) => (
            <div key={key} className="flex justify-between gap-2 sm:flex-col sm:gap-0.5">
              <dt className="text-xs font-semibold text-ink-subtle">{key}</dt>
              <dd className="font-medium text-ink">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap gap-1.5">
          {product.bundleTags.map((tag) => (
            <span
              key={tag}
              className="rounded-md border border-line bg-surface-muted px-2 py-0.5 font-mono text-[11px] text-ink-muted"
            >
              {tag}
            </span>
          ))}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={conciergeBusy}
            onClick={() => {
              onAskConcierge(`Compare ${product.category} items including ${product.name}`);
              onClose();
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-control-border bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface-muted disabled:opacity-60"
          >
            <MessageSquare className="h-4 w-4 text-brand" aria-hidden="true" />
            Ask Concierge to Compare
          </button>
          <button
            type="button"
            onClick={() => {
              onAddToCart(product.id);
              onClose();
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-brand px-5 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add to Cart
          </button>
        </div>
      </div>
    </div>
  );
}
