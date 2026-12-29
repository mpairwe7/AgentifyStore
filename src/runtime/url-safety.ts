export const DEFAULT_FETCH_MAX_BYTES = 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 8000;

const UTF8_DECODER = new TextDecoder('utf-8');

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/g, '');
}

export function isLoopbackHost(hostname: string): boolean {
  const h = normalizeHost(hostname);
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0:0:0:0:0:0:0:1';
}

function parseIpv4(ip: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  const d = Number(match[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return null;
  return [a, b, c, d];
}

function isPrivateIpv4(ip: string): boolean {
  const octets = parseIpv4(ip);
  if (!octets) return false;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return a === 100 && b >= 64 && b <= 127;
}

function parseIpv6(raw: string): number[] | null {
  if (!raw.includes(':')) return null;
  let ip = raw;
  const lastColon = ip.lastIndexOf(':');
  const tail = ip.slice(lastColon + 1);
  if (tail.includes('.')) {
    const octets = tail.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    ip = `${ip.slice(0, lastColon + 1)}${((octets[0]! << 8) | octets[1]!).toString(16)}:${((octets[2]! << 8) | octets[3]!).toString(16)}`;
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 2 ? missing < 0 : left.length !== 8) return null;
  const parts = halves.length === 2 ? [...left, ...Array<string>(missing).fill('0'), ...right] : left;
  const out = parts.map((p) => (/^[0-9a-f]{1,4}$/.test(p) ? Number.parseInt(p, 16) : -1));
  return out.length === 8 && out.every((n) => n >= 0) ? out : null;
}

function ipv4FromHextets(hi: number, lo: number): string {
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

export function isPrivateOrMetadataHost(hostname: string): boolean {
  const h = normalizeHost(hostname);
  if (h === 'metadata.google.internal' || h === 'metadata.goog' || isLoopbackHost(h)) return true;
  if (isPrivateIpv4(h)) return true;
  const v6 = parseIpv6(h);
  if (!v6) return false;
  const [h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, h6 = 0, h7 = 0] = v6;
  const zeroLead = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0;
  if (zeroLead && h4 === 0 && h5 === 0) return true;
  if (zeroLead && h4 === 0 && h5 === 0xffff) return isPrivateIpv4(ipv4FromHextets(h6, h7));
  if (zeroLead && h4 === 0xffff && h5 === 0) return isPrivateIpv4(ipv4FromHextets(h6, h7));
  if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return isPrivateIpv4(ipv4FromHextets(h6, h7));
  }
  if (h0 === 0x2002) return isPrivateIpv4(ipv4FromHextets(h1, h2));
  return (h0 & 0xfe00) === 0xfc00 || (h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0;
}

export interface ValidateUrlOptions {
  readonly allowRelative?: boolean;
  readonly allowLocalhost?: boolean;
  readonly denyOrigins?: readonly string[];
  readonly errorFactory?: (message: string) => Error;
  readonly label?: string;
}

export function validateHttpOrigin(rawUrl: string, options: ValidateUrlOptions = {}): string {
  const fail = options.errorFactory ?? ((msg: string) => new Error(msg));
  const label = options.label ?? 'URL';
  const trimmed = rawUrl.trim();
  if (trimmed.includes('\\') || trimmed.startsWith('//')) {
    throw fail(`${label} must be a valid HTTPS URL (no backslashes or protocol-relative prefixes)`);
  }
  if (trimmed.startsWith('/')) {
    if (options.allowRelative) return trimmed;
    throw fail(`${label} must be a valid HTTPS URL (or localhost HTTP when enabled)`);
  }
  const parsed = new URL(trimmed);
  if (parsed.username || parsed.password) {
    throw fail(`${label} must not contain credentials`);
  }
  const isLoopback = isLoopbackHost(parsed.hostname);
  if (parsed.protocol === 'http:') {
    if (!options.allowLocalhost || !isLoopback) {
      throw fail(`Disallowed ${label} protocol '${parsed.protocol}'; HTTPS is required`);
    }
  } else if (parsed.protocol !== 'https:') {
    throw fail(`Disallowed ${label} protocol '${parsed.protocol}'; HTTPS is required`);
  } else if (isPrivateOrMetadataHost(parsed.hostname) && !(options.allowLocalhost && isLoopback)) {
    throw fail(`Private or metadata host '${parsed.hostname}' is blocked`);
  }
  if (options.denyOrigins?.includes(parsed.origin)) {
    throw fail(`Origin '${parsed.origin}' is blocked by guardrail policy`);
  }
  return parsed.toString();
}

export async function fetchBoundedText(
  url: string,
  fetchImpl: typeof fetch,
  maxBytes = DEFAULT_FETCH_MAX_BYTES,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
): Promise<{ ok: true; status: number; text: string; headers: Headers } | { ok: false; detail: string }> {
  try {
    const res = await fetchImpl(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      return { ok: false, detail: `Unexpected HTTP redirect (${res.status}) for ${url}` };
    }
    if (!res.ok) {
      await res.body?.cancel();
      return { ok: false, detail: `HTTP ${res.status} fetching ${url}` };
    }
    const contentLength = Number(res.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await res.body?.cancel();
      return { ok: false, detail: `Response exceeds ${maxBytes} byte limit` };
    }
    if (!res.body) {
      const text = await res.text();
      if (new TextEncoder().encode(text).byteLength > maxBytes) {
        return { ok: false, detail: `Response exceeds ${maxBytes} byte limit` };
      }
      return { ok: true, status: res.status, text, headers: res.headers };
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, detail: `Response exceeds ${maxBytes} byte limit` };
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, status: res.status, text: UTF8_DECODER.decode(merged), headers: res.headers };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : 'Network error' };
  }
}
