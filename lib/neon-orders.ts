import { neon } from '@neondatabase/serverless';
import swiftshipTariffs from '../public/peers/swiftship-logistics/data.json' with { type: 'json' };
import { verifyApprovalMandates } from '../src/crypto/ap2.js';
import { base64UrlDecode, containsPrivateKeyScalar } from '../src/crypto/jws.js';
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
  type ShippingQuote,
} from '../src/domain/types.js';
import { SlyDataVault } from '../src/runtime/sly-data.js';

export type SqlRunner = (
  strings: TemplateStringsArray,
  ...params: unknown[]
) => Promise<Record<string, unknown>[]>;

const ORDER_ID_RE = /^ord_[A-Za-z0-9_-]{8,64}$/;
const MANDATE_ID_RE = /^mnd_[A-Za-z0-9_-]{8,64}$/;
const MAX_JSON_DEPTH = 16;
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SLY_DATA_GUARD = new SlyDataVault();
const TEXT_DECODER = new TextDecoder();

function safeLabel(input: string): string {
  return input.length > 64 ? `${input.slice(0, 64)}…` : input;
}

export function isNeonConfigured(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const url = env['DATABASE_URL'];
  return typeof url === 'string' && url.trim().length > 0;
}

function getSqlRunner(override?: SqlRunner): SqlRunner {
  if (override) return override;
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString || connectionString.trim().length === 0) {
    throw new Error('DATABASE_URL is not configured');
  }
  return neon(connectionString) as unknown as SqlRunner;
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
      (SELECT count(*)::int FROM ap2_orders) AS order_count
  `;
  const latencyMs = Math.round((performance.now() - start) * 100) / 100;
  const row = rows[0];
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

function scanExternalPayload(value: unknown, depth = 0, seen = new WeakSet<object>()): BoundaryScanResult {
  if (depth > MAX_JSON_DEPTH) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'Payload nesting depth exceeds security limit.' };
  }
  if (typeof value === 'string') {
    if (value.includes('PRIVATE KEY-----')) {
      return { ok: false, code: 'SLY_DATA_REJECTED', message: 'Private key material must never be sent to Neon Postgres.' };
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
    const check = scanExternalPayload(nested, depth + 1, seen);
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

function resolveAuthoritativeShippingQuote(
  shippingOptionId: string,
  totalWeightGrams: number,
): ShippingQuote | null {
  if (shippingOptionId === DEFAULT_SHIPPING_OPTION.id) {
    return DEFAULT_SHIPPING_OPTION;
  }
  const rate = swiftshipTariffs.rates.find((entry) => entry.id === shippingOptionId);
  if (!rate) return null;
  const weightKg = Math.max(0, totalWeightGrams) / 1000;
  return {
    id: rate.id,
    label: rate.label,
    provider: swiftshipTariffs.provider,
    etaDays: rate.etaDays,
    priceCents: Math.round(rate.baseCents + rate.perKgCents * weightKg),
    carbonGrams: rate.carbonGrams,
    source: 'peer_swiftship',
  };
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

  const orderIdRaw = rawBody['orderId'];
  const quoteRaw = rawBody['quote'];
  const mandateRaw = rawBody['mandateBundle'];

  if (typeof orderIdRaw !== 'string' || !ORDER_ID_RE.test(orderIdRaw)) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Invalid orderId format.' };
  }
  if (!isRecord(quoteRaw)) {
    return { ok: false, status: 400, code: 'INVALID_FORMAT', message: 'Missing or invalid quote object.' };
  }
  if (!isRecord(mandateRaw)) {
    return { ok: false, status: 400, code: 'MISSING_MANDATE', message: 'Missing or invalid mandateBundle object.' };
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
  for (const rawLine of linesRaw) {
    if (!isRecord(rawLine)) {
      return { ok: false, status: 400, code: 'QUOTE_TAMPERED', message: 'Malformed quote line item.' };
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

  const quote = quoteRaw as unknown as CheckoutQuote;
  const mandateBundle = mandateRaw as unknown as Ap2MandateBundle;

  const verification = await verifyApprovalMandates(quote, mandateBundle, new Set(), nowMs);
  if (!verification.ok) {
    const status =
      verification.code === 'SIGNATURE_INVALID'
        ? 401
        : verification.code === 'REPLAYED_NONCE'
          ? 409
          : 400;
    return { ok: false, status, code: verification.code, message: verification.message };
  }

  const totalDiscountCents = quote.bundleDiscountCents + quote.negotiatedDiscountCents;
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
        ${quote.currency},
        ${mandateBundle.paymentMethodLabel},
        ${quote.shippingLabel},
        ${quote.subtotalCents},
        ${totalDiscountCents},
        ${quote.shippingCents},
        ${quote.taxCents},
        ${quote.totalCents},
        ${JSON.stringify(quote.lines)}::jsonb,
        ${JSON.stringify(mandateBundle)}::jsonb,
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
