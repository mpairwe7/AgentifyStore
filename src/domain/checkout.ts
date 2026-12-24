import { verifyApprovalMandates } from '../crypto/ap2';
import { bytesToHex } from '../crypto/jws';
import {
  toOrderId,
  type Ap2MandateBundle,
  type CheckoutQuote,
  type CheckoutResult,
  type OrderReceipt,
  type PublicEcP256Jwk,
} from './types';

const inFlightNonces = new Set<string>();

function makeOrderId(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return `ord_${bytesToHex(bytes)}`;
}

export async function finalizeCheckout(
  quote: CheckoutQuote,
  mandateBundle: Ap2MandateBundle | null | undefined,
  usedNonces: Set<string>,
  nowMs = Date.now(),
  expectedBuyerPublicJwk?: PublicEcP256Jwk,
): Promise<CheckoutResult> {
  if (!mandateBundle) {
    return {
      ok: false,
      code: 'MISSING_MANDATE',
      message: 'Checkout requires human-signed AP2 Checkout and Payment Mandates.',
    };
  }

  const candidateNonce = typeof mandateBundle.nonce === 'string' ? mandateBundle.nonce : '';
  if (candidateNonce.length > 0 && (usedNonces.has(candidateNonce) || inFlightNonces.has(candidateNonce))) {
    return {
      ok: false,
      code: 'REPLAYED_NONCE',
      message: 'AP2 mandate nonce has already been consumed or is being processed.',
    };
  }

  if (candidateNonce.length > 0) {
    inFlightNonces.add(candidateNonce);
  }

  try {
    const verification = await verifyApprovalMandates(
      quote,
      mandateBundle,
      usedNonces,
      nowMs,
      expectedBuyerPublicJwk,
    );
    if (!verification.ok) {
      return { ok: false, code: verification.code, message: verification.message };
    }

    if (usedNonces.has(verification.nonce)) {
      return {
        ok: false,
        code: 'REPLAYED_NONCE',
        message: 'AP2 mandate nonce has already been consumed.',
      };
    }

    usedNonces.add(verification.nonce);

    const receipt: OrderReceipt = {
      orderId: toOrderId(makeOrderId()),
      quoteHash: quote.quoteHash,
      mandateId: verification.mandateId,
      paymentMethodLabel: mandateBundle.paymentMethodLabel,
      lines: quote.lines,
      subtotalCents: quote.subtotalCents,
      totalDiscountCents: quote.bundleDiscountCents + quote.negotiatedDiscountCents,
      shippingLabel: quote.shippingLabel,
      shippingCents: quote.shippingCents,
      taxCents: quote.taxCents,
      totalCents: quote.totalCents,
      createdAt: verification.verifiedAt,
      mandateBundle,
    };

    return { ok: true, receipt };
  } finally {
    if (candidateNonce.length > 0) {
      inFlightNonces.delete(candidateNonce);
    }
  }
}
