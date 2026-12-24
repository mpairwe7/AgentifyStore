function compareUtf16(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function assertValidUnicodeScalarString(value: string): void {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        throw new TypeError('RFC 8785 JCS forbids unpaired high UTF-16 surrogates');
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError('RFC 8785 JCS forbids unpaired low UTF-16 surrogates');
    }
  }
}

function serializeValue(value: unknown, seen: Set<object>): string {
  if (value === null) return 'null';

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) {
        throw new TypeError(`RFC 8785 JCS cannot serialize non-finite number: ${String(value)}`);
      }
      return Object.is(value, -0) ? '0' : JSON.stringify(value);
    case 'string':
      assertValidUnicodeScalarString(value);
      return JSON.stringify(value);
    case 'object': {
      if (seen.has(value)) {
        throw new TypeError('RFC 8785 JCS cannot serialize circular structures');
      }
      seen.add(value);
      try {
        if (Array.isArray(value)) {
          const items: string[] = [];
          for (let i = 0; i < value.length; i += 1) {
            const item = value[i];
            items.push(
              item === undefined || typeof item === 'function' || typeof item === 'symbol'
                ? 'null'
                : serializeValue(item, seen),
            );
          }
          return `[${items.join(',')}]`;
        }

        const record = value as Record<string, unknown>;
        const keys = Object.keys(record).sort(compareUtf16);
        const entries: string[] = [];
        for (const key of keys) {
          assertValidUnicodeScalarString(key);
          const prop = record[key];
          if (prop === undefined || typeof prop === 'function' || typeof prop === 'symbol') {
            continue;
          }
          entries.push(`${JSON.stringify(key)}:${serializeValue(prop, seen)}`);
        }
        return `{${entries.join(',')}}`;
      } finally {
        seen.delete(value);
      }
    }
    default:
      throw new TypeError(`RFC 8785 JCS cannot serialize value of type ${typeof value}`);
  }
}

export function canonicalizeJson(value: unknown): string {
  return serializeValue(value, new Set());
}
