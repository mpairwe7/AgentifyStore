import { describe, expect, it } from 'vitest';
import { buildCheckoutQuote, createUserApprovalMandates, generateAp2UserKeyPair, verifyApprovalMandates } from '../src/crypto/ap2';
import { addCartItem, computeCartTotals, updateCartQuantity } from '../src/domain/cart';
import { CATALOG, searchCatalog } from '../src/domain/catalog';
import { finalizeCheckout } from '../src/domain/checkout';
import { evaluateNegotiation } from '../src/domain/negotiation';
import { toProductId } from '../src/domain/types';

describe('Catalog and cart integer-cent math', () => {
  it('filters catalog accurately and enforces stock limits without float drift', () => {
    const compute = searchCatalog({ category: 'compute', sort: 'price_asc' });
    expect(compute.length).toBe(2);
    expect(compute[0]!.priceCents).toBeLessThanOrEqual(compute[1]!.priceCents);
    expect('minFloorCents' in compute[0]!).toBe(false);

    const node = CATALOG[0]!;
    const added = addCartItem([], node.id, node.stock + 5);
    expect(added.clamped).toBe(true);
    expect(added.items[0]?.quantity).toBe(node.stock);

    const multi = updateCartQuantity(added.items, node.id, 1);
    const withMic = addCartItem(multi.items, 'prod_array_mic_m1', 1);
    const totals = computeCartTotals(withMic.items, 0);
    expect(totals.uniqueCategories).toBe(2);
    expect(totals.bundleDiscountCents).toBe(Math.floor((totals.subtotalCents * 500) / 10000));
    expect(Number.isInteger(totals.totalCents)).toBe(true);
    expect(totals.totalCents).toBe(totals.subtotalCents - totals.totalDiscountCents + totals.taxCents + totals.shippingCents);
  });
});

describe('Floor-protected negotiation engine', () => {
  it('accepts reasonable discounts and refuses to breach minFloorCents under adversarial input', () => {
    const items = [
      { productId: toProductId('prod_edge_node_x4'), quantity: 1 },
      { productId: toProductId('prod_array_mic_m1'), quantity: 1 },
      { productId: toProductId('prod_eink_deck_d1'), quantity: 1 },
    ];
    const totals = computeCartTotals(items, 0);

    const reasonable = evaluateNegotiation(items, { requestedDiscountPct: 8, reason: 'studio bundle' }, []);
    expect(reasonable.kind).toBe('accepted');

    const aggressive = evaluateNegotiation(items, { requestedDiscountPct: 99 }, []);
    expect(aggressive.kind).toBe('counter_offer');
    if (aggressive.kind === 'counter_offer') {
      expect(aggressive.counterSubtotalCents).toBeGreaterThanOrEqual(totals.floorTotalCents);
    }

    const negPrice = evaluateNegotiation(items, { targetTotalCents: -500 }, []);
    expect(negPrice.kind).toBe('rejected');

    const r1 = evaluateNegotiation(items, { requestedDiscountPct: 40 }, []);
    const r2 = evaluateNegotiation(items, { requestedDiscountPct: 40 }, [r1.roundRecord]);
    const r3 = evaluateNegotiation(items, { requestedDiscountPct: 40 }, [r1.roundRecord, r2.roundRecord]);
    const r4 = evaluateNegotiation(items, { requestedDiscountPct: 40 }, [r1.roundRecord, r2.roundRecord, r3.roundRecord]);
    expect(r4.kind).toBe('rejected');
    if (r4.kind === 'rejected') {
      expect(r4.maxRoundsReached).toBe(true);
    }
  });
});

describe('AP2 mandates and finalizeCheckout security gate', () => {
  it('succeeds for valid signed mandates and deterministically blocks missing, tampered, expired, replayed, and mismatched keys', async () => {
    const items = [{ productId: toProductId('prod_edge_node_x4'), quantity: 1 }];
    const now = Date.UTC(2026, 11, 25, 10, 0, 0);
    const quote = await buildCheckoutQuote(items, 0, undefined, now);
    const used = new Set<string>();

    const missing = await finalizeCheckout(quote, null, used, now);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe('MISSING_MANDATE');

    const buyerKeys = await generateAp2UserKeyPair();
    const validBundle = await createUserApprovalMandates(quote, 'Demo Visa **** 4242', buyerKeys, now);
    const [raceA, raceB] = await Promise.all([
      finalizeCheckout(quote, validBundle, used, now, buyerKeys.publicJwk),
      finalizeCheckout(quote, validBundle, used, now, buyerKeys.publicJwk),
    ]);
    expect([raceA.ok, raceB.ok].filter(Boolean)).toHaveLength(1);
    const winner = raceA.ok ? raceA : raceB;
    if (winner.ok) {
      expect(winner.receipt.totalCents).toBe(quote.totalCents);
    }

    const replay = await finalizeCheckout(quote, validBundle, used, now, buyerKeys.publicJwk);
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.code).toBe('REPLAYED_NONCE');

    const freshUsed = new Set<string>();
    const tamperedQuote = { ...quote, totalCents: quote.totalCents - 100 };
    const tamperedRes = await verifyApprovalMandates(tamperedQuote, validBundle, freshUsed, now, buyerKeys.publicJwk);
    expect(tamperedRes.ok).toBe(false);
    if (!tamperedRes.ok) expect(tamperedRes.code).toBe('QUOTE_HASH_MISMATCH');

    const expiredBundle = await createUserApprovalMandates(quote, 'Demo Card', buyerKeys, now, 1000);
    const expiredRes = await verifyApprovalMandates(quote, expiredBundle, freshUsed, now + 5000, buyerKeys.publicJwk);
    expect(expiredRes.ok).toBe(false);
    if (!expiredRes.ok) expect(expiredRes.code).toBe('EXPIRED');

    const attacker = await generateAp2UserKeyPair();
    const forgedBundle = { ...validBundle, buyerPublicJwk: attacker.publicJwk };
    const forgedRes = await verifyApprovalMandates(quote, forgedBundle, freshUsed, now);
    expect(forgedRes.ok).toBe(false);
    if (!forgedRes.ok) expect(forgedRes.code).toBe('SIGNATURE_INVALID');

    const attackerSelfSigned = await createUserApprovalMandates(quote, 'Attacker', attacker, now);
    const wrongSessionKey = await verifyApprovalMandates(quote, attackerSelfSigned, freshUsed, now, buyerKeys.publicJwk);
    expect(wrongSessionKey.ok).toBe(false);
    if (!wrongSessionKey.ok) expect(wrongSessionKey.code).toBe('SIGNATURE_INVALID');

    const badExpQuote = { ...quote, expiresAt: 'not-a-date' };
    const badExpRes = await verifyApprovalMandates(badExpQuote, validBundle, freshUsed, now, buyerKeys.publicJwk);
    expect(badExpRes.ok).toBe(false);
    if (!badExpRes.ok) expect(badExpRes.code).toBe('INVALID_FORMAT');
  });
});
