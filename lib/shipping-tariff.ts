import swiftshipTariffs from '../public/peers/swiftship-logistics/data.json' with { type: 'json' };
import { DEFAULT_SHIPPING_OPTION } from '../src/domain/cart.js';
import { computeSwiftShipQuote } from '../src/domain/shipping.js';
import type { ShippingQuote } from '../src/domain/types.js';

export const SUPPORTED_SHIPPING_OPTION_IDS: readonly string[] = [
  DEFAULT_SHIPPING_OPTION.id,
  ...swiftshipTariffs.rates.map((entry) => entry.id),
];

export function resolveAuthoritativeShippingQuote(
  shippingOptionId: string,
  totalWeightGrams: number,
): ShippingQuote | null {
  if (shippingOptionId === DEFAULT_SHIPPING_OPTION.id) {
    return DEFAULT_SHIPPING_OPTION;
  }
  const rate = swiftshipTariffs.rates.find((entry) => entry.id === shippingOptionId);
  if (!rate) return null;
  return computeSwiftShipQuote(swiftshipTariffs.provider, rate, totalWeightGrams);
}
