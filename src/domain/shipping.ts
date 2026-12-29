import type { ShippingQuote } from './types.js';

export interface SwiftShipRate {
  readonly id: string;
  readonly label: string;
  readonly etaDays: number;
  readonly baseCents: number;
  readonly perKgCents: number;
  readonly carbonGrams: number;
}

export const SWIFTSHIP_MIN_PREVIEW_WEIGHT_GRAMS = 400;

export function computeSwiftShipQuote(
  provider: string,
  rate: SwiftShipRate,
  totalWeightGrams: number,
): ShippingQuote {
  const safeWeightGrams = Number.isFinite(totalWeightGrams) ? Math.max(0, totalWeightGrams) : 0;
  const weightKg = safeWeightGrams / 1000;
  return {
    id: rate.id,
    label: rate.label,
    provider,
    etaDays: rate.etaDays,
    priceCents: Math.round(rate.baseCents + rate.perKgCents * weightKg),
    carbonGrams: Math.round(rate.carbonGrams + weightKg * 120),
    source: 'peer_swiftship',
  };
}

export function computeSwiftShipRates(
  provider: string,
  rates: readonly SwiftShipRate[],
  totalWeightGrams: number,
): ShippingQuote[] {
  return rates.map((rate) => computeSwiftShipQuote(provider, rate, totalWeightGrams));
}
