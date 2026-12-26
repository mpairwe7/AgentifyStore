import { isNeonConfigured, listVerifiedOrders, verifyAndRecordAp2Order } from '../lib/neon-orders.js';

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const MAX_BODY_BYTES = 32768;
const DECODER = new TextDecoder('utf-8', { fatal: true });

async function readBoundedBody(request: Request): Promise<
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly status: 400 | 413; readonly code: string; readonly message: string }
> {
  const body = request.body;
  if (!body) {
    return { ok: true, text: '' };
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body exceeds 32 KiB limit.',
        };
      }
      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      message: 'Failed to read request body stream.',
    };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, text: DECODER.decode(combined) };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_UTF8',
      message: 'Request body must be valid UTF-8.',
    };
  }
}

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
    const parsedLimit = rawLimit !== null ? Number(rawLimit) : 20;
    const orders = await listVerifiedOrders(parsedLimit);
    return Response.json(
      { ok: true, configured: true, orders },
      { status: 200, headers: BASE_HEADERS },
    );
  } catch {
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

  const contentType = request.headers.get('content-type') ?? '';
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mediaType !== 'application/json') {
    return Response.json(
      { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Expected Content-Type: application/json.' },
      { status: 415, headers: BASE_HEADERS },
    );
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (!Number.isInteger(declaredLength) || declaredLength < 0) {
      return Response.json(
        { ok: false, code: 'INVALID_CONTENT_LENGTH', message: 'Invalid Content-Length header.' },
        { status: 400, headers: BASE_HEADERS },
      );
    }
    if (declaredLength > MAX_BODY_BYTES) {
      return Response.json(
        { ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds 32 KiB limit.' },
        { status: 413, headers: BASE_HEADERS },
      );
    }
  }

  const readResult = await readBoundedBody(request);
  if (!readResult.ok) {
    return Response.json(
      { ok: false, code: readResult.code, message: readResult.message },
      { status: readResult.status, headers: BASE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(readResult.text);
  } catch {
    return Response.json(
      { ok: false, code: 'INVALID_JSON', message: 'Request body is not valid JSON.' },
      { status: 400, headers: BASE_HEADERS },
    );
  }

  try {
    const result = await verifyAndRecordAp2Order(body);
    if (!result.ok) {
      return Response.json(
        { ok: false, code: result.code, message: result.message },
        { status: result.status, headers: BASE_HEADERS },
      );
    }
    return Response.json(
      { ok: true, persisted: true, receipt: result.receipt },
      { status: 201, headers: BASE_HEADERS },
    );
  } catch {
    return Response.json(
      { ok: false, code: 'DB_ERROR', message: 'Failed to persist verified order to Neon Postgres.' },
      { status: 503, headers: BASE_HEADERS },
    );
  }
}
