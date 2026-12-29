import { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, Check, ChevronDown, GitCompare, Plus, Search, ShieldCheck, X } from 'lucide-react';
import { CATEGORY_LABELS, searchCatalog, type CatalogFilter } from '../domain/catalog';
import { formatUsd, type ProductCategory, type PublicProduct } from '../domain/types';
import type { PeerReliabilityScore } from '../runtime/peers';
import { ProductArtwork } from './ProductArtwork';

interface StorefrontCatalogProps {
  readonly products: readonly PublicProduct[];
  readonly totalCatalogCount: number;
  readonly filter: CatalogFilter;
  readonly onFilterChange: (next: CatalogFilter) => void;
  readonly onAddToCart: (productId: string) => void;
  readonly onInspectProduct: (product: PublicProduct) => void;
  readonly compareIds: readonly string[];
  readonly onToggleCompare: (productId: string) => void;
  readonly onOpenCompare: () => void;
  readonly reliabilityScores: Readonly<Record<string, PeerReliabilityScore>>;
}

const CATEGORIES: readonly (ProductCategory | 'all')[] = [
  'all',
  'compute',
  'audio',
  'input',
  'security',
  'power',
  'accessories',
];

export function StorefrontCatalog({
  products,
  totalCatalogCount,
  filter,
  onFilterChange,
  onAddToCart,
  onInspectProduct,
  compareIds,
  onToggleCompare,
  onOpenCompare,
  reliabilityScores,
}: StorefrontCatalogProps) {
  const [addedId, setAddedId] = useState<string | null>(null);
  const addedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  const handleAdd = (productId: string) => {
    onAddToCart(productId);
    setAddedId(productId);
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    addedTimerRef.current = window.setTimeout(() => {
      setAddedId(null);
      addedTimerRef.current = null;
    }, 1200);
  };

  const hasActiveFilter =
    Boolean(filter.query?.trim()) || (filter.category ?? 'all') !== 'all';

  return (
    <section
      id="catalog-pane"
      aria-label="Product catalog"
      className="min-w-0 flex-1 scroll-mt-20 space-y-5"
    >
      <div className="flex flex-col gap-3.5 rounded-xl border border-line bg-surface p-4 shadow-xs">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              Agent-Ready Hardware Store
            </h1>
            <p className="mt-1 max-w-[68ch] text-sm text-ink-muted">
              Showing <span className="tabular-nums font-medium text-ink">{products.length}</span> of{' '}
              <span className="tabular-nums">{totalCatalogCount}</span> items. Bundle 3+ items or 2+ categories for 5% off automatically.
            </p>
          </div>
          {compareIds.length >= 2 && (
            <button
              type="button"
              onClick={onOpenCompare}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-brand-border bg-brand-soft px-4 text-sm font-semibold text-brand-ink transition-colors duration-[var(--duration-fast)] hover:bg-brand-soft-hover"
            >
              <GitCompare className="h-4 w-4" aria-hidden="true" />
              Compare {compareIds.length} items
            </button>
          )}
        </div>

        <form
          toolname="search_catalog"
          tooldescription="Search AgentifyStore hardware catalog by text query, category, or sort order."
          toolautosubmit="true"
          onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            const query = String(formData.get('query') ?? '').trim();
            const rawSort = String(formData.get('sort') ?? 'featured');
            const sort: NonNullable<CatalogFilter['sort']> =
              rawSort === 'price_asc' || rawSort === 'price_desc' || rawSort === 'name'
                ? rawSort
                : 'featured';
            const nextFilter: CatalogFilter = {
              category: filter.category ?? 'all',
              sort,
              ...(query ? { query } : {}),
            };
            onFilterChange(nextFilter);
            const native = e.nativeEvent as SubmitEvent & {
              readonly agentInvoked?: boolean;
              readonly respondWith?: (value: Promise<string> | string) => void;
            };
            if (native.agentInvoked && typeof native.respondWith === 'function') {
              const matched = searchCatalog(nextFilter);
              native.respondWith(
                Promise.resolve(JSON.stringify({ ok: true, count: matched.length, products: matched })),
              );
            }
          }}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-subtle"
              aria-hidden="true"
            />
            <input
              type="search"
              name="query"
              aria-label="Search products"
              value={filter.query ?? ''}
              onChange={(e) => onFilterChange({ ...filter, query: e.target.value })}
              placeholder="Search edge nodes, beamforming mics, FIDO2 keys, specs..."
              className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas pr-4 pl-10 text-sm text-ink placeholder:text-ink-subtle transition-colors focus-visible:border-brand focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </div>
          <label className="relative flex items-center sm:w-52">
            <ArrowUpDown
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-subtle"
              aria-hidden="true"
            />
            <select
              name="sort"
              aria-label="Sort products"
              value={filter.sort ?? 'featured'}
              onChange={(e) => {
                const value = e.target.value;
                const sort: NonNullable<CatalogFilter['sort']> =
                  value === 'price_asc' || value === 'price_desc' || value === 'name' ? value : 'featured';
                onFilterChange({ ...filter, sort });
              }}
              className="min-h-[44px] w-full appearance-none truncate rounded-lg border border-control-border bg-canvas pr-9 pl-9 text-sm font-medium text-ink transition-colors focus-visible:border-brand focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <option value="featured">Sort: Featured</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="name">Name: A to Z</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-3 h-4 w-4 text-ink-subtle"
              aria-hidden="true"
            />
          </label>
        </form>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by category">
          {CATEGORIES.map((category) => {
            const active = (filter.category ?? 'all') === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => onFilterChange({ ...filter, category })}
                aria-pressed={active}
                className={`min-h-[44px] rounded-lg border px-3.5 text-sm font-medium transition-colors duration-[var(--duration-fast)] ${
                  active
                    ? 'border-brand bg-brand text-brand-on'
                    : 'border-control-border bg-surface-muted/70 text-ink-muted hover:border-brand hover:bg-brand-soft hover:text-ink'
                }`}
              >
                {CATEGORY_LABELS[category]}
              </button>
            );
          })}
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => onFilterChange({ category: 'all', query: '', sort: filter.sort ?? 'featured' })}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-control-border bg-surface-muted px-3 text-xs font-semibold text-ink-muted transition-colors hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {products.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-10 text-center">
          <p className="text-base font-medium text-ink">No hardware items match that filter.</p>
          <p className="mt-1 text-sm text-ink-muted">Clear the search query or switch back to All Gear.</p>
          <button
            type="button"
            onClick={() => onFilterChange({ category: 'all', query: '', sort: 'featured' })}
            className="mt-4 inline-flex min-h-[44px] items-center rounded-lg border border-control-border bg-canvas px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-muted"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => {
            const isCompared = compareIds.includes(product.id);
            const justAdded = addedId === product.id;
            const trust = reliabilityScores[product.id];
            return (
              <article
                key={product.id}
                className="catalog-card flex flex-col rounded-xl border border-line bg-surface p-4 shadow-xs transition-colors duration-[var(--duration-fast)] hover:border-line-strong"
              >
                <button
                  type="button"
                  onClick={() => onInspectProduct(product)}
                  aria-label={`View specifications for ${product.name}`}
                  className="block w-full rounded-lg text-left transition-opacity hover:opacity-90"
                >
                  <ProductArtwork variant={product.artworkVariant} />
                </button>

                <div className="mt-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold leading-snug text-ink">
                      <button
                        type="button"
                        onClick={() => onInspectProduct(product)}
                        className="block w-full text-left hover:text-brand-ink hover:underline sm:min-h-[2.75rem]"
                      >
                        {product.name}
                      </button>
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-ink-subtle">{product.sku}</p>
                  </div>
                  <p className="tabular-nums shrink-0 text-base font-bold text-ink">
                    {formatUsd(product.priceCents)}
                  </p>
                </div>

                <p className="mt-2 line-clamp-2 text-sm text-ink-muted">{product.tagline}</p>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-md bg-surface-muted px-2 py-1 font-medium text-ink-muted">
                    {CATEGORY_LABELS[product.category]}
                  </span>
                  <span className="tabular-nums rounded-md bg-surface-muted px-2 py-1 text-ink-muted">
                    {product.stock} in stock
                  </span>
                  {trust && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-brand-border bg-brand-soft px-2 py-1 font-semibold text-brand-ink tabular-nums">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      {trust.score} ({trust.badge})
                    </span>
                  )}
                </div>

                <div className="mt-auto flex items-center gap-2 pt-4">
                  <button
                    type="button"
                    onClick={() => handleAdd(product.id)}
                    className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors duration-[var(--duration-fast)] ${
                      justAdded
                        ? 'bg-brand-hover text-brand-on'
                        : 'bg-brand text-brand-on hover:bg-brand-hover'
                    }`}
                  >
                    {justAdded ? (
                      <>
                        <Check className="h-4 w-4" aria-hidden="true" />
                        Added
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add to Cart
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleCompare(product.id)}
                    aria-pressed={isCompared}
                    aria-label={`${isCompared ? 'Remove' : 'Add'} ${product.name} ${isCompared ? 'from' : 'to'} comparison`}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border transition-colors duration-[var(--duration-fast)] ${
                      isCompared
                        ? 'border-brand bg-brand-soft text-brand-ink'
                        : 'border-control-border bg-canvas text-ink-muted hover:border-brand hover:text-ink'
                    }`}
                  >
                    {isCompared ? <Check className="h-4 w-4" aria-hidden="true" /> : <GitCompare className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
