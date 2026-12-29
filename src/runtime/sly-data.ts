export const DEFAULT_SLY_DATA_KEYS = [
  'otariApiKey',
  'paymentToken',
  'shippingAddress',
  'customerEmail',
  'signingPrivateKey',
  'apiKey',
  'authorization',
  'bearer',
  'cardNumber',
  'creditCard',
  'cvv',
  'privateKey',
  'secret',
  'password',
  'passwd',
  'token',
  'accessToken',
  'refreshToken',
  'cookie',
  'email',
  'address',
  'phone',
  'ssn',
  'd',
] as const;

export interface SlyDataRecord {
  readonly otariApiKey?: string;
  readonly paymentToken?: string;
  readonly shippingAddress?: string;
  readonly customerEmail?: string;
  readonly signingPrivateKey?: string;
  readonly [key: string]: unknown;
}

export interface SanitizationResult<T> {
  readonly sanitized: T;
  readonly redactedKeys: readonly string[];
  readonly secretValueHits: number;
}

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const SECRET_VALUE_REGEXES: readonly RegExp[] = [
  /\botk_[A-Za-z0-9_-]{8,}/g,
  /\botari-mk-[A-Za-z0-9_-]{6,}/g,
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{12,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /postgres(?:ql)?:\/\/[^/\s:@]+:[^/\s@]+@[^\s"'<>]+/gi,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
];

export function containsSecretPattern(value: string): boolean {
  return SECRET_VALUE_REGEXES.some((regex) => value.search(regex) !== -1);
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export class SlyDataVault {
  private readonly store = new Map<string, unknown>();
  private readonly forbiddenNormalized: Set<string>;

  constructor(privateKeys: readonly string[] = DEFAULT_SLY_DATA_KEYS) {
    this.forbiddenNormalized = new Set(
      [...DEFAULT_SLY_DATA_KEYS, ...privateKeys].map(normalizeKey),
    );
  }

  set(key: string, value: unknown): void {
    if (value === undefined || value === null || value === '') {
      this.store.delete(key);
      return;
    }
    this.store.set(key, value);
  }

  get<T = unknown>(key: string): T | undefined {
    return this.store.get(key) as T | undefined;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  isForbiddenKey(key: string): boolean {
    const norm = normalizeKey(key);
    if (this.forbiddenNormalized.has(norm)) return true;
    return (
      norm.includes('apikey') ||
      norm.includes('paymenttoken') ||
      norm.includes('privatekey') ||
      norm.includes('shippingaddress') ||
      norm.includes('customeremail') ||
      norm.includes('accesstoken') ||
      norm.includes('refreshtoken') ||
      norm.includes('creditcard') ||
      norm.includes('password') ||
      norm === 'authorization' ||
      norm === 'cardnumber' ||
      norm === 'cvv'
    );
  }

  listSecretStrings(): readonly string[] {
    const secrets = new Set<string>();
    const seen = new WeakSet<object>();

    const collect = (value: unknown): void => {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length >= 3) secrets.add(trimmed);
        return;
      }
      if (typeof value !== 'object' || value === null) return;
      if (seen.has(value)) return;
      seen.add(value);
      if (Array.isArray(value)) {
        for (const item of value) collect(item);
        return;
      }
      for (const prop of Object.values(value as Record<string, unknown>)) {
        collect(prop);
      }
    };

    for (const value of this.store.values()) {
      collect(value);
    }
    return [...secrets];
  }
}

export function sanitizeForExternalBoundary<T>(
  payload: T,
  slyData: SlyDataRecord | SlyDataVault,
  extraPrivateKeys: readonly string[] = [],
  extraSecretValues: readonly string[] = [],
): SanitizationResult<T> {
  const vault =
    slyData instanceof SlyDataVault
      ? slyData
      : (() => {
          const v = new SlyDataVault(extraPrivateKeys);
          for (const [k, val] of Object.entries(slyData)) {
            v.set(k, val);
          }
          return v;
        })();

  const extraNorm = new Set(extraPrivateKeys.map(normalizeKey));
  const secretStrings = [
    ...new Set([
      ...vault.listSecretStrings(),
      ...extraSecretValues.map((s) => s.trim()).filter((s) => s.length >= 3),
    ]),
  ];
  const redactedKeys: string[] = [];
  let secretValueHits = 0;
  const seen = new WeakSet<object>();

  function redactString(input: string): string {
    let out = input;
    for (const secret of secretStrings) {
      if (out.includes(secret)) {
        secretValueHits += 1;
        out = out.split(secret).join('[REDACTED_SLY_DATA]');
      }
    }
    for (const regex of SECRET_VALUE_REGEXES) {
      out = out.replace(regex, () => {
        secretValueHits += 1;
        return '[REDACTED_SLY_DATA]';
      });
    }
    return out;
  }

  function walk(value: unknown, path: string): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return redactString(value);
    if (typeof value !== 'object') return value;
    if (value instanceof Date) return value.toISOString();
    if (ArrayBuffer.isView(value)) return '[BINARY_OMITTED]';

    if (seen.has(value)) return '[CIRCULAR_OMITTED]';
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map((item, idx) => walk(item, `${path}[${idx}]`));
      }

      const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (const [key, prop] of Object.entries(value as Record<string, unknown>)) {
        if (FORBIDDEN_PROTO_KEYS.has(key)) continue;
        const fullPath = path ? `${path}.${key}` : key;
        if (vault.isForbiddenKey(key) || extraNorm.has(normalizeKey(key))) {
          redactedKeys.push(fullPath);
          continue;
        }
        out[key] = walk(prop, fullPath);
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }

  const sanitized = walk(payload, '') as T;
  return {
    sanitized,
    redactedKeys,
    secretValueHits,
  };
}
