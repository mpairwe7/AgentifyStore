import { getProductById, toPublicProduct } from './catalog.js';
import type { CartItem, CartLineSummary, CartTotals, ProductId, ShippingQuote } from './types.js';

export const TAX_RATE_BPS = 825;
export const BUNDLE_DISCOUNT_BPS = 500;
export const DEFAULT_SHIPPING_OPTION: ShippingQuote = {
  id: 'standard_store',
  label: 'Standard Ground Shipping',
  provider: 'AgentifyStore Direct',
  etaDays: 5,
  priceCents: 900,
  carbonGrams: 340,
  source: 'default_store',
};

export interface CartMutationResult {
  readonly items: readonly CartItem[];
  readonly clamped: boolean;
  readonly error?: string;
}

export function addCartItem(
  items: readonly CartItem[],
  productId: string,
  quantity = 1,
): CartMutationResult {
  const product = getProductById(productId);
  if (!product) {
    return { items, clamped: false, error: `Unknown product '${productId}'` };
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { items, clamped: false, error: 'Quantity must be a positive integer' };
  }

  const existing = items.find((item) => item.productId === product.id);
  const requested = (existing?.quantity ?? 0) + quantity;
  const capped = Math.min(requested, product.stock);
  const clamped = capped !== requested;

  if (capped === 0) {
    return { items, clamped: true, error: `${product.name} is currently out of stock` };
  }

  if (existing) {
    return {
      items: items.map((item) =>
        item.productId === product.id ? { productId: item.productId, quantity: capped } : item,
      ),
      clamped,
    };
  }

  return {
    items: [...items, { productId: product.id, quantity: capped }],
    clamped,
  };
}

export function updateCartQuantity(
  items: readonly CartItem[],
  productId: ProductId,
  quantity: number,
): CartMutationResult {
  const product = getProductById(productId);
  if (!product) {
    return { items, clamped: false, error: `Unknown product '${productId}'` };
  }
  if (!Number.isInteger(quantity)) {
    return { items, clamped: false, error: 'Quantity must be an integer' };
  }
  if (quantity <= 0) {
    return { items: removeCartItem(items, productId), clamped: false };
  }
  const capped = Math.min(quantity, product.stock);
  const exists = items.some((item) => item.productId === productId);
  if (!exists) {
    return { items: [...items, { productId, quantity: capped }], clamped: capped !== quantity };
  }
  return {
    items: items.map((item) => (item.productId === productId ? { productId, quantity: capped } : item)),
    clamped: capped !== quantity,
  };
}

export function removeCartItem(items: readonly CartItem[], productId: ProductId): readonly CartItem[] {
  return items.filter((item) => item.productId !== productId);
}

export function clearCart(): readonly CartItem[] {
  return [];
}

function aggregateCartQuantities(items: readonly CartItem[]): Map<ProductId, number> {
  const totalsById = new Map<ProductId, number>();
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) continue;
    const product = getProductById(item.productId);
    if (!product) continue;
    const prev = totalsById.get(product.id) ?? 0;
    const capped = Math.min(prev + item.quantity, product.stock);
    if (capped > 0) {
      totalsById.set(product.id, capped);
    }
  }
  return totalsById;
}

function formatFingerprint(aggregated: ReadonlyMap<ProductId, number>): string {
  return (
    [...aggregated.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([productId, quantity]) => `${productId}:${quantity}`)
      .join('|') || 'empty'
  );
}

export function computeCartFingerprint(items: readonly CartItem[]): string {
  return formatFingerprint(aggregateCartQuantities(items));
}

export function computeCartTotals(
  items: readonly CartItem[],
  negotiatedDiscountCents = 0,
  shippingOption: ShippingQuote = DEFAULT_SHIPPING_OPTION,
): CartTotals {
  const lines: CartLineSummary[] = [];
  const categories = new Set<string>();
  let itemCount = 0;
  let subtotalCents = 0;
  let floorTotalCents = 0;
  let totalWeightGrams = 0;

  const aggregated = aggregateCartQuantities(items);
  for (const [productId, qty] of aggregated.entries()) {
    const product = getProductById(productId);
    if (!product) continue;

    const lineSubtotalCents = product.priceCents * qty;
    const lineFloorCents = product.minFloorCents * qty;
    const lineWeightGrams = product.weightGrams * qty;

    categories.add(product.category);
    itemCount += qty;
    subtotalCents += lineSubtotalCents;
    floorTotalCents += lineFloorCents;
    totalWeightGrams += lineWeightGrams;

    lines.push({
      product: toPublicProduct(product),
      quantity: qty,
      unitPriceCents: product.priceCents,
      lineSubtotalCents,
      lineFloorCents,
      lineWeightGrams,
    });
  }

  const maxTotalDiscountCents = Math.max(0, subtotalCents - floorTotalCents);
  const qualifiesForBundle = itemCount >= 3 || categories.size >= 2;
  const rawBundleDiscount = qualifiesForBundle ? Math.floor((subtotalCents * BUNDLE_DISCOUNT_BPS) / 10000) : 0;
  const bundleDiscountCents = Math.min(rawBundleDiscount, maxTotalDiscountCents);

  const safeNegotiatedInput = Number.isFinite(negotiatedDiscountCents)
    ? Math.max(0, Math.round(negotiatedDiscountCents))
    : 0;
  const remainingMarginCents = Math.max(0, maxTotalDiscountCents - bundleDiscountCents);
  const boundedNegotiatedCents = Math.min(safeNegotiatedInput, remainingMarginCents);

  const totalDiscountCents = bundleDiscountCents + boundedNegotiatedCents;
  const taxableCents = Math.max(0, subtotalCents - totalDiscountCents);
  const taxCents = taxableCents > 0 ? Math.round((taxableCents * TAX_RATE_BPS) / 10000) : 0;
  const shippingCents = itemCount === 0 ? 0 : Math.max(0, Math.round(shippingOption.priceCents));
  const totalCents = taxableCents + taxCents + shippingCents;

  return {
    items: lines,
    itemCount,
    uniqueCategories: categories.size,
    subtotalCents,
    floorTotalCents,
    bundleDiscountCents,
    negotiatedDiscountCents: boundedNegotiatedCents,
    totalDiscountCents,
    taxableCents,
    taxCents,
    shippingCents,
    totalCents,
    totalWeightGrams,
    cartFingerprint: formatFingerprint(aggregated),
  };
}
