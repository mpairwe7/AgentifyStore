import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as healthGet } from '../api/health';
import { GET as ordersGet, POST as ordersPost } from '../api/orders';
import {
  checkNeonHealth,
  enforceNeonRateLimit,
  listVerifiedOrders,
  verifyAndRecordAp2Order,
  type SqlRunner,
} from '../lib/neon-orders';
import {
  buildCheckoutQuote,
  createUserApprovalMandates,
  generateAp2UserKeyPair,
} from '../src/crypto/ap2';
import { base64UrlEncode, sha256Hex, toUtf8Bytes } from '../src/crypto/jws';
import { canonicalizeJson } from '../src/crypto/jcs';
import { PUBLIC_CATALOG } from '../src/domain/catalog';
import { computeSwiftShipQuote } from '../src/domain/shipping';
import { toOrderId, toProductId, type CartItem } from '../src/domain/types';
import { AgentifyRuntime } from '../src/runtime/orchestrator';
import { fetchNeonHealth, fetchNeonOrders, syncOrderToNeon } from '../src/storage/neonClient';
import swiftshipData from '../public/peers/swiftship-logistics/data.json';

function sampleCart(): CartItem[] {
  const first = PUBLIC_CATALOG[0];
  if (!first) throw new Error('Catalog must not be empty');
  return [{ productId: toProductId(first.id), quantity: 1 }];
}

function makeFakeInsertSql(onInsert?: (params: unknown[]) => void): SqlRunner {
  return async (_strings, ...params) => {
    onInsert?.(params);
    return [
      {
        order_id: params[0],
        mandate_id: params[1],
        quote_hash: params[3],
        payment_method_label: params[5],
        shipping_label: params[6],
        subtotal_cents: params[7],
        total_discount_cents: params[8],
        shipping_cents: params[9],
        tax_cents: params[10],
        total_cents: params[11],
        line_items: JSON.parse(String(params[12])),
        mandate_bundle: JSON.parse(String(params[13])),
        created_at: params[14],
      },
    ];
  };
}

describe('Neon AP2 order & replay ledger', () => {
  const originalDatabaseUrl = process.env['DATABASE_URL'];

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env['DATABASE_URL'];
    } else {
      process.env['DATABASE_URL'] = originalDatabaseUrl;
    }
    vi.restoreAllMocks();
  });

  it('verifies and persists a valid catalog-priced AP2-signed order', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const mandateBundle = await createUserApprovalMandates(quote, 'Demo Card · Visa 4242');
    const captured: unknown[][] = [];
    const sql = makeFakeInsertSql((params) => captured.push(params));

    const result = await verifyAndRecordAp2Order(
      { orderId: 'ord_validtest001', quote, mandateBundle },
      sql,
      Date.parse(quote.issuedAt) + 1000,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe(201);
    expect(result.receipt.orderId).toBe('ord_validtest001');
    expect(result.receipt.quoteHash).toBe(quote.quoteHash);
    expect(captured).toHaveLength(1);
    expect(captured[0]?.[2]).toBe(mandateBundle.nonce);
  });

  it('rejects a validly signed forged quote total', async () => {
    const realQuote = await buildCheckoutQuote(sampleCart(), 0);
    const forgedQuote = { ...realQuote, totalCents: 1 };
    const mandateBundle = await createUserApprovalMandates(forgedQuote, 'Forged Card');

    const result = await verifyAndRecordAp2Order(
      { orderId: 'ord_forged0001', quote: forgedQuote, mandateBundle },
      makeFakeInsertSql(),
      Date.parse(realQuote.issuedAt) + 1000,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
    expect(result.code).toBe('QUOTE_TAMPERED');
  });

  it('rejects floor-price bypass via excessive negotiatedDiscountCents', async () => {
    const baseQuote = await buildCheckoutQuote(sampleCart(), 0);
    const excessiveDiscount = Math.max(100, baseQuote.subtotalCents - 100);
    const forgedQuote = {
      ...baseQuote,
      negotiatedDiscountCents: excessiveDiscount,
      totalCents: 100,
    };
    const mandateBundle = await createUserApprovalMandates(forgedQuote, 'Floor Bypass Card');

    const result = await verifyAndRecordAp2Order(
      { orderId: 'ord_floor00001', quote: forgedQuote, mandateBundle },
      makeFakeInsertSql(),
      Date.parse(baseQuote.issuedAt) + 1000,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
    expect(result.code).toBe('QUOTE_TAMPERED');
  });

  it('rejects any forbidden sly_data key anywhere in the payload', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const mandateBundle = await createUserApprovalMandates(quote, 'Demo Card');

    for (const secretKey of ['paymentToken', 'otariApiKey', 'shippingAddress', 'customerEmail']) {
      const result = await verifyAndRecordAp2Order(
        {
          orderId: 'ord_slyleak001',
          quote,
          mandateBundle,
          metadata: { [secretKey]: 'should-be-blocked' },
        },
        makeFakeInsertSql(),
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.status).toBe(400);
      expect(result.code).toBe('SLY_DATA_REJECTED');
    }
  });

  it('maps Postgres unique violation (23505) on direct or wrapped error to 409 REPLAYED_NONCE', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const mandateBundle = await createUserApprovalMandates(quote, 'Demo Card');

    const directDup: SqlRunner = async () => {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    };
    const wrappedDup: SqlRunner = async () => {
      throw new Error('query failed', { cause: Object.assign(new Error('unique'), { code: '23505' }) });
    };

    for (const runner of [directDup, wrappedDup]) {
      const result = await verifyAndRecordAp2Order(
        { orderId: 'ord_replay0001', quote, mandateBundle },
        runner,
        Date.parse(quote.issuedAt) + 1000,
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.status).toBe(409);
      expect(result.code).toBe('REPLAYED_NONCE');
    }
  });

  it('rejects missing and tampered AP2 mandates', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const missing = await verifyAndRecordAp2Order({ orderId: 'ord_nomandate1', quote }, makeFakeInsertSql());
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.status).toBe(400);
      expect(missing.code).toBe('MISSING_MANDATE');
    }

    const mandateBundle = await createUserApprovalMandates(quote, 'Demo Card');
    const parts = mandateBundle.checkoutMandateSdJwt.split('.');
    const tamperedSig = parts[2]?.endsWith('A') ? `${parts[2].slice(0, -1)}B` : `${parts[2] ?? ''}A`;
    const tamperedBundle = {
      ...mandateBundle,
      checkoutMandateSdJwt: `${parts[0]}.${parts[1]}.${tamperedSig}`,
    };
    const badSig = await verifyAndRecordAp2Order(
      { orderId: 'ord_badsig0001', quote, mandateBundle: tamperedBundle },
      makeFakeInsertSql(),
      Date.parse(quote.issuedAt) + 1000,
    );
    expect(badSig.ok).toBe(false);
    if (!badSig.ok) {
      expect(badSig.status).toBe(401);
      expect(badSig.code).toBe('SIGNATURE_INVALID');
    }
  });

  it('handles unconfigured mode and HTTP guards in api/health and api/orders', async () => {
    delete process.env['DATABASE_URL'];

    const hRes = await healthGet();
    expect(hRes.status).toBe(200);
    expect(hRes.headers.get('cache-control')).toBe('no-store');
    expect(await hRes.json()).toEqual({
      ok: true,
      database: 'neon',
      configured: false,
      connected: false,
    });

    const gRes = await ordersGet(new Request('https://example.test/api/orders'));
    expect(gRes.status).toBe(200);
    expect(await gRes.json()).toEqual({ ok: true, configured: false, orders: [] });

    const pUnconf = await ordersPost(
      new Request('https://example.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    );
    expect(pUnconf.status).toBe(503);

    process.env['DATABASE_URL'] = 'postgresql://user:pass@localhost/fake';

    const p415 = await ordersPost(
      new Request('https://example.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: '{}',
      }),
    );
    expect(p415.status).toBe(415);

    const p413 = await ordersPost(
      new Request('https://example.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pad: 'x'.repeat(33000) }),
      }),
    );
    expect(p413.status).toBe(413);
  });

  it('reports health metadata and clamps listVerifiedOrders limit', async () => {
    const health = await checkNeonHealth(async () => [
      {
        database_name: 'neondb',
        pg_version: 'PostgreSQL 18.1 on x86_64-pc-linux-gnu',
        order_count: 3,
        rate_limit_table: 'api_rate_limits',
      },
    ]);
    expect(health.databaseName).toBe('neondb');
    expect(health.postgresVersion).toBe('PostgreSQL 18.1');
    expect(health.orderCount).toBe(3);

    const seenLimits: unknown[] = [];
    const rows = await listVerifiedOrders(999, async (_strings, ...params) => {
      seenLimits.push(...params);
      return [];
    });
    expect(rows).toEqual([]);
    expect(seenLimits).toEqual([50]);
  });

  it('falls back gracefully in neonClient on 404 or non-JSON responses', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const mandateBundle = await createUserApprovalMandates(quote, 'Demo Card');
    const htmlFetch = vi.fn(async () => new Response('<html>SPA</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    const notFoundFetch = vi.fn(async () => new Response('missing', { status: 404 }));

    expect((await fetchNeonHealth(htmlFetch as unknown as typeof fetch)).state).toBe('offline');
    expect((await fetchNeonOrders(10, notFoundFetch as unknown as typeof fetch)).state).toBe('offline');
    const syncRes = await syncOrderToNeon(
      quote,
      {
        orderId: toOrderId('ord_offline001'),
        quoteHash: quote.quoteHash,
        mandateId: mandateBundle.mandateId,
        paymentMethodLabel: mandateBundle.paymentMethodLabel,
        lines: quote.lines,
        subtotalCents: quote.subtotalCents,
        totalDiscountCents: quote.bundleDiscountCents + quote.negotiatedDiscountCents,
        shippingLabel: quote.shippingLabel,
        shippingCents: quote.shippingCents,
        taxCents: quote.taxCents,
        totalCents: quote.totalCents,
        createdAt: quote.issuedAt,
        mandateBundle,
      },
      notFoundFetch as unknown as typeof fetch,
    );
    expect(syncRes.ok).toBe(false);
    expect(syncRes.state).toBe('offline');
  });

  it('rejects shipping tariff bypass, non-default unknown carriers, and tampered default labels', async () => {
    const cart = sampleCart();
    const fakeQuote = await buildCheckoutQuote(cart, 0, {
      id: 'eco_ground',
      label: 'Eco Ground (Carbon Neutral)',
      provider: 'SwiftShip Carbon Logistics',
      etaDays: 4,
      priceCents: 0,
      carbonGrams: 180,
      source: 'peer_swiftship',
    });
    const fakeMandate = await createUserApprovalMandates(fakeQuote, 'Demo Card');
    const ecoBypass = await verifyAndRecordAp2Order(
      { orderId: 'ord_shipbypass1', quote: fakeQuote, mandateBundle: fakeMandate },
      makeFakeInsertSql(),
      Date.parse(fakeQuote.issuedAt) + 1000,
    );
    expect(ecoBypass.ok).toBe(false);
    if (!ecoBypass.ok) {
      expect(ecoBypass.status).toBe(400);
      expect(ecoBypass.code).toBe('QUOTE_TAMPERED');
    }

    const tamperedLabelQuote = await buildCheckoutQuote(cart, 0, {
      id: 'standard_store',
      label: 'Free Tampered Label',
      provider: 'AgentifyStore Direct',
      etaDays: 5,
      priceCents: 900,
      carbonGrams: 340,
      source: 'default_store',
    });
    const labelMandate = await createUserApprovalMandates(tamperedLabelQuote, 'Demo Card');
    const badLabel = await verifyAndRecordAp2Order(
      { orderId: 'ord_badlabel001', quote: tamperedLabelQuote, mandateBundle: labelMandate },
      makeFakeInsertSql(),
      Date.parse(tamperedLabelQuote.issuedAt) + 1000,
    );
    expect(badLabel.ok).toBe(false);
    if (!badLabel.ok) expect(badLabel.code).toBe('QUOTE_TAMPERED');
  });

  it('rejects normalized sly_data variants, JWT-embedded secrets, deep nesting, and prototype keys', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const mandateBundle = await createUserApprovalMandates(quote, 'Demo Card');

    for (const key of ['payment_token', 'otari_api_key', 'api_key', 'authorization', 'cvv', 'creditCard']) {
      const res = await verifyAndRecordAp2Order(
        { orderId: 'ord_variant0001', quote, mandateBundle, extra: { [key]: 'bad' } },
        makeFakeInsertSql(),
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('SLY_DATA_REJECTED');
    }

    const keys = await generateAp2UserKeyPair();
    const hdr = base64UrlEncode(toUtf8Bytes(canonicalizeJson({ alg: 'ES256', typ: 'ap2+checkout+sd-jwt' })));
    const pld = base64UrlEncode(
      toUtf8Bytes(
        canonicalizeJson({
          jti: mandateBundle.mandateId,
          quoteHash: quote.quoteHash,
          lineItemsHash: await sha256Hex(canonicalizeJson(quote.lines)),
          totalCents: quote.totalCents,
          currency: quote.currency,
          nonce: mandateBundle.nonce,
          iat: quote.issuedAt,
          exp: quote.expiresAt,
          cnf: { jwk: keys.publicJwk },
          human_presence: true,
          payment_token: 'tok_hidden_in_jwt',
        }),
      ),
    );
    const jwtLeak = await verifyAndRecordAp2Order(
      {
        orderId: 'ord_jwtleak0001',
        quote,
        mandateBundle: {
          ...mandateBundle,
          buyerPublicJwk: keys.publicJwk,
          checkoutMandateSdJwt: `${hdr}.${pld}.c2ln`,
        },
      },
      makeFakeInsertSql(),
    );
    expect(jwtLeak.ok).toBe(false);
    if (!jwtLeak.ok) expect(jwtLeak.code).toBe('SLY_DATA_REJECTED');

    const protoBody = JSON.parse(
      JSON.stringify({ orderId: 'ord_proto00001', quote, mandateBundle }).replace(
        '{',
        '{"__proto__":{"polluted":true},',
      ),
    );
    const protoRes = await verifyAndRecordAp2Order(protoBody, makeFakeInsertSql());
    expect(protoRes.ok).toBe(false);
    if (!protoRes.ok) expect(protoRes.code).toBe('INVALID_FORMAT');

    let deep: unknown = 'leaf';
    for (let i = 0; i < 25; i += 1) deep = { n: deep };
    const deepRes = await verifyAndRecordAp2Order(
      { orderId: 'ord_deep000001', quote, mandateBundle, extra: deep },
      makeFakeInsertSql(),
    );
    expect(deepRes.ok).toBe(false);
    if (!deepRes.ok) expect(deepRes.code).toBe('INVALID_FORMAT');
  });

  it('rejects uncapped TTL mandates and top-level mandateBundle timestamp drift', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const longTtl = await createUserApprovalMandates(quote, 'Demo Card', undefined, Date.parse(quote.issuedAt), 60 * 60 * 1000);
    const longRes = await verifyAndRecordAp2Order(
      { orderId: 'ord_longttl0001', quote, mandateBundle: longTtl },
      makeFakeInsertSql(),
      Date.parse(quote.issuedAt) + 1000,
    );
    expect(longRes.ok).toBe(false);
    if (!longRes.ok) expect(longRes.code).toBe('INVALID_FORMAT');

    const valid = await createUserApprovalMandates(quote, 'Demo Card', undefined, Date.parse(quote.issuedAt));
    const drifted = { ...valid, expiresAt: new Date(Date.parse(valid.expiresAt) + 60_000).toISOString() };
    const driftRes = await verifyAndRecordAp2Order(
      { orderId: 'ord_drift00001', quote, mandateBundle: drifted },
      makeFakeInsertSql(),
      Date.parse(quote.issuedAt) + 1000,
    );
    expect(driftRes.ok).toBe(false);
    if (!driftRes.ok) expect(driftRes.code).toBe('INVALID_FORMAT');
  });

  it('enforces exact media type, negative Content-Length, and streaming 32 KiB cap in api/orders POST', async () => {
    process.env['DATABASE_URL'] = 'postgresql://user:pass@localhost/fake';

    const patchRes = await ordersPost(
      new Request('https://example.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json-patch+json' },
        body: '{}',
      }),
    );
    expect(patchRes.status).toBe(415);

    const negLenRes = await ordersPost(
      new Request('https://example.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': '-5' },
        body: '{}',
      }),
    );
    expect(negLenRes.status).toBe(400);

    const chunk = new Uint8Array(12000).fill(0x61);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const streamRes = await ordersPost(
      new Request('https://example.test/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: stream,
        duplex: 'half',
      } as RequestInit),
    );
    expect(streamRes.status).toBe(413);
  });

  it('classifies malformed JSON as error and filters invalid OrderReceipt rows in neonClient', async () => {
    const badJsonFetch = vi.fn(
      async () => new Response('{not json', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    expect((await fetchNeonHealth(badJsonFetch as unknown as typeof fetch)).state).toBe('error');
    expect((await fetchNeonOrders(10, badJsonFetch as unknown as typeof fetch)).state).toBe('error');

    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const bundle = await createUserApprovalMandates(quote, 'Demo Card');
    const mixedOrdersFetch = vi.fn(async () =>
      Response.json({
        ok: true,
        configured: true,
        orders: [
          { orderId: 'bad' },
          {
            orderId: 'ord_validrow001',
            quoteHash: quote.quoteHash,
            mandateId: bundle.mandateId,
            paymentMethodLabel: bundle.paymentMethodLabel,
            lines: quote.lines,
            subtotalCents: quote.subtotalCents,
            totalDiscountCents: 0,
            shippingLabel: quote.shippingLabel,
            shippingCents: quote.shippingCents,
            taxCents: quote.taxCents,
            totalCents: quote.totalCents,
            createdAt: quote.issuedAt,
            mandateBundle: bundle,
          },
        ],
      }),
    );
    const parsed = await fetchNeonOrders(10, mixedOrdersFetch as unknown as typeof fetch);
    expect(parsed.state).toBe('connected');
    expect(parsed.orders).toHaveLength(1);
    expect(parsed.orders[0]?.orderId).toBe('ord_validrow001');
  });

  it('accepts lightweight SKU (< 400g) with SwiftShip quote and enforces exact tariff parity', async () => {
    const fido = PUBLIC_CATALOG.find((p) => p.id === 'prod_fido_key_p2');
    expect(fido?.weightGrams).toBe(18);
    const rate = swiftshipData.rates.find((r) => r.id === 'eco_ground')!;
    const shipping = computeSwiftShipQuote(swiftshipData.provider, rate, 18);
    const quote = await buildCheckoutQuote([{ productId: toProductId('prod_fido_key_p2'), quantity: 1 }], 0, shipping);
    const bundle = await createUserApprovalMandates(quote, 'Demo Card');

    const res = await verifyAndRecordAp2Order(
      { orderId: 'ord_lightweight1', quote, mandateBundle: bundle },
      makeFakeInsertSql(),
      Date.parse(quote.issuedAt) + 1000,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.status).toBe(201);

    const rt = new AgentifyRuntime();
    rt.addToCart('prod_fido_key_p2', 1);
    expect(rt.getCartTotals().totalWeightGrams).toBe(18);
  });

  it('rejects mass-assignment extra keys and raw secret token strings in POST payload', async () => {
    const quote = await buildCheckoutQuote(sampleCart(), 0);
    const bundle = await createUserApprovalMandates(quote, 'Demo Card');

    const extraTop = await verifyAndRecordAp2Order(
      { orderId: 'ord_extra00001', quote, mandateBundle: bundle, admin: true },
      makeFakeInsertSql(),
    );
    expect(extraTop.ok).toBe(false);
    if (!extraTop.ok) expect(extraTop.code).toBe('INVALID_FORMAT');

    const extraLine = await verifyAndRecordAp2Order(
      {
        orderId: 'ord_extra00002',
        quote: { ...quote, lines: [{ ...quote.lines[0], note: 'injected' }] },
        mandateBundle: bundle,
      },
      makeFakeInsertSql(),
    );
    expect(extraLine.ok).toBe(false);
    if (!extraLine.ok) expect(extraLine.code).toBe('INVALID_FORMAT');

    const extraJwk = await verifyAndRecordAp2Order(
      {
        orderId: 'ord_extra00003',
        quote,
        mandateBundle: { ...bundle, buyerPublicJwk: { ...bundle.buyerPublicJwk, ext: true } },
      },
      makeFakeInsertSql(),
    );
    expect(extraJwk.ok).toBe(false);
    if (!extraJwk.ok) expect(extraJwk.code).toBe('INVALID_FORMAT');

    for (const secretVal of [
      'otk_live_secret_value_12345',
      'sk_live_0123456789abcdef',
      'postgresql://admin:supersecret@db.example/neondb',
    ]) {
      const res = await verifyAndRecordAp2Order(
        {
          orderId: 'ord_tokleak001',
          quote,
          mandateBundle: { ...bundle, paymentMethodLabel: secretVal },
        },
        makeFakeInsertSql(),
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('SLY_DATA_REJECTED');
    }
  });

  it('enforces atomic Neon rate limit helper and handles empty ?limit= cleanly', async () => {
    const allowed = await enforceNeonRateLimit('orders_post_test_bucket', 2, 60, async () => [
      { request_count: 1, retry_after: 59 },
    ]);
    expect(allowed).toEqual({ allowed: true, remaining: 1, retryAfterSeconds: 59 });

    const blocked = await enforceNeonRateLimit('orders_post_test_bucket', 2, 60, async () => [
      { request_count: 3, retry_after: 42 },
    ]);
    expect(blocked).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 42 });

    const listVerifiedOrdersMock = vi.fn(async () => []);
    process.env['DATABASE_URL'] = 'postgres://user:pass@localhost/neondb';
    try {
      vi.resetModules();
      vi.doMock('../lib/neon-orders.js', async () => {
        const actual = await vi.importActual<typeof import('../lib/neon-orders.js')>('../lib/neon-orders.js');
        return {
          ...actual,
          isNeonConfigured: () => true,
          listVerifiedOrders: listVerifiedOrdersMock,
        };
      });
      const { GET: mockedOrdersGet } = await import('../api/orders.js');
      const emptyLimit = await mockedOrdersGet(new Request('https://example.test/api/orders?limit='));
      expect(emptyLimit.status).toBe(200);
      expect(listVerifiedOrdersMock).toHaveBeenCalledWith(20);
    } finally {
      vi.doUnmock('../lib/neon-orders.js');
      vi.resetModules();
      delete process.env['DATABASE_URL'];
    }
  });
});
