import { canonicalizeJson } from './jcs.js';

export interface JwsSignatureEntry {
  readonly protected: string;
  readonly signature: string;
}

export interface JwsProtectedHeader {
  readonly alg: 'EdDSA';
  readonly kid: string;
  readonly typ: 'JWS';
  readonly canon: 'jcs-rfc8785';
  readonly iat: string;
}

export interface PublicEd25519Jwk {
  readonly kty: 'OKP';
  readonly crv: 'Ed25519';
  readonly x: string;
  readonly kid: string;
  readonly use: 'sig';
  readonly alg: 'EdDSA';
}

export interface PrivateEd25519Jwk extends PublicEd25519Jwk {
  readonly d: string;
}

export interface JwksDocument {
  readonly keys: readonly PublicEd25519Jwk[];
}

export interface ManifestVerificationResult {
  readonly ok: boolean;
  readonly kid?: string;
  readonly alg?: string;
  readonly payloadSha256?: string;
  readonly reason?: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const PRIVATE_JWK_FIELDS = new Set(['d', 'p', 'q', 'dp', 'dq', 'qi', 'k']);

export function containsPrivateKeyScalar(root: unknown): boolean {
  const stack: unknown[] = [root];
  const seen = new WeakSet<object>();
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node !== 'object' || node === null) continue;
    if (seen.has(node)) continue;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (PRIVATE_JWK_FIELDS.has(key) && typeof value === 'string' && value.length >= 24) {
        return true;
      }
      if (typeof value === 'string' && value.includes('PRIVATE KEY-----')) {
        return true;
      }
      stack.push(value);
    }
  }
  return false;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function toUtf8Bytes(input: string): Uint8Array<ArrayBuffer> {
  const encoded = encoder.encode(input);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buffer);
  view.set(encoded);
  return view;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }
  return hex;
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(input)) {
    throw new Error('Invalid base64url character');
  }
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLength);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const raw = typeof input === 'string' ? toUtf8Bytes(input) : (() => {
    const buffer = new ArrayBuffer(input.byteLength);
    const view = new Uint8Array(buffer);
    view.set(input);
    return view;
  })();
  const digest = await globalThis.crypto.subtle.digest('SHA-256', raw);
  return bytesToHex(new Uint8Array(digest));
}

function assertPublicEd25519Jwk(value: unknown): PublicEd25519Jwk {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Invalid Ed25519 JWK: expected object');
  }
  const rec = value as Record<string, unknown>;
  if (rec['kty'] !== 'OKP' || rec['crv'] !== 'Ed25519' || typeof rec['x'] !== 'string') {
    throw new Error('Invalid Ed25519 public JWK fields');
  }
  if (typeof rec['kid'] !== 'string' || rec['kid'].length === 0) {
    throw new Error('Ed25519 JWK requires a non-empty kid');
  }
  return {
    kty: 'OKP',
    crv: 'Ed25519',
    x: rec['x'],
    kid: rec['kid'],
    use: 'sig',
    alg: 'EdDSA',
  };
}

export async function generateEd25519KeyPair(kid: string): Promise<{
  publicJwk: PublicEd25519Jwk;
  privateJwk: PrivateEd25519Jwk;
}> {
  const keyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  const exportedPub = await globalThis.crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const exportedPriv = await globalThis.crypto.subtle.exportKey('jwk', keyPair.privateKey);
  if (typeof exportedPub.x !== 'string' || typeof exportedPriv.d !== 'string') {
    throw new Error('Exported Ed25519 JWK missing required x or d parameter');
  }

  const publicJwk: PublicEd25519Jwk = {
    kty: 'OKP',
    crv: 'Ed25519',
    x: exportedPub.x,
    kid,
    use: 'sig',
    alg: 'EdDSA',
  };
  return {
    publicJwk,
    privateJwk: { ...publicJwk, d: exportedPriv.d },
  };
}

export function exportPublicJwk(privateJwk: PrivateEd25519Jwk): PublicEd25519Jwk {
  return {
    kty: privateJwk.kty,
    crv: privateJwk.crv,
    x: privateJwk.x,
    kid: privateJwk.kid,
    use: 'sig',
    alg: 'EdDSA',
  };
}

async function importPrivateKey(privateJwk: PrivateEd25519Jwk): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'jwk',
    {
      kty: privateJwk.kty,
      crv: privateJwk.crv,
      x: privateJwk.x,
      d: privateJwk.d,
      ext: true,
    },
    { name: 'Ed25519' },
    false,
    ['sign'],
  );
}

async function importPublicKey(publicJwk: PublicEd25519Jwk): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'jwk',
    {
      kty: publicJwk.kty,
      crv: publicJwk.crv,
      x: publicJwk.x,
      ext: true,
    },
    { name: 'Ed25519' },
    false,
    ['verify'],
  );
}

function stripSignatures(document: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(document)) {
    if (key === 'signatures') continue;
    clone[key] = value;
  }
  return clone;
}

export async function signDetachedManifest(
  document: Record<string, unknown>,
  privateJwk: PrivateEd25519Jwk,
  issuedAt = '2026-12-20T00:00:00Z',
): Promise<JwsSignatureEntry> {
  const unsigned = stripSignatures(document);
  const canonicalPayload = canonicalizeJson(unsigned);
  const header: JwsProtectedHeader = {
    alg: 'EdDSA',
    kid: privateJwk.kid,
    typ: 'JWS',
    canon: 'jcs-rfc8785',
    iat: issuedAt,
  };
  const protectedB64 = base64UrlEncode(toUtf8Bytes(canonicalizeJson(header)));
  const payloadB64 = base64UrlEncode(toUtf8Bytes(canonicalPayload));
  const signingInput = toUtf8Bytes(`${protectedB64}.${payloadB64}`);
  const privateKey = await importPrivateKey(privateJwk);
  const sigBuffer = await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, privateKey, signingInput);
  return {
    protected: protectedB64,
    signature: base64UrlEncode(new Uint8Array(sigBuffer)),
  };
}

export async function signManifestWithEntry<T extends Record<string, unknown>>(
  document: T,
  privateJwk: PrivateEd25519Jwk,
  issuedAt?: string,
): Promise<T & { readonly signatures: readonly JwsSignatureEntry[] }> {
  const entry = await signDetachedManifest(document, privateJwk, issuedAt);
  return { ...document, signatures: [entry] };
}

function parseProtectedHeader(protectedB64: string): JwsProtectedHeader | null {
  try {
    const raw = JSON.parse(decoder.decode(base64UrlDecode(protectedB64))) as unknown;
    if (typeof raw !== 'object' || raw === null) return null;
    const rec = raw as Record<string, unknown>;
    if (
      rec['alg'] !== 'EdDSA' ||
      rec['typ'] !== 'JWS' ||
      rec['canon'] !== 'jcs-rfc8785' ||
      typeof rec['kid'] !== 'string' ||
      typeof rec['iat'] !== 'string'
    ) {
      return null;
    }
    return {
      alg: 'EdDSA',
      kid: rec['kid'],
      typ: 'JWS',
      canon: 'jcs-rfc8785',
      iat: rec['iat'],
    };
  } catch {
    return null;
  }
}

function extractFirstSignature(document: Record<string, unknown>): JwsSignatureEntry | null {
  const list = document['signatures'];
  if (!Array.isArray(list) || list.length === 0) return null;
  const first: unknown = list[0];
  if (typeof first !== 'object' || first === null) return null;
  const rec = first as Record<string, unknown>;
  if (typeof rec['protected'] !== 'string' || typeof rec['signature'] !== 'string') {
    return null;
  }
  return { protected: rec['protected'], signature: rec['signature'] };
}

export async function verifySignedManifest(
  document: unknown,
  jwks: JwksDocument,
): Promise<ManifestVerificationResult> {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return { ok: false, reason: 'Manifest is not a JSON object' };
  }
  const rec = document as Record<string, unknown>;
  const sigEntry = extractFirstSignature(rec);
  if (!sigEntry) {
    return { ok: false, reason: 'Missing JWS signatures array' };
  }

  const header = parseProtectedHeader(sigEntry.protected);
  if (!header) {
    return { ok: false, reason: 'Invalid or unsupported JWS protected header' };
  }

  if (!jwks || !Array.isArray(jwks.keys)) {
    return { ok: false, kid: header.kid, alg: header.alg, reason: 'Invalid JWKS document' };
  }

  const matchingRaw = jwks.keys.find(
    (key): key is PublicEd25519Jwk => typeof key === 'object' && key !== null && key.kid === header.kid,
  );
  if (!matchingRaw) {
    return { ok: false, kid: header.kid, alg: header.alg, reason: `Unknown key id '${header.kid}' in JWKS` };
  }

  try {
    const publicJwk = assertPublicEd25519Jwk(matchingRaw);
    const unsigned = stripSignatures(rec);
    const canonicalPayload = canonicalizeJson(unsigned);
    const payloadB64 = base64UrlEncode(toUtf8Bytes(canonicalPayload));
    const signingInput = toUtf8Bytes(`${sigEntry.protected}.${payloadB64}`);
    const sigBytes = base64UrlDecode(sigEntry.signature);
    const key = await importPublicKey(publicJwk);
    const valid = await globalThis.crypto.subtle.verify({ name: 'Ed25519' }, key, sigBytes, signingInput);
    const payloadSha256 = await sha256Hex(canonicalPayload);
    if (!valid) {
      return { ok: false, kid: header.kid, alg: header.alg, payloadSha256, reason: 'Ed25519 signature verification failed' };
    }
    return { ok: true, kid: header.kid, alg: header.alg, payloadSha256 };
  } catch (error) {
    return {
      ok: false,
      kid: header.kid,
      alg: header.alg,
      reason: error instanceof Error ? error.message : 'Unexpected signature verification error',
    };
  }
}

export async function signJsonPayload(
  payload: Record<string, unknown>,
  privateJwk: PrivateEd25519Jwk,
  issuedAt = '2026-12-20T00:00:00Z',
): Promise<string> {
  const entry = await signDetachedManifest(payload, privateJwk, issuedAt);
  const payloadB64 = base64UrlEncode(toUtf8Bytes(canonicalizeJson(payload)));
  return `${entry.protected}.${payloadB64}.${entry.signature}`;
}

export async function verifyJsonSignature(
  compactJws: string,
  jwks: JwksDocument,
): Promise<{ ok: true; payload: Record<string, unknown>; kid: string } | { ok: false; reason: string }> {
  const parts = compactJws.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: 'Invalid compact JWS format' };
  }
  const [protectedB64, payloadB64, signatureB64] = parts;
  if (!protectedB64 || !payloadB64 || !signatureB64) {
    return { ok: false, reason: 'Empty compact JWS segment' };
  }
  const header = parseProtectedHeader(protectedB64);
  if (!header) {
    return { ok: false, reason: 'Invalid JWS protected header' };
  }
  if (!jwks || !Array.isArray(jwks.keys)) {
    return { ok: false, reason: 'Invalid JWKS document' };
  }
  const matching = jwks.keys.find(
    (key): key is PublicEd25519Jwk => typeof key === 'object' && key !== null && key.kid === header.kid,
  );
  if (!matching) {
    return { ok: false, reason: `Unknown key id '${header.kid}'` };
  }
  try {
    const publicKey = await importPublicKey(assertPublicEd25519Jwk(matching));
    const valid = await globalThis.crypto.subtle.verify(
      { name: 'Ed25519' },
      publicKey,
      base64UrlDecode(signatureB64),
      toUtf8Bytes(`${protectedB64}.${payloadB64}`),
    );
    if (!valid) {
      return { ok: false, reason: 'Compact JWS signature verification failed' };
    }
    const payload: unknown = JSON.parse(decoder.decode(base64UrlDecode(payloadB64)));
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      return { ok: false, reason: 'JWS payload must be a JSON object' };
    }
    return { ok: true, payload: payload as Record<string, unknown>, kid: header.kid };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'JWS verification failed' };
  }
}
