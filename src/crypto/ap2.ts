import { canonicalizeJson } from './jcs.js';
import { base64UrlDecode, base64UrlEncode, bytesToHex, sha256Hex, toUtf8Bytes } from './jws.js';
import { computeCartTotals, DEFAULT_SHIPPING_OPTION } from '../domain/cart.js';
import {
  toMandateId,
  toQuoteHash,
  type Ap2MandateBundle,
  type CartItem,
  type CheckoutQuote,
  type CheckoutQuotePayload,
  type MandateVerificationResult,
  type PublicEcP256Jwk,
  type ShippingQuote,
} from '../domain/types.js';

const decoder = new TextDecoder();
const QUOTE_TTL_MS = 10 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 1000;

export async function generateAp2UserKeyPair(): Promise<{
  privateKey: CryptoKey;
  publicJwk: PublicEcP256Jwk;
}> {
  const pair = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const rawPub = await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey);
  if (rawPub.kty !== 'EC' || rawPub.crv !== 'P-256' || typeof rawPub.x !== 'string' || typeof rawPub.y !== 'string') {
    throw new Error('Failed to export ECDSA P-256 public JWK for AP2 mandate');
  }
  return {
    privateKey: pair.privateKey,
    publicJwk: {
      kty: 'EC',
      crv: 'P-256',
      x: rawPub.x,
      y: rawPub.y,
    },
  };
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function extractQuotePayload(quote: CheckoutQuote): CheckoutQuotePayload {
  return {
    version: quote.version,
    currency: quote.currency,
    lines: quote.lines,
    subtotalCents: quote.subtotalCents,
    bundleDiscountCents: quote.bundleDiscountCents,
    negotiatedDiscountCents: quote.negotiatedDiscountCents,
    shippingOptionId: quote.shippingOptionId,
    shippingLabel: quote.shippingLabel,
    shippingCents: quote.shippingCents,
    taxCents: quote.taxCents,
    totalCents: quote.totalCents,
    cartFingerprint: quote.cartFingerprint,
    issuedAt: quote.issuedAt,
    expiresAt: quote.expiresAt,
  };
}

function isSameEcP256Jwk(a: unknown, b: PublicEcP256Jwk): boolean {
  if (typeof a !== 'object' || a === null) return false;
  const rec = a as Record<string, unknown>;
  return rec['kty'] === 'EC' && rec['crv'] === 'P-256' && rec['x'] === b.x && rec['y'] === b.y;
}

export async function buildCheckoutQuote(
  items: readonly CartItem[],
  negotiatedDiscountCents = 0,
  shippingOption: ShippingQuote = DEFAULT_SHIPPING_OPTION,
  nowMs = Date.now(),
): Promise<CheckoutQuote> {
  const totals = computeCartTotals(items, negotiatedDiscountCents, shippingOption);
  if (totals.itemCount === 0) {
    throw new Error('Cannot build checkout quote for an empty cart');
  }

  const lines = totals.items.map((line) => ({
    productId: line.product.id,
    sku: line.product.sku,
    name: line.product.name,
    quantity: line.quantity,
    unitPriceCents: line.unitPriceCents,
    lineSubtotalCents: line.lineSubtotalCents,
  }));

  const payload: CheckoutQuotePayload = {
    version: 'ap2-quote-v1',
    currency: 'USD',
    lines,
    subtotalCents: totals.subtotalCents,
    bundleDiscountCents: totals.bundleDiscountCents,
    negotiatedDiscountCents: totals.negotiatedDiscountCents,
    shippingOptionId: shippingOption.id,
    shippingLabel: shippingOption.label,
    shippingCents: totals.shippingCents,
    taxCents: totals.taxCents,
    totalCents: totals.totalCents,
    cartFingerprint: totals.cartFingerprint,
    issuedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + QUOTE_TTL_MS).toISOString(),
  };

  const quoteHash = toQuoteHash(await sha256Hex(canonicalizeJson(payload)));
  const lineItemsHash = await sha256Hex(canonicalizeJson(lines));

  return {
    ...payload,
    quoteHash,
    lineItemsHash,
  };
}

async function signEs256SdJwt(
  payload: Record<string, unknown>,
  privateKey: CryptoKey,
  typ: 'ap2+checkout+sd-jwt' | 'ap2+payment+sd-jwt',
): Promise<string> {
  const header = { alg: 'ES256', typ };
  const headerB64 = base64UrlEncode(toUtf8Bytes(canonicalizeJson(header)));
  const payloadB64 = base64UrlEncode(toUtf8Bytes(canonicalizeJson(payload)));
  const signingInput = toUtf8Bytes(`${headerB64}.${payloadB64}`);
  const sig = await globalThis.crypto.subtle.sign(
    { name: 'ECDSA', hash: { name: 'SHA-256' } },
    privateKey,
    signingInput,
  );
  return `${headerB64}.${payloadB64}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifyEs256SdJwt(
  token: unknown,
  publicJwk: unknown,
  expectedTyp: 'ap2+checkout+sd-jwt' | 'ap2+payment+sd-jwt',
): Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false; code: 'INVALID_FORMAT' | 'SIGNATURE_INVALID'; message: string }> {
  if (typeof token !== 'string' || typeof publicJwk !== 'object' || publicJwk === null) {
    return { ok: false, code: 'INVALID_FORMAT', message: `Malformed ${expectedTyp} token or public key` };
  }
  const keyRec = publicJwk as Record<string, unknown>;
  if (
    keyRec['kty'] !== 'EC' ||
    keyRec['crv'] !== 'P-256' ||
    typeof keyRec['x'] !== 'string' ||
    typeof keyRec['y'] !== 'string'
  ) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'Invalid ECDSA P-256 buyerPublicJwk' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, code: 'INVALID_FORMAT', message: `Malformed ${expectedTyp} token` };
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    return { ok: false, code: 'INVALID_FORMAT', message: `Empty segment in ${expectedTyp} token` };
  }

  try {
    const headerRaw: unknown = JSON.parse(decoder.decode(base64UrlDecode(headerB64)));
    if (typeof headerRaw !== 'object' || headerRaw === null) {
      return { ok: false, code: 'INVALID_FORMAT', message: 'Invalid AP2 JWT header object' };
    }
    const header = headerRaw as Record<string, unknown>;
    if (header['alg'] !== 'ES256' || header['typ'] !== expectedTyp) {
      return { ok: false, code: 'INVALID_FORMAT', message: `Unexpected AP2 JWT header for ${expectedTyp}` };
    }

    const publicKey = await globalThis.crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: keyRec['x'],
        y: keyRec['y'],
        ext: true,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await globalThis.crypto.subtle.verify(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      publicKey,
      base64UrlDecode(sigB64),
      toUtf8Bytes(`${headerB64}.${payloadB64}`),
    );
    if (!valid) {
      return { ok: false, code: 'SIGNATURE_INVALID', message: `ECDSA P-256 signature failed for ${expectedTyp}` };
    }

    const payloadRaw: unknown = JSON.parse(decoder.decode(base64UrlDecode(payloadB64)));
    if (typeof payloadRaw !== 'object' || payloadRaw === null || Array.isArray(payloadRaw)) {
      return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 payload must be a JSON object' };
    }
    return { ok: true, payload: payloadRaw as Record<string, unknown> };
  } catch (error) {
    return {
      ok: false,
      code: 'SIGNATURE_INVALID',
      message: error instanceof Error ? error.message : 'AP2 verification error',
    };
  }
}

export async function createUserApprovalMandates(
  quote: CheckoutQuote,
  paymentMethodLabel: string,
  userKeyPair?: { privateKey: CryptoKey; publicJwk: PublicEcP256Jwk },
  nowMs = Date.now(),
  ttlMs = QUOTE_TTL_MS,
): Promise<Ap2MandateBundle> {
  const keys = userKeyPair ?? (await generateAp2UserKeyPair());
  const mandateId = toMandateId(`mnd_${randomHex(8)}`);
  const nonce = randomHex(16);
  const issuedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlMs).toISOString();

  const checkoutPayload = {
    jti: mandateId,
    quoteHash: quote.quoteHash,
    lineItemsHash: quote.lineItemsHash,
    totalCents: quote.totalCents,
    currency: quote.currency,
    nonce,
    iat: issuedAt,
    exp: expiresAt,
    cnf: { jwk: keys.publicJwk },
    human_presence: true,
  };

  const checkoutMandateSdJwt = await signEs256SdJwt(checkoutPayload, keys.privateKey, 'ap2+checkout+sd-jwt');
  const checkoutMandateHash = await sha256Hex(checkoutMandateSdJwt);

  const paymentPayload = {
    jti: `${mandateId}_pay`,
    checkoutMandateHash,
    quoteHash: quote.quoteHash,
    maxAmountCents: quote.totalCents,
    currency: quote.currency,
    paymentRail: paymentMethodLabel,
    nonce,
    iat: issuedAt,
    exp: expiresAt,
    cnf: { jwk: keys.publicJwk },
  };

  const paymentMandateSdJwt = await signEs256SdJwt(paymentPayload, keys.privateKey, 'ap2+payment+sd-jwt');

  return {
    mandateId,
    checkoutMandateSdJwt,
    paymentMandateSdJwt,
    buyerPublicJwk: keys.publicJwk,
    paymentMethodLabel,
    nonce,
    issuedAt,
    expiresAt,
  };
}

export async function verifyApprovalMandates(
  quote: CheckoutQuote,
  bundle: Ap2MandateBundle | null | undefined,
  usedNonces: ReadonlySet<string>,
  nowMs = Date.now(),
  expectedBuyerPublicJwk?: PublicEcP256Jwk,
): Promise<MandateVerificationResult> {
  if (!bundle) {
    return {
      ok: false,
      code: 'MISSING_MANDATE',
      message: 'Checkout requires human-signed AP2 Checkout and Payment Mandates.',
    };
  }

  if (expectedBuyerPublicJwk && !isSameEcP256Jwk(bundle.buyerPublicJwk, expectedBuyerPublicJwk)) {
    return {
      ok: false,
      code: 'SIGNATURE_INVALID',
      message: 'AP2 mandate key does not match the trusted buyer session key.',
    };
  }

  const checkoutCheck = await verifyEs256SdJwt(bundle.checkoutMandateSdJwt, bundle.buyerPublicJwk, 'ap2+checkout+sd-jwt');
  if (!checkoutCheck.ok) {
    return checkoutCheck;
  }

  const paymentCheck = await verifyEs256SdJwt(bundle.paymentMandateSdJwt, bundle.buyerPublicJwk, 'ap2+payment+sd-jwt');
  if (!paymentCheck.ok) {
    return paymentCheck;
  }

  const cp = checkoutCheck.payload;
  const pp = paymentCheck.payload;

  const nonce = cp['nonce'];
  if (typeof nonce !== 'string' || nonce.length < 8 || pp['nonce'] !== nonce || bundle.nonce !== nonce) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 mandate nonce mismatch' };
  }

  if (usedNonces.has(nonce)) {
    return { ok: false, code: 'REPLAYED_NONCE', message: 'AP2 mandate nonce has already been consumed' };
  }

  const cpCnf = cp['cnf'] as { jwk?: unknown } | undefined;
  const ppCnf = pp['cnf'] as { jwk?: unknown } | undefined;
  if (!isSameEcP256Jwk(cpCnf?.jwk, bundle.buyerPublicJwk) || !isSameEcP256Jwk(ppCnf?.jwk, bundle.buyerPublicJwk)) {
    return { ok: false, code: 'SIGNATURE_INVALID', message: 'AP2 cnf.jwk does not match buyerPublicJwk' };
  }

  if (cp['human_presence'] !== true) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 CheckoutMandate requires human_presence: true' };
  }

  if (
    cp['jti'] !== bundle.mandateId ||
    pp['jti'] !== `${bundle.mandateId}_pay` ||
    pp['paymentRail'] !== bundle.paymentMethodLabel
  ) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 mandate identifier or payment rail mismatch' };
  }

  const iatMs = typeof cp['iat'] === 'string' ? Date.parse(cp['iat']) : Number.NaN;
  const payIatMs = typeof pp['iat'] === 'string' ? Date.parse(pp['iat']) : Number.NaN;
  const quoteIatMs = typeof quote.issuedAt === 'string' ? Date.parse(quote.issuedAt) : Number.NaN;
  const expMs = typeof cp['exp'] === 'string' ? Date.parse(cp['exp']) : Number.NaN;
  const payExpMs = typeof pp['exp'] === 'string' ? Date.parse(pp['exp']) : Number.NaN;
  const quoteExpMs = typeof quote.expiresAt === 'string' ? Date.parse(quote.expiresAt) : Number.NaN;

  if (
    !Number.isFinite(iatMs) ||
    !Number.isFinite(payIatMs) ||
    !Number.isFinite(quoteIatMs) ||
    !Number.isFinite(expMs) ||
    !Number.isFinite(payExpMs) ||
    !Number.isFinite(quoteExpMs)
  ) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 mandate or quote contains an invalid timestamp' };
  }

  if (
    iatMs > nowMs + MAX_CLOCK_SKEW_MS ||
    payIatMs > nowMs + MAX_CLOCK_SKEW_MS ||
    quoteIatMs > nowMs + MAX_CLOCK_SKEW_MS ||
    iatMs > expMs ||
    payIatMs > payExpMs ||
    quoteIatMs > quoteExpMs
  ) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 mandate issuedAt timestamp is invalid' };
  }

  if (
    expMs - iatMs > QUOTE_TTL_MS ||
    payExpMs - payIatMs > QUOTE_TTL_MS ||
    quoteExpMs - quoteIatMs > QUOTE_TTL_MS
  ) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 mandate or quote TTL exceeds maximum allowed window' };
  }

  if (bundle.issuedAt !== cp['iat'] || bundle.expiresAt !== cp['exp']) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'AP2 mandate bundle timestamps do not match signed claims' };
  }

  if (nowMs > expMs || nowMs > payExpMs || nowMs > quoteExpMs) {
    return { ok: false, code: 'EXPIRED', message: 'AP2 mandate or checkout quote has expired' };
  }

  const liveQuoteHash = await sha256Hex(canonicalizeJson(extractQuotePayload(quote)));
  const liveLinesHash = await sha256Hex(canonicalizeJson(quote.lines));

  if (
    liveQuoteHash !== quote.quoteHash ||
    quote.lineItemsHash !== liveLinesHash ||
    cp['quoteHash'] !== liveQuoteHash ||
    pp['quoteHash'] !== liveQuoteHash ||
    cp['lineItemsHash'] !== liveLinesHash
  ) {
    return {
      ok: false,
      code: 'QUOTE_HASH_MISMATCH',
      message: 'Cart or quote payload changed after the buyer signed the AP2 mandate.',
    };
  }

  const expectedCheckoutHash = await sha256Hex(bundle.checkoutMandateSdJwt);
  if (pp['checkoutMandateHash'] !== expectedCheckoutHash) {
    return {
      ok: false,
      code: 'SIGNATURE_INVALID',
      message: 'Payment mandate is not cryptographically bound to the checkout mandate.',
    };
  }

  const maxAmountCents = pp['maxAmountCents'];
  const checkoutTotalCents = cp['totalCents'];
  if (
    !Number.isInteger(quote.totalCents) ||
    quote.totalCents <= 0 ||
    !Number.isInteger(maxAmountCents) ||
    !Number.isInteger(checkoutTotalCents) ||
    checkoutTotalCents !== quote.totalCents ||
    (maxAmountCents as number) < quote.totalCents ||
    cp['currency'] !== quote.currency ||
    pp['currency'] !== quote.currency
  ) {
    return {
      ok: false,
      code: 'AMOUNT_EXCEEDED',
      message: 'Authorized AP2 payment mandate amount does not cover the checkout quote total.',
    };
  }

  return {
    ok: true,
    mandateId: bundle.mandateId,
    nonce,
    quoteHash: quote.quoteHash,
    verifiedAt: new Date(nowMs).toISOString(),
  };
}
