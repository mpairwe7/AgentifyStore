export type ProductId = string & { readonly __brand: 'ProductId' };
export type Sku = string & { readonly __brand: 'Sku' };
export type OrderId = string & { readonly __brand: 'OrderId' };
export type MandateId = string & { readonly __brand: 'MandateId' };
export type QuoteHash = string & { readonly __brand: 'QuoteHash' };
export type TraceId = string & { readonly __brand: 'TraceId' };

export type ProductCategory = 'compute' | 'audio' | 'input' | 'security' | 'power' | 'accessories';

export type ArtworkVariant =
  | 'compute-cube'
  | 'pocket-node'
  | 'beam-mic'
  | 'studio-dac'
  | 'eink-console'
  | 'mech-board'
  | 'fido-key'
  | 'privacy-cam'
  | 'power-dock'
  | 'mini-ups'
  | 'cable-loom'
  | 'acoustic-panel';

export interface Product {
  readonly id: ProductId;
  readonly sku: Sku;
  readonly name: string;
  readonly category: ProductCategory;
  readonly tagline: string;
  readonly description: string;
  readonly priceCents: number;
  readonly minFloorCents: number;
  readonly stock: number;
  readonly weightGrams: number;
  readonly bundleTags: readonly string[];
  readonly specs: Readonly<Record<string, string>>;
  readonly artworkVariant: ArtworkVariant;
}

export interface PublicProduct extends Omit<Product, 'minFloorCents'> {}

export interface CartItem {
  readonly productId: ProductId;
  readonly quantity: number;
}

export interface CartLineSummary {
  readonly product: PublicProduct;
  readonly quantity: number;
  readonly unitPriceCents: number;
  readonly lineSubtotalCents: number;
  readonly lineFloorCents: number;
  readonly lineWeightGrams: number;
}

export interface ShippingQuote {
  readonly id: string;
  readonly label: string;
  readonly provider: string;
  readonly etaDays: number;
  readonly priceCents: number;
  readonly carbonGrams: number;
  readonly source: 'default_store' | 'peer_swiftship';
}

export interface CartTotals {
  readonly items: readonly CartLineSummary[];
  readonly itemCount: number;
  readonly uniqueCategories: number;
  readonly subtotalCents: number;
  readonly floorTotalCents: number;
  readonly bundleDiscountCents: number;
  readonly negotiatedDiscountCents: number;
  readonly totalDiscountCents: number;
  readonly taxableCents: number;
  readonly taxCents: number;
  readonly shippingCents: number;
  readonly totalCents: number;
  readonly totalWeightGrams: number;
  readonly cartFingerprint: string;
}

export interface NegotiationProposal {
  readonly requestedDiscountPct?: number;
  readonly targetTotalCents?: number;
  readonly reason?: string;
}

export interface NegotiationRound {
  readonly round: number;
  readonly requestedDiscountCents: number;
  readonly offeredDiscountCents: number;
  readonly outcome: 'accepted' | 'counter_offer' | 'rejected';
  readonly rationale: string;
  readonly timestamp: string;
}

export type NegotiationResult =
  | {
      readonly kind: 'accepted';
      readonly round: number;
      readonly appliedDiscountCents: number;
      readonly effectiveDiscountPct: number;
      readonly newSubtotalAfterDiscountCents: number;
      readonly rationale: string;
      readonly roundRecord: NegotiationRound;
    }
  | {
      readonly kind: 'counter_offer';
      readonly round: number;
      readonly offeredDiscountCents: number;
      readonly effectiveDiscountPct: number;
      readonly counterSubtotalCents: number;
      readonly rationale: string;
      readonly roundRecord: NegotiationRound;
    }
  | {
      readonly kind: 'rejected';
      readonly round: number;
      readonly rationale: string;
      readonly maxRoundsReached: boolean;
      readonly roundRecord: NegotiationRound;
    };

export interface CheckoutQuoteLine {
  readonly productId: ProductId;
  readonly sku: Sku;
  readonly name: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
  readonly lineSubtotalCents: number;
}

export interface CheckoutQuotePayload {
  readonly version: 'ap2-quote-v1';
  readonly currency: 'USD';
  readonly lines: readonly CheckoutQuoteLine[];
  readonly subtotalCents: number;
  readonly bundleDiscountCents: number;
  readonly negotiatedDiscountCents: number;
  readonly shippingOptionId: string;
  readonly shippingLabel: string;
  readonly shippingCents: number;
  readonly taxCents: number;
  readonly totalCents: number;
  readonly cartFingerprint: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface CheckoutQuote extends CheckoutQuotePayload {
  readonly quoteHash: QuoteHash;
  readonly lineItemsHash: string;
}

export interface PublicEcP256Jwk {
  readonly kty: 'EC';
  readonly crv: 'P-256';
  readonly x: string;
  readonly y: string;
}

export interface Ap2MandateBundle {
  readonly mandateId: MandateId;
  readonly checkoutMandateSdJwt: string;
  readonly paymentMandateSdJwt: string;
  readonly buyerPublicJwk: PublicEcP256Jwk;
  readonly paymentMethodLabel: string;
  readonly nonce: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export type MandateVerificationFailureCode =
  | 'MISSING_MANDATE'
  | 'SIGNATURE_INVALID'
  | 'QUOTE_HASH_MISMATCH'
  | 'EXPIRED'
  | 'REPLAYED_NONCE'
  | 'AMOUNT_EXCEEDED'
  | 'INVALID_FORMAT';

export type MandateVerificationResult =
  | {
      readonly ok: true;
      readonly mandateId: MandateId;
      readonly nonce: string;
      readonly quoteHash: QuoteHash;
      readonly verifiedAt: string;
    }
  | {
      readonly ok: false;
      readonly code: MandateVerificationFailureCode;
      readonly message: string;
    };

export interface OrderReceipt {
  readonly orderId: OrderId;
  readonly quoteHash: QuoteHash;
  readonly mandateId: MandateId;
  readonly paymentMethodLabel: string;
  readonly lines: readonly CheckoutQuoteLine[];
  readonly subtotalCents: number;
  readonly totalDiscountCents: number;
  readonly shippingLabel: string;
  readonly shippingCents: number;
  readonly taxCents: number;
  readonly totalCents: number;
  readonly createdAt: string;
  readonly mandateBundle: Ap2MandateBundle;
}

export type CheckoutResult =
  | { readonly ok: true; readonly receipt: OrderReceipt }
  | { readonly ok: false; readonly code: MandateVerificationFailureCode; readonly message: string };

export function isProductId(value: string): value is ProductId {
  return /^prod_[a-z0-9_]+$/.test(value);
}

export function isSku(value: string): value is Sku {
  return /^AFS-[A-Z]{2}-[A-Z0-9]{4}$/.test(value);
}

export function toProductId(value: string): ProductId {
  if (!isProductId(value)) {
    throw new Error(`Invalid ProductId: '${value}'`);
  }
  return value;
}

export function toOrderId(value: string): OrderId {
  if (!/^ord_[a-zA-Z0-9_-]+$/.test(value)) {
    throw new Error(`Invalid OrderId: '${value}'`);
  }
  return value as OrderId;
}

export function toMandateId(value: string): MandateId {
  if (!/^mnd_[a-zA-Z0-9_-]+$/.test(value)) {
    throw new Error(`Invalid MandateId: '${value}'`);
  }
  return value as MandateId;
}

export function toQuoteHash(value: string): QuoteHash {
  if (!/^[a-f0-9]{64}$/.test(value)) {
    throw new Error(`Invalid QuoteHash: '${value}'`);
  }
  return value as QuoteHash;
}

export function toTraceId(value: string): TraceId {
  if (value.trim().length === 0) {
    throw new Error('TraceId cannot be empty');
  }
  return value as TraceId;
}

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}$${dollars.toLocaleString('en-US')}.${rem.toString().padStart(2, '0')}`;
}
