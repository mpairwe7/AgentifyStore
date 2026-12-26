import type { CheckoutQuote, OrderReceipt } from '../domain/types';

export type NeonLedgerState = 'idle' | 'loading' | 'connected' | 'unconfigured' | 'offline' | 'error';

export interface NeonLedgerStatus {
  readonly state: NeonLedgerState;
  readonly databaseName?: string | undefined;
  readonly postgresVersion?: string | undefined;
  readonly orderCount?: number | undefined;
  readonly latencyMs?: number | undefined;
  readonly message?: string | undefined;
}

export interface NeonOrdersResponse {
  readonly state: 'connected' | 'unconfigured' | 'offline' | 'error';
  readonly orders: readonly OrderReceipt[];
  readonly message?: string | undefined;
}

export interface NeonSyncResult {
  readonly ok: boolean;
  readonly state: 'synced' | 'conflict' | 'unconfigured' | 'offline' | 'error';
  readonly receipt?: OrderReceipt | undefined;
  readonly message?: string | undefined;
}

const REQUEST_TIMEOUT_MS = 8000;

function isJsonResponse(response: Response): boolean {
  const mediaType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return mediaType === 'application/json';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createTimeoutSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  }
  return undefined;
}

function parseOrderReceipt(raw: unknown): OrderReceipt | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw['orderId'] !== 'string' ||
    !/^ord_[A-Za-z0-9_-]+$/.test(raw['orderId']) ||
    typeof raw['quoteHash'] !== 'string' ||
    !/^[a-f0-9]{64}$/.test(raw['quoteHash']) ||
    typeof raw['mandateId'] !== 'string' ||
    !/^mnd_[A-Za-z0-9_-]+$/.test(raw['mandateId']) ||
    typeof raw['paymentMethodLabel'] !== 'string' ||
    typeof raw['shippingLabel'] !== 'string' ||
    typeof raw['subtotalCents'] !== 'number' ||
    typeof raw['totalDiscountCents'] !== 'number' ||
    typeof raw['shippingCents'] !== 'number' ||
    typeof raw['taxCents'] !== 'number' ||
    typeof raw['totalCents'] !== 'number' ||
    typeof raw['createdAt'] !== 'string' ||
    !Array.isArray(raw['lines']) ||
    !isRecord(raw['mandateBundle'])
  ) {
    return null;
  }
  return raw as unknown as OrderReceipt;
}

export async function fetchNeonHealth(fetchImpl: typeof fetch = globalThis.fetch): Promise<NeonLedgerStatus> {
  if (typeof fetchImpl !== 'function') {
    return { state: 'offline', message: 'Network unavailable; using local IndexedDB ledger.' };
  }
  const signal = createTimeoutSignal();
  try {
    const response = await fetchImpl('/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (response.status === 404 || !isJsonResponse(response)) {
      return { state: 'offline', message: 'API route unavailable; using local IndexedDB ledger.' };
    }
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return { state: 'error', message: 'Invalid JSON returned from /api/health.' };
    }
    if (!isRecord(data)) {
      return { state: 'error', message: 'Unexpected health response from server.' };
    }
    if (data['configured'] === false) {
      return { state: 'unconfigured', message: 'DATABASE_URL unset; orders stay in local IndexedDB.' };
    }
    if (!response.ok || data['connected'] !== true) {
      return {
        state: 'error',
        message: typeof data['error'] === 'string' ? data['error'] : 'Neon health check failed.',
      };
    }
    return {
      state: 'connected',
      ...(typeof data['databaseName'] === 'string' ? { databaseName: data['databaseName'] } : {}),
      ...(typeof data['postgresVersion'] === 'string' ? { postgresVersion: data['postgresVersion'] } : {}),
      ...(typeof data['orderCount'] === 'number' ? { orderCount: data['orderCount'] } : {}),
      ...(typeof data['latencyMs'] === 'number' ? { latencyMs: data['latencyMs'] } : {}),
    };
  } catch {
    return { state: 'offline', message: 'Unable to reach /api/health; using local IndexedDB ledger.' };
  }
}

export async function fetchNeonOrders(
  limit = 20,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<NeonOrdersResponse> {
  if (typeof fetchImpl !== 'function') {
    return { state: 'offline', orders: [], message: 'Network unavailable; using local IndexedDB ledger.' };
  }
  const safeLimit = Number.isFinite(limit) ? Math.min(50, Math.max(1, Math.trunc(limit))) : 20;
  const signal = createTimeoutSignal();
  try {
    const response = await fetchImpl(`/api/orders?limit=${safeLimit}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (response.status === 404 || !isJsonResponse(response)) {
      return { state: 'offline', orders: [] };
    }
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return { state: 'error', orders: [], message: 'Invalid JSON returned from /api/orders.' };
    }
    if (!isRecord(data)) {
      return { state: 'error', orders: [], message: 'Unexpected orders response from server.' };
    }
    if (data['configured'] === false) {
      return { state: 'unconfigured', orders: [] };
    }
    if (!response.ok || !Array.isArray(data['orders'])) {
      return {
        state: 'error',
        orders: [],
        message: typeof data['error'] === 'string' ? data['error'] : 'Failed to load Neon orders.',
      };
    }
    const parsedOrders: OrderReceipt[] = [];
    for (const item of data['orders']) {
      const parsed = parseOrderReceipt(item);
      if (parsed) parsedOrders.push(parsed);
    }
    return { state: 'connected', orders: parsedOrders };
  } catch {
    return { state: 'offline', orders: [] };
  }
}

export async function syncOrderToNeon(
  quote: CheckoutQuote,
  receipt: OrderReceipt,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<NeonSyncResult> {
  if (typeof fetchImpl !== 'function') {
    return { ok: false, state: 'offline', message: 'Saved locally in IndexedDB (offline).' };
  }
  const signal = createTimeoutSignal();
  try {
    const response = await fetchImpl('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        orderId: receipt.orderId,
        quote,
        mandateBundle: receipt.mandateBundle,
      }),
      ...(signal ? { signal } : {}),
    });
    if (response.status === 404 || !isJsonResponse(response)) {
      return { ok: false, state: 'offline', message: 'Saved locally in IndexedDB (API unavailable).' };
    }
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return { ok: false, state: 'error', message: 'Invalid JSON returned from /api/orders.' };
    }
    if (response.status === 503 && isRecord(data) && data['configured'] === false) {
      return { ok: false, state: 'unconfigured', message: 'Saved locally in IndexedDB (Neon unconfigured).' };
    }
    if (response.status === 409) {
      return {
        ok: false,
        state: 'conflict',
        message: isRecord(data) && typeof data['message'] === 'string' ? data['message'] : 'AP2 nonce already recorded in Neon.',
      };
    }
    if (!response.ok || !isRecord(data) || data['persisted'] !== true) {
      return {
        ok: false,
        state: 'error',
        message: isRecord(data) && typeof data['message'] === 'string' ? data['message'] : 'Failed to sync order to Neon.',
      };
    }
    const parsedReceipt = parseOrderReceipt(data['receipt']);
    return {
      ok: true,
      state: 'synced',
      ...(parsedReceipt ? { receipt: parsedReceipt } : {}),
    };
  } catch {
    return { ok: false, state: 'offline', message: 'Saved locally in IndexedDB (network unreachable).' };
  }
}
