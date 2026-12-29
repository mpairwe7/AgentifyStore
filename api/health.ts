import { checkNeonHealth, isNeonConfigured } from '../lib/neon-orders.js';

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex',
};

export async function GET(): Promise<Response> {
  if (!isNeonConfigured()) {
    return Response.json(
      { ok: true, database: 'neon', configured: false, connected: false },
      { status: 200, headers: BASE_HEADERS },
    );
  }

  try {
    const health = await checkNeonHealth();
    return Response.json(health, { status: 200, headers: BASE_HEADERS });
  } catch (error) {
    console.error('api/health GET error:', error instanceof Error ? error.name : 'UnknownError');
    return Response.json(
      {
        ok: false,
        database: 'neon',
        configured: true,
        connected: false,
        error: 'Database connectivity check failed.',
      },
      { status: 503, headers: BASE_HEADERS },
    );
  }
}
