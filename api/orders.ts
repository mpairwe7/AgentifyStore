import { readBoundedJsonBody } from '../lib/http-body.js';
import {
  enforceNeonRateLimit,
  hashClientBucket,
  isNeonConfigured,
  listVerifiedOrders,
  verifyAndRecordAp2Order,
} from '../lib/neon-orders.js';

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex',
};

const ORDER_RATE_LIMIT_MAX = 30;
const ORDER_RATE_LIMIT_WINDOW_SECONDS = 60;

export async function GET(request: Request): Promise<Response> {
  if (!isNeonConfigured()) {
    return Response.json(
      { ok: true, configured: false, orders: [] },
      { status: 200, headers: BASE_HEADERS },
    );
  }

  try {
    const url = new URL(request.url);
    const rawLimit = url.searchParams.get('limit');
    const parsedLimit = rawLimit !== null && rawLimit.trim() !== '' ? Number(rawLimit) : 20;
    const orders = await listVerifiedOrders(parsedLimit);
    return Response.json(
      { ok: true, configured: true, orders },
      { status: 200, headers: BASE_HEADERS },
    );
  } catch (error) {
    console.error('api/orders GET error:', error instanceof Error ? error.name : 'UnknownError');
    return Response.json(
      { ok: false, configured: true, error: 'Failed to load verified orders from Neon Postgres.' },
      { status: 503, headers: BASE_HEADERS },
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!isNeonConfigured()) {
    return Response.json(
      {
        ok: false,
        configured: false,
        code: 'DB_UNCONFIGURED',
        message: 'Neon Postgres DATABASE_URL is not configured for this environment.',
      },
      { status: 503, headers: BASE_HEADERS },
    );
  }

  const parsed = await readBoundedJsonBody(request);
  if (!parsed.ok) {
    return Response.json(
      { ok: false, code: parsed.code, message: parsed.message },
      { status: parsed.status, headers: BASE_HEADERS },
    );
  }

  try {
    const bucketKey = await hashClientBucket('orders_post', request);
    const rate = await enforceNeonRateLimit(
      bucketKey,
      ORDER_RATE_LIMIT_MAX,
      ORDER_RATE_LIMIT_WINDOW_SECONDS,
    );
    if (!rate.allowed) {
      return Response.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Too many order submissions. Please retry shortly.',
        },
        {
          status: 429,
          headers: {
            ...BASE_HEADERS,
            'Retry-After': String(rate.retryAfterSeconds),
            'X-RateLimit-Remaining': '0',
          },
        },
      );
    }

    const result = await verifyAndRecordAp2Order(parsed.body);
    if (!result.ok) {
      return Response.json(
        { ok: false, code: result.code, message: result.message },
        {
          status: result.status,
          headers: {
            ...BASE_HEADERS,
            'X-RateLimit-Remaining': String(rate.remaining),
          },
        },
      );
    }
    return Response.json(
      { ok: true, persisted: true, receipt: result.receipt },
      {
        status: 201,
        headers: {
          ...BASE_HEADERS,
          'X-RateLimit-Remaining': String(rate.remaining),
        },
      },
    );
  } catch (error) {
    console.error('api/orders POST error:', error instanceof Error ? error.name : 'UnknownError');
    return Response.json(
      { ok: false, code: 'DB_ERROR', message: 'Failed to persist verified order to Neon Postgres.' },
      { status: 503, headers: BASE_HEADERS },
    );
  }
}
