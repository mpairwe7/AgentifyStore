import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalizeJson } from '../src/crypto/jcs';
import {
  generateEd25519KeyPair,
  signJsonPayload,
  signManifestWithEntry,
  verifyJsonSignature,
  verifySignedManifest,
  type JwksDocument,
} from '../src/crypto/jws';

const PUBLIC_DIR = resolve(import.meta.dirname, '../public');

function readJson(relPath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(PUBLIC_DIR, relPath), 'utf-8')) as Record<string, unknown>;
}

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

describe('RFC 8785 JCS canonicalization', () => {
  it('sorts object keys deterministically, normalizes -0, and removes whitespace', () => {
    const input = { z: 1, a: [true, undefined, -0, { d: 2, b: 'hi' }], skip: undefined };
    expect(canonicalizeJson(input)).toBe('{"a":[true,null,0,{"b":"hi","d":2}],"z":1}');
  });

  it('throws on non-finite numbers and unpaired UTF-16 surrogates, and handles sparse arrays', () => {
    expect(() => canonicalizeJson({ bad: Number.NaN })).toThrow();
    expect(() => canonicalizeJson({ bad: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => canonicalizeJson('\udead')).toThrow();
    expect(() => canonicalizeJson({ ['\ud800']: 1 })).toThrow();
    expect(canonicalizeJson('😀')).toBe('"😀"');
    const sparse: unknown[] = [1, 2, 3];
    delete sparse[1];
    expect(canonicalizeJson(sparse)).toBe('[1,null,3]');
    expect(canonicalizeJson(new Array(1))).toBe('[null]');
  });
});

describe('Ed25519 JWS signing and verification', () => {
  it('signs and verifies detached manifests and compact JWS payloads, rejecting tampering', async () => {
    const { publicJwk, privateJwk } = await generateEd25519KeyPair('unit-test-key');
    const jwks: JwksDocument = { keys: [publicJwk] };

    const signed = await signManifestWithEntry({ name: 'demo', amount: 100 }, privateJwk);
    expect((await verifySignedManifest(signed, jwks)).ok).toBe(true);
    expect((await verifySignedManifest({ ...signed, amount: 99 }, jwks)).ok).toBe(false);

    const compact = await signJsonPayload({ sub: 'order-1', cents: 4200 }, privateJwk);
    const ok = await verifyJsonSignature(compact, jwks);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.payload['cents']).toBe(4200);
    }

    const tampered = compact.slice(0, -2) + (compact.endsWith('AA') ? 'BB' : 'AA');
    expect((await verifyJsonSignature(tampered, jwks)).ok).toBe(false);

    const nullJwks = { keys: [null] } as unknown as JwksDocument;
    expect((await verifySignedManifest(signed, nullJwks)).ok).toBe(false);
    expect((await verifyJsonSignature(compact, nullJwks)).ok).toBe(false);
  });
});

describe('Generated public/ manifests', () => {
  it('verifies all store and peer manifests against their published JWKS', async () => {
    const storeJwks = readJson('.well-known/jwks.json') as unknown as JwksDocument;
    const storeManifestPaths = [
      'agent-manifest.json',
      '.well-known/agent-manifest.json',
      'links.json',
      '.well-known/agent-card.json',
      '.well-known/ucp',
      '.well-known/ai-catalog.json',
      '.well-known/ard.json',
      '.well-known/agentfacts.json',
    ];

    for (const rel of storeManifestPaths) {
      const doc = readJson(rel);
      const res = await verifySignedManifest(doc, storeJwks);
      expect(res.ok, `${rel}: ${res.reason ?? ''}`).toBe(true);

      const tampered = { ...doc, __tamper: true };
      const tamperedRes = await verifySignedManifest(tampered, storeJwks);
      expect(tamperedRes.ok, `${rel} must fail when mutated`).toBe(false);
    }

    const swiftJwks = readJson('peers/swiftship-logistics/jwks.json') as unknown as JwksDocument;
    expect((await verifySignedManifest(readJson('peers/swiftship-logistics/agent-manifest.json'), swiftJwks)).ok).toBe(true);

    const veriJwks = readJson('peers/veritrust-reviews/jwks.json') as unknown as JwksDocument;
    expect((await verifySignedManifest(readJson('peers/veritrust-reviews/agent-manifest.json'), veriJwks)).ok).toBe(true);
  });

  it('serves byte-identical root and .well-known agent-manifest.json files', () => {
    const rootManifest = readFileSync(resolve(PUBLIC_DIR, 'agent-manifest.json'), 'utf-8');
    const wellKnownManifest = readFileSync(resolve(PUBLIC_DIR, '.well-known/agent-manifest.json'), 'utf-8');
    expect(rootManifest).toBe(wellKnownManifest);
  });

  it('publishes conforming A2A 1.0 agent-card.json and UCP 2026-08-25 registries', () => {
    const card = readJson('.well-known/agent-card.json');
    expect(card['defaultInputModes']).toEqual(['application/json', 'text/plain']);
    expect(card['defaultOutputModes']).toEqual(['application/json', 'text/plain']);
    expect(card['protocolVersion']).toBeUndefined();
    const interfaces = card['supportedInterfaces'] as Array<Record<string, unknown>>;
    expect(interfaces.length).toBeGreaterThanOrEqual(1);
    for (const iface of interfaces) {
      expect(typeof iface['url']).toBe('string');
      expect(typeof iface['protocolBinding']).toBe('string');
      expect(iface['protocolVersion']).toBe('1.0');
    }

    const ucpDoc = readJson('.well-known/ucp');
    const ucp = ucpDoc['ucp'] as Record<string, unknown>;
    const services = ucp['services'] as Record<string, Array<Record<string, unknown>>>;
    const capabilities = ucp['capabilities'] as Record<string, Array<Record<string, unknown>>>;
    const handlers = ucp['payment_handlers'] as Record<string, Array<Record<string, unknown>>>;
    expect(Array.isArray(services['dev.ucp.shopping'])).toBe(true);
    expect(services['dev.ucp.shopping']?.[0]?.['transport']).toBe('embedded');
    expect(Array.isArray(capabilities['dev.ucp.shopping.checkout'])).toBe(true);
    expect(Array.isArray(handlers['org.fidoalliance.ap2'])).toBe(true);
    expect(Array.isArray(ucpDoc['keys'])).toBe(true);
  });

  it('never leaks private Ed25519 scalar d anywhere inside public/', () => {
    const files = collectFiles(PUBLIC_DIR).filter(
      (file) =>
        !file.endsWith('.js') &&
        !file.endsWith('.hocon') &&
        !file.endsWith('.svg') &&
        !file.endsWith('.txt') &&
        !file.endsWith('.xml'),
    );
    for (const file of files) {
      const text = readFileSync(file, 'utf-8');
      const parsed: unknown = JSON.parse(text);
      const stack: unknown[] = [parsed];
      while (stack.length > 0) {
        const node = stack.pop();
        if (Array.isArray(node)) {
          stack.push(...node);
        } else if (typeof node === 'object' && node !== null) {
          for (const [key, value] of Object.entries(node)) {
            if (key === 'd' && typeof value === 'string' && value.length >= 32) {
              throw new Error(`Private key scalar 'd' found in ${file}`);
            }
            stack.push(value);
          }
        }
      }
    }
  });
});
