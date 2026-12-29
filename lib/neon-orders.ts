import { neon } from '@neondatabase/serverless';
import { verifyApprovalMandates } from '../src/crypto/ap2.js';
import { base64UrlDecode, bytesToHex, containsPrivateKeyScalar, toUtf8Bytes } from '../src/crypto/jws.js';
import { computeCartTotals, DEFAULT_SHIPPING_OPTION } from '../src/domain/cart.js';
import { getProductById } from '../src/domain/catalog.js';
import {
  toMandateId,
  toOrderId,
  toProductId,
  toQuoteHash,
  type Ap2MandateBundle,
  type CartItem,
  type CheckoutQuote,
  type CheckoutQuoteLine,
  type OrderReceipt,
  type PublicEcP256Jwk,
} from '../src/domain/types.js';
import { containsSecretPattern, SlyDataVault } from '../src/runtime/sly-data.js';
import { resolveAuthoritativeShippingQuote } from './shipping-tariff.js';

export type SqlRunner = (
  strings: TemplateStringsArray,
  ...params: unknown[]
) => Promise<Record<string, unknown>[]>;

const ORDER_ID_RE = /^ord_[A-Za-z0-9_-]{8,64}$/;
const MANDATE_ID_RE = /^mnd_[A-Za-z0-9_-]{8,64}$/;
const MAX_JSON_DEPTH = 16;
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_BODY_KEYS = new Set(['orderId', 'quote', 'mandateBundle']);
const ALLOWED_QUOTE_KEYS = new Set([
  'version',
  'currency',
  'lines',
  'subtotalCents',
  'bundleDiscountCents',
  'negotiatedDiscountCents',
  'shippingOptionId',
  'shippingLabel',
  'shippingCents',
  'taxCents',
  'totalCents',
  'cartFingerprint',
  'issuedAt',
  'expiresAt',
  'quoteHash',
  'lineItemsHash',
]);
const ALLOWED_LINE_KEYS = new Set([
  'productId',
  'sku',
  'name',
  'quantity',
  'unitPriceCents',
  'lineSubtotalCents',
]);
const ALLOWED_MANDATE_KEYS = new Set([
  'mandateId',
  'checkoutMandateSdJwt',
  'paymentMandateSdJwt',
  'buyerPublicJwk',
  'paymentMethodLabel',
  'nonce',
  'issuedAt',
  'expiresAt',
]);
const ALLOWED_JWK_KEYS = new Set(['kty', 'crv', 'x', 'y']);

const SLY_DATA_GUARD = new SlyDataVault();
const TEXT_DECODER = new TextDecoder();
const sqlRunnerCache = new Map<string, SqlRunner>();

function findUnexpectedKey(obj: Record<string, unknown>, allowed: ReadonlySet<string>): string | null {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return key;
  }
  return null;
}

function safeLabel(input: string): string {
  return input.length > 64 ? `${input.slice(0, 64)}…` : input;
}

export function isNeonConfigured(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const url = env['DATABASE_URL'];
  return typeof url === 'string' && url.trim().length > 0;
}

function getSqlRunner(override?: SqlRunner): SqlRunner {
  if (override) return override;
  const connectionString = process.env['DATABASE_URL']?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured');
  }
  const cached = sqlRunnerCache.get(connectionString);
  if (cached) return cached;
  const runner = neon(connectionString) as unknown as SqlRunner;
  sqlRunnerCache.set(connectionString, runner);
  return runner;
}

export async function hashClientBucket(prefix: string, request: Request): Promise<string> {
  const vercelForwarded = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  const realIp = request.headers.get('x-real-ip')?.trim();
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const clientId = vercelForwarded || realIp || forwarded || 'anonymous';
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toUtf8Bytes(`${prefix}:${clientId}`));
  return `${prefix}_${bytesToHex(new Uint8Array(digest)).slice(0, 48)}`;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

export async function enforceNeonRateLimit(
  bucketKey: string,
  maxRequests = 30,
  windowSeconds = 60,
  sqlOverride?: SqlRunner,
): Promise<RateLimitResult> {
  const sql = getSqlRunner(sqlOverride);
  const rows = await sql`
    INSERT INTO api_rate_limits (bucket_key, window_start, request_count, updated_at)
    VALUES (${bucketKey}, NOW(), 1, NOW())
    ON CONFLICT (bucket_key) DO UPDATE SET
      request_count = CASE
        WHEN api_rate_limits.window_start + make_interval(secs => ${windowSeconds}::int) <= NOW() THEN 1
        ELSE api_rate_limits.request_count + 1
      END,
      window_start = CASE
        WHEN api_rate_limits.window_start + make_interval(secs => ${windowSeconds}::int) <= NOW() THEN NOW()
        ELSE api_rate_limits.window_start
      END,
      updated_at = NOW()
    RETURNING
      request_count,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_start + make_interval(secs => ${windowSeconds}::int) - NOW()))))::int AS retry_after
  `;
  const row = rows[0];
  const count = Number(row?.['request_count'] ?? 1);
  const retryAfter = Math.max(1, Number(row?.['retry_after'] ?? windowSeconds));
  if (count === 1 && Math.random() < 0.05) {
    await sql`
      DELETE FROM api_rate_limits
      WHERE bucket_key IN (
        SELECT bucket_key FROM api_rate_limits
        WHERE updated_at < NOW() - INTERVAL '1 hour'
        LIMIT 50
      )
    `.catch(() => []);
  }
  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    retryAfterSeconds: retryAfter,
  };
}

export interface NeonHealthResult {
  readonly ok: true;
  readonly database: 'neon';
  readonly configured: true;
  readonly connected: true;
  readonly databaseName: string;
  readonly postgresVersion: string;
  readonly orderCount: number;
  readonly latencyMs: number;
}

export async function checkNeonHealth(sqlOverride?: SqlRunner): Promise<NeonHealthResult> {
  const sql = getSqlRunner(sqlOverride);
  const start = performance.now();
  const rows = await sql`
    SELECT
      current_database() AS database_name,
      version() AS pg_version,
      (SELECT count(*)::int FROM ap2_orders) AS order_count,
      to_regclass('public.api_rate_limits') AS rate_limit_table
  `;
  const latencyMs = Math.round((performance.now() - start) * 100) / 100;
  const row = rows[0];
  if (row?.['rate_limit_table'] !== 'api_rate_limits') {
    throw new Error('Schema migration incomplete: api_rate_limits table missing');
  }
  const rawVersion = typeof row?.['pg_version'] === 'string' ? row['pg_version'] : 'unknown';
  const versionSummary = rawVersion.split(' on ')[0] ?? rawVersion;

  return {
    ok: true,
    database: 'neon',
    configured: true,
    connected: true,
    databaseName: typeof row?.['database_name'] === 'string' ? row['database_name'] : 'unknown',
    postgresVersion: versionSummary,
    orderCount: typeof row?.['order_count'] === 'number' ? row['order_count'] : Number(row?.['order_count'] ?? 0),
    latencyMs,
  };
}

function mapOrderRow(row: Record<string, unknown>): OrderReceipt {
  const createdRaw = row['created_at'];
  const createdAt =
    createdRaw instanceof Date
      ? createdRaw.toISOString()
      : typeof createdRaw === 'string'
        ? createdRaw
        : new Date(0).toISOString();

  return {
    orderId: toOrderId(String(row['order_id'] ?? '')),
    quoteHash: toQuoteHash(String(row['quote_hash'] ?? '')),
    mandateId: toMandateId(String(row['mandate_id'] ?? '')),
    paymentMethodLabel: String(row['payment_method_label'] ?? ''),
    lines: Array.isArray(row['line_items']) ? (row['line_items'] as CheckoutQuoteLine[]) : [],
    subtotalCents: Number(row['subtotal_cents'] ?? 0),
    totalDiscountCents: Number(row['total_discount_cents'] ?? 0),
    shippingLabel: String(row['shipping_label'] ?? ''),
    shippingCents: Number(row['shipping_cents'] ?? 0),
    taxCents: Number(row['tax_cents'] ?? 0),
    totalCents: Number(row['total_cents'] ?? 0),
    createdAt,
    mandateBundle: row['mandate_bundle'] as Ap2MandateBundle,
  };
}

export async function listVerifiedOrders(limit = 20, sqlOverride?: SqlRunner): Promise<OrderReceipt[]> {
  const safeLimit = Number.isFinite(limit) ? Math.min(50, Math.max(1, Math.trunc(limit))) : 20;
  const sql = getSqlRunner(sqlOverride);
  const rows = await sql`
    SELECT
      order_id,
      mandate_id,
      quote_hash,
      payment_method_label,
      shipping_label,
      subtotal_cents,
      total_discount_cents,
      shipping_cents,
      tax_cents,
      total_cents,
      line_items,
      mandate_bundle,
      created_at
    FROM ap2_orders
    ORDER BY created_at DESC
    LIMIT ${safeLimit}
  `;
  return rows.map(mapOrderRow);
}

type BoundaryScanResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'INVALID_FORMAT' | 'SLY_DATA_REJECTED'; readonly message: string };

const CRYPTO_BASE64URL_KEYS = new Set([
  'checkoutMandateSdJwt',
  'paymentMandateSdJwt',
  'x',
  'y',
]);

function scanExternalPayload(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
  keyName = '',
): BoundaryScanResult {
  if (depth > MAX_JSON_DEPTH) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'Payload nesting depth exceeds security limit.' };
  }
  if (typeof value === 'string') {
    const isOpaqueCryptoField = CRYPTO_BASE64URL_KEYS.has(keyName) && /^[A-Za-z0-9_.-]+$/.test(value);
    if (isOpaqueCryptoField ? value.includes('PRIVATE KEY-----') : containsSecretPattern(value)) {
      return { ok: false, code: 'SLY_DATA_REJECTED', message: 'Secret token or private key material must never be sent to Neon Postgres.' };
    }
    return { ok: true };
  }
  if (typeof value !== 'object' || value === null) return { ok: true };
  if (seen.has(value)) return { ok: true };
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      const check = scanExternalPayload(item, depth + 1, seen);
      if (!check.ok) return check;
    }
    return { ok: true };
  }

  for (const [key, nested] of Object.entries(value)) {
    if (PROTOTYPE_KEYS.has(key)) {
      return {
        ok: false,
        code: 'INVALID_FORMAT',
        message: `Forbidden object key '${safeLabel(key)}' rejected.`,
      };
    }
    if (SLY_DATA_GUARD.isForbiddenKey(key)) {
      return {
        ok: false,
        code: 'SLY_DATA_REJECTED',
        message: `Forbidden private sly_data key '${safeLabel(key)}' must never be sent to Neon Postgres.`,
      };
    }
    const check = scanExternalPayload(nested, depth + 1, seen, key);
    if (!check.ok) return check;
  }
  return { ok: true };
}

function scanSdJwtClaims(token: unknown): BoundaryScanResult {
  if (typeof token !== 'string') {
    return { ok: false, code: 'INVALID_FORMAT', message: 'SD-JWT token must be a string.' };
  }
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'Malformed SD-JWT token structure.' };
  }
  for (const segment of [parts[0], parts[1]]) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(base64UrlDecode(segment)));
    } catch {
      return { ok: false, code: 'INVALID_FORMAT', message: 'SD-JWT segment is not valid base64url JSON.' };
    }
    const scan = scanExternalPayload(parsed);
    if (!scan.ok) return scan;
    if (containsPrivateKeyScalar(parsed)) {
      return { ok: false, code: 'SLY_DATA_REJECTED', message: 'Private key material detected inside SD-JWT.' };
    }
  }
  return { ok: true };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const rec = error as { code?: unknown; cause?: unknown };
  if (rec.code === '23505') return true;
  if (typeof rec.cause === 'object' && rec.cause !== null) {
    return (rec.cause as { code?: unknown }).code === '23505';
  }
  return false;
}

export type RecordOrderResult =
  | { readonly ok: true; readonly status: 201; readonly receipt: OrderReceipt }
  | {
      readonly ok: false;
      readonly status: 400 | 401 | 409;
      readonly code: string;
      readonly message: string;
    };

export async function verifyAndRecordAp2Order(
  rawBody: unknown,
  sqlOverride?: SqlRunner,
  nowMs = Date.now(),
): Promise<RecordOrderResult> {
  const bodyScan = scanExternalPayload(rawBody);
  if (!bodyScan.ok) {
    return { ok: false, status: 400, code: bodyScan.code, message: bodyScan.message };
  }
  if (containsPrivateKeyScalar(rawBody)) {
    return {
      ok: false,
      status: 400,
      code: 'SLY_DATA_REJECTED',
      message: 'Private key material must never be sent to Neon Postgres.',
    };
  }

  if (!isRecord(rawBody)) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Request body must be a JSON object.' };
  }
  const extraBodyKey = findUnexpectedKey(rawBody, ALLOWED_BODY_KEYS);
  if (extraBodyKey) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: `Unexpected top-level field '${safeLabel(extraBodyKey)}'.` };
  }

  const orderIdRaw = rawBody['orderId'];
  const quoteRaw = rawBody['quote'];
  const mandateRaw = rawBody['mandateBundle'];

  if (typeof orderIdRaw !== 'string' || !ORDER_ID_RE.test(orderIdRaw)) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Invalid orderId format.' };
  }
  if (!isRecord(quoteRaw)) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Missing or invalid quote object.' };
  }
  const extraQuoteKey = findUnexpectedKey(quoteRaw, ALLOWED_QUOTE_KEYS);
  if (extraQuoteKey) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: `Unexpected quote field '${safeLabel(extraQuoteKey)}'.` };
  }
  if (!isRecord(mandateRaw)) {
    return { ok: false, status: 400, code: 'MISSING_MANDATE', message: 'Missing or invalid mandateBundle object.' };
  }
  const extraMandateKey = findUnexpectedKey(mandateRaw, ALLOWED_MANDATE_KEYS);
  if (extraMandateKey) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: `Unexpected mandateBundle field '${safeLabel(extraMandateKey)}'.` };
  }
  const buyerJwkRaw = mandateRaw['buyerPublicJwk'];
  if (!isRecord(buyerJwkRaw)) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Missing or invalid buyerPublicJwk object.' };
  }
  const extraJwkKey = findUnexpectedKey(buyerJwkRaw, ALLOWED_JWK_KEYS);
  if (extraJwkKey) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: `Unexpected buyerPublicJwk field '${safeLabel(extraJwkKey)}'.` };
  }
  if (
    buyerJwkRaw['kty'] !== 'EC' ||
    buyerJwkRaw['crv'] !== 'P-256' ||
    typeof buyerJwkRaw['x'] !== 'string' ||
    typeof buyerJwkRaw['y'] !== 'string'
  ) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Invalid ECDSA P-256 buyerPublicJwk.' };
  }

  const checkoutJwtScan = scanSdJwtClaims(mandateRaw['checkoutMandateSdJwt']);
  if (!checkoutJwtScan.ok) {
    return { ok: false, status: 400, code: checkoutJwtScan.code, message: checkoutJwtScan.message };
  }
  const paymentJwtScan = scanSdJwtClaims(mandateRaw['paymentMandateSdJwt']);
  if (!paymentJwtScan.ok) {
    return { ok: false, status: 400, code: paymentJwtScan.code, message: paymentJwtScan.message };
  }

  const mandateIdRaw = mandateRaw['mandateId'];
  const paymentMethodLabelRaw = mandateRaw['paymentMethodLabel'];
  if (typeof mandateIdRaw !== 'string' || !MANDATE_ID_RE.test(mandateIdRaw)) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Invalid mandateId format.' };
  }
  if (
    typeof paymentMethodLabelRaw !== 'string' ||
    paymentMethodLabelRaw.trim().length === 0 ||
    paymentMethodLabelRaw.length > 160
  ) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Invalid paymentMethodLabel.' };
  }

  const linesRaw = quoteRaw['lines'];
  if (!Array.isArray(linesRaw) || linesRaw.length === 0) {
    return { ok: false, status: 400, code: 'QUOTE_TAMPERED', message: 'Quote must include at least one line item.' };
  }

  const seenProductIds = new Set<string>();
  const cartItems: CartItem[] = [];
  const canonicalLines: CheckoutQuoteLine[] = [];
  for (const rawLine of linesRaw) {
    if (!isRecord(rawLine)) {
      return { ok: false, status: 400, code: 'QUOTE_TAMPERED', message: 'Malformed quote line item.' };
    }
    const extraLineKey = findUnexpectedKey(rawLine, ALLOWED_LINE_KEYS);
    if (extraLineKey) {
      return { ok: false, status: 400, code: 'INVALID_FORMAT', message: `Unexpected quote line field '${safeLabel(extraLineKey)}'.` };
    }
    const productIdRaw = rawLine['productId'];
    const quantity = rawLine['quantity'];
    if (typeof productIdRaw !== 'string' || seenProductIds.has(productIdRaw)) {
      return { ok: false, status: 400, code: 'QUOTE_TAMPERED', message: 'Duplicate or invalid productId in quote.' };
    }
    const product = getProductById(productIdRaw);
    if (!product) {
      return {
        ok: false,
        status: 400,
        code: 'QUOTE_TAMPERED',
        message: `Unknown catalog product '${safeLabel(productIdRaw)}'.`,
      };
    }
    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      quantity > product.stock
    ) {
      return {
        ok: false,
        status: 400,
        code: 'QUOTE_TAMPERED',
        message: `Invalid quantity for '${safeLabel(productIdRaw)}'.`,
      };
    }
    if (
      rawLine['sku'] !== product.sku ||
      rawLine['name'] !== product.name ||
      rawLine['unitPriceCents'] !== product.priceCents ||
      rawLine['lineSubtotalCents'] !== product.priceCents * quantity
    ) {
      return {
        ok: false,
        status: 400,
        code: 'QUOTE_TAMPERED',
        message: `Quote line mismatch against authoritative catalog for '${safeLabel(productIdRaw)}'.`,
      };
    }
    seenProductIds.add(productIdRaw);
    cartItems.push({ productId: toProductId(productIdRaw), quantity });
    canonicalLines.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      quantity,
      unitPriceCents: product.priceCents,
      lineSubtotalCents: product.priceCents * quantity,
    });
  }

  const shippingOptionId = quoteRaw['shippingOptionId'];
  const shippingLabel = quoteRaw['shippingLabel'];
  const shippingCents = quoteRaw['shippingCents'];
  if (typeof shippingOptionId !== 'string' || typeof shippingLabel !== 'string' || typeof shippingCents !== 'number') {
    return { ok: false, status: 400, code: 'QUOTE_TAMPERED', message: 'Invalid shipping quote fields.' };
  }

  const baselineTotals = computeCartTotals(cartItems, 0, DEFAULT_SHIPPING_OPTION);
  const authoritativeShipping = resolveAuthoritativeShippingQuote(shippingOptionId, baselineTotals.totalWeightGrams);
  if (
    !authoritativeShipping ||
    shippingLabel !== authoritativeShipping.label ||
    shippingCents !== authoritativeShipping.priceCents
  ) {
    return {
      ok: false,
      status: 400,
      code: 'QUOTE_TAMPERED',
      message: 'Shipping option, label, or rate does not match authoritative store or SwiftShip tariff.',
    };
  }

  const negotiatedDiscountCents = quoteRaw['negotiatedDiscountCents'];
  if (
    typeof negotiatedDiscountCents !== 'number' ||
    !Number.isInteger(negotiatedDiscountCents) ||
    negotiatedDiscountCents < 0
  ) {
    return { ok: false, status: 400, code: 'QUOTE_TAMPERED', message: 'Invalid negotiatedDiscountCents.' };
  }

  const expected = computeCartTotals(cartItems, negotiatedDiscountCents, authoritativeShipping);
  if (
    quoteRaw['version'] !== 'ap2-quote-v1' ||
    quoteRaw['currency'] !== 'USD' ||
    quoteRaw['subtotalCents'] !== expected.subtotalCents ||
    quoteRaw['bundleDiscountCents'] !== expected.bundleDiscountCents ||
    quoteRaw['negotiatedDiscountCents'] !== expected.negotiatedDiscountCents ||
    quoteRaw['taxCents'] !== expected.taxCents ||
    quoteRaw['shippingCents'] !== expected.shippingCents ||
    quoteRaw['totalCents'] !== expected.totalCents ||
    quoteRaw['cartFingerprint'] !== expected.cartFingerprint
  ) {
    return {
      ok: false,
      status: 400,
      code: 'QUOTE_TAMPERED',
      message: 'Quote totals or negotiated discount violate authoritative catalog pricing or floor margin.',
    };
  }

  if (
    typeof quoteRaw['issuedAt'] !== 'string' ||
    typeof quoteRaw['expiresAt'] !== 'string' ||
    typeof quoteRaw['quoteHash'] !== 'string' ||
    typeof quoteRaw['lineItemsHash'] !== 'string' ||
    typeof mandateRaw['nonce'] !== 'string' ||
    typeof mandateRaw['issuedAt'] !== 'string' ||
    typeof mandateRaw['expiresAt'] !== 'string' ||
    typeof mandateRaw['checkoutMandateSdJwt'] !== 'string' ||
    typeof mandateRaw['paymentMandateSdJwt'] !== 'string'
  ) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Missing required string fields in quote or mandateBundle.' };
  }

  let quoteHashTyped;
  try {
    quoteHashTyped = toQuoteHash(quoteRaw['quoteHash']);
  } catch {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Invalid quoteHash format.' };
  }

  const canonicalQuote: CheckoutQuote = {
    version: 'ap2-quote-v1',
    currency: 'USD',
    lines: canonicalLines,
    subtotalCents: expected.subtotalCents,
    bundleDiscountCents: expected.bundleDiscountCents,
    negotiatedDiscountCents: expected.negotiatedDiscountCents,
    shippingOptionId: authoritativeShipping.id,
    shippingLabel: authoritativeShipping.label,
    shippingCents: expected.shippingCents,
    taxCents: expected.taxCents,
    totalCents: expected.totalCents,
    cartFingerprint: expected.cartFingerprint,
    issuedAt: quoteRaw['issuedAt'],
    expiresAt: quoteRaw['expiresAt'],
    quoteHash: quoteHashTyped,
    lineItemsHash: quoteRaw['lineItemsHash'],
  };

  const canonicalJwk: PublicEcP256Jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: buyerJwkRaw['x'],
    y: buyerJwkRaw['y'],
  };

  const canonicalMandateBundle: Ap2MandateBundle = {
    mandateId: toMandateId(mandateIdRaw),
    checkoutMandateSdJwt: mandateRaw['checkoutMandateSdJwt'],
    paymentMandateSdJwt: mandateRaw['paymentMandateSdJwt'],
    buyerPublicJwk: canonicalJwk,
    paymentMethodLabel: paymentMethodLabelRaw,
    nonce: mandateRaw['nonce'],
    issuedAt: mandateRaw['issuedAt'],
    expiresAt: mandateRaw['expiresAt'],
  };

  const verification = await verifyApprovalMandates(canonicalQuote, canonicalMandateBundle, new Set(), nowMs);
  if (!verification.ok) {
    const status =
      verification.code === 'SIGNATURE_INVALID'
        ? 401
        : verification.code === 'REPLAYED_NONCE'
          ? 409
          : 400;
    return { ok: false, status, code: verification.code, message: verification.message };
  }

  const totalDiscountCents = canonicalQuote.bundleDiscountCents + canonicalQuote.negotiatedDiscountCents;
  const sql = getSqlRunner(sqlOverride);

  try {
    const inserted = await sql`
      INSERT INTO ap2_orders (
        order_id,
        mandate_id,
        mandate_nonce,
        quote_hash,
        currency,
        payment_method_label,
        shipping_label,
        subtotal_cents,
        total_discount_cents,
        shipping_cents,
        tax_cents,
        total_cents,
        line_items,
        mandate_bundle,
        created_at,
        verified_at
      )
      VALUES (
        ${orderIdRaw},
        ${verification.mandateId},
        ${verification.nonce},
        ${verification.quoteHash},
        ${canonicalQuote.currency},
        ${canonicalMandateBundle.paymentMethodLabel},
        ${canonicalQuote.shippingLabel},
        ${canonicalQuote.subtotalCents},
        ${totalDiscountCents},
        ${canonicalQuote.shippingCents},
        ${canonicalQuote.taxCents},
        ${canonicalQuote.totalCents},
        ${JSON.stringify(canonicalQuote.lines)}::jsonb,
        ${JSON.stringify(canonicalMandateBundle)}::jsonb,
        ${verification.verifiedAt}::timestamptz,
        ${verification.verifiedAt}::timestamptz
      )
      RETURNING
        order_id,
        mandate_id,
        quote_hash,
        payment_method_label,
        shipping_label,
        subtotal_cents,
        total_discount_cents,
        shipping_cents,
        tax_cents,
        total_cents,
        line_items,
        mandate_bundle,
        created_at
    `;
    const row = inserted[0];
    if (!row) {
      throw new Error('Insert returned no row');
    }
    return { ok: true, status: 201, receipt: mapOrderRow(row) };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        status: 409,
        code: 'REPLAYED_NONCE',
        message: 'AP2 mandate nonce, mandate ID, or order ID has already been recorded in Neon Postgres.',
      };
    }
    throw error;
  }
}
