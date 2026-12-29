import { verifySignedManifest, type JwksDocument, type ManifestVerificationResult } from '../crypto/jws';
import { computeSwiftShipRates, type SwiftShipRate } from '../domain/shipping.js';
import { sanitizeForExternalBoundary, type SlyDataVault } from './sly-data';
import { fetchBoundedText, validateHttpOrigin } from './url-safety';

export interface PeerLinkDescriptor {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly manifest_url: string;
  readonly jwks_url?: string;
  readonly data_url?: string;
  readonly origin: string;
  readonly requested_scopes: readonly string[];
  readonly capabilities: readonly string[];
  readonly trust_level: string;
}

export interface LinksDocument {
  readonly schema_version: string;
  readonly default_consent_required: boolean;
  readonly sly_data_stripping: boolean;
  readonly peers: readonly PeerLinkDescriptor[];
}

export interface PeerConsentGrant {
  readonly peerId: string;
  readonly scopes: readonly string[];
  readonly grantedAt: string;
  readonly manifestSignatureOk: boolean;
  readonly pinnedKeyX?: string;
}

export interface PeerFirewallReport {
  readonly peerId: string;
  readonly capability: string;
  readonly redactedKeys: readonly string[];
  readonly secretValueHits: number;
  readonly allowedPayload: Record<string, unknown>;
  readonly timestamp: string;
}

export interface PeerReliabilityScore {
  readonly score: number;
  readonly sampleCount: number;
  readonly warrantyClaimRatePct: number;
  readonly badge: string;
}

export interface PeerInvocationResult {
  readonly peerId: string;
  readonly capability: string;
  readonly verification: ManifestVerificationResult;
  readonly firewallReport: PeerFirewallReport;
  readonly data: unknown;
}

export class PeerConsentRequiredError extends Error {
  readonly peerId: string;

  constructor(peerId: string) {
    super(`Explicit visitor consent is required before calling peer network '${peerId}'`);
    this.name = 'PeerConsentRequiredError';
    this.peerId = peerId;
  }
}

export class PeerSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PeerSecurityError';
  }
}

function validatePeerUrl(url: string, denyOrigins: readonly string[] = []): string {
  const currentIsHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:';
  return validateHttpOrigin(url, {
    allowRelative: true,
    allowLocalhost: !currentIsHttps,
    denyOrigins,
    label: 'Peer URL',
    errorFactory: (message) => new PeerSecurityError(message),
  });
}

export class PeerFederationClient {
  private readonly peers = new Map<string, PeerLinkDescriptor>();
  private readonly consents = new Map<string, PeerConsentGrant>();
  private readonly verifications = new Map<string, ManifestVerificationResult>();
  private denyOrigins: readonly string[];
  private readonly fetchImpl: typeof fetch;
  private lastFirewallReport: PeerFirewallReport | null = null;
  private originBase: string;
  private customPeerSeq = 0;

  constructor(options: {
    originBase?: string;
    denyOrigins?: readonly string[];
    fetchImpl?: typeof fetch;
    initialConsents?: readonly PeerConsentGrant[];
  } = {}) {
    this.originBase = (options.originBase ?? '').replace(/\/+$/g, '');
    this.denyOrigins = options.denyOrigins ?? [];
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    for (const grant of options.initialConsents ?? []) {
      this.consents.set(grant.peerId, grant);
    }
  }

  setDenyOrigins(origins: readonly string[]): void {
    this.denyOrigins = origins;
  }

  private resolveUrl(pathOrUrl: string): string {
    const validated = validatePeerUrl(pathOrUrl, this.denyOrigins);
    if (/^\/(?!\/)/.test(validated) && this.originBase) {
      return `${this.originBase}${validated}`;
    }
    return validated;
  }

  registerLinks(links: LinksDocument): void {
    this.peers.clear();
    for (const peer of links.peers) {
      validatePeerUrl(peer.manifest_url, this.denyOrigins);
      if (peer.jwks_url) validatePeerUrl(peer.jwks_url, this.denyOrigins);
      if (peer.data_url) validatePeerUrl(peer.data_url, this.denyOrigins);
      this.peers.set(peer.id, peer);
    }
  }

  listPeers(): readonly PeerLinkDescriptor[] {
    return [...this.peers.values()];
  }

  getConsent(peerId: string): PeerConsentGrant | undefined {
    return this.consents.get(peerId);
  }

  listConsents(): readonly PeerConsentGrant[] {
    return [...this.consents.values()];
  }

  hydrateConsents(grants: readonly PeerConsentGrant[]): void {
    for (const grant of grants) {
      if (grant.manifestSignatureOk && typeof grant.pinnedKeyX === 'string' && grant.pinnedKeyX.length >= 32) {
        this.consents.set(grant.peerId, grant);
      }
    }
  }

  getVerification(peerId: string): ManifestVerificationResult | undefined {
    return this.verifications.get(peerId);
  }

  getLastFirewallReport(): PeerFirewallReport | null {
    return this.lastFirewallReport;
  }

  private resolveAgainstManifest(rawUrl: string, resolvedManifestUrl: string): string {
    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      return this.resolveUrl(trimmed);
    }
    if (/^https?:\/\//i.test(resolvedManifestUrl)) {
      return validatePeerUrl(new URL(trimmed, resolvedManifestUrl).toString(), this.denyOrigins);
    }
    return this.resolveUrl(trimmed);
  }

  private isSameOriginPair(a: string, b: string): boolean {
    const isAbsA = /^https?:\/\//i.test(a);
    const isAbsB = /^https?:\/\//i.test(b);
    if (!isAbsA && !isAbsB) return true;
    if (isAbsA && isAbsB) return new URL(a).origin === new URL(b).origin;
    const browserOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    if (!browserOrigin || browserOrigin === 'null') return false;
    return new URL(isAbsA ? a : b).origin === browserOrigin;
  }

  async inspectPeerManifest(manifestUrl: string, jwksUrl?: string): Promise<{
    manifest: Record<string, unknown>;
    verification: ManifestVerificationResult;
    keyX?: string;
    resolvedManifestUrl: string;
  }> {
    const resolvedManifestUrl = this.resolveUrl(manifestUrl);
    const manifestRes = await fetchBoundedText(resolvedManifestUrl, this.fetchImpl);
    if (!manifestRes.ok) {
      throw new Error(`Failed to fetch peer manifest (${manifestRes.detail}): ${manifestUrl}`);
    }
    const manifest = JSON.parse(manifestRes.text) as Record<string, unknown>;
    const rawJwksUrl = jwksUrl ?? (typeof manifest['jwks_url'] === 'string' ? manifest['jwks_url'] : undefined);
    if (!rawJwksUrl) {
      return { manifest, verification: { ok: false, reason: 'Peer manifest missing jwks_url' }, resolvedManifestUrl };
    }
    const resolvedJwksUrl = jwksUrl
      ? this.resolveUrl(rawJwksUrl)
      : this.resolveAgainstManifest(rawJwksUrl, resolvedManifestUrl);
    if (!this.isSameOriginPair(resolvedManifestUrl, resolvedJwksUrl)) {
      return {
        manifest,
        verification: { ok: false, reason: 'Peer jwks_url origin must match manifest origin' },
        resolvedManifestUrl,
      };
    }
    const jwksRes = await fetchBoundedText(resolvedJwksUrl, this.fetchImpl);
    if (!jwksRes.ok) {
      return { manifest, verification: { ok: false, reason: `Failed to fetch peer JWKS (${jwksRes.detail})` }, resolvedManifestUrl };
    }
    const jwks = JSON.parse(jwksRes.text) as JwksDocument;
    const verification = await verifySignedManifest(manifest, jwks);
    const keyX = verification.ok
      ? jwks.keys?.find((key) => typeof key === 'object' && key !== null && key.kid === verification.kid)?.x
      : undefined;
    return {
      manifest,
      verification,
      resolvedManifestUrl,
      ...(keyX !== undefined ? { keyX } : {}),
    };
  }

  async addCustomPeer(manifestUrl: string): Promise<{ peer: PeerLinkDescriptor; verification: ManifestVerificationResult }> {
    const validatedUrl = validatePeerUrl(manifestUrl, this.denyOrigins);
    const { manifest, verification, resolvedManifestUrl } = await this.inspectPeerManifest(validatedUrl);
    this.customPeerSeq += 1;
    const id = `custom_${this.customPeerSeq}`;
    const capsRaw = (manifest['capabilities'] as { tools?: unknown } | undefined)?.tools;
    const capabilities = Array.isArray(capsRaw)
      ? capsRaw.filter((item): item is string => typeof item === 'string')
      : ['ping'];
    const dataUrl =
      typeof manifest['data_endpoint'] === 'string'
        ? this.resolveAgainstManifest(manifest['data_endpoint'], resolvedManifestUrl)
        : undefined;
    if (dataUrl && !this.isSameOriginPair(resolvedManifestUrl, dataUrl)) {
      throw new PeerSecurityError('Peer data_endpoint origin must match manifest origin');
    }
    const jwksUrl =
      typeof manifest['jwks_url'] === 'string'
        ? this.resolveAgainstManifest(manifest['jwks_url'], resolvedManifestUrl)
        : undefined;
    const descriptor: PeerLinkDescriptor = {
      id,
      name: typeof manifest['name'] === 'string' ? manifest['name'] : validatedUrl,
      description: typeof manifest['description'] === 'string' ? manifest['description'] : 'Custom external peer network.',
      manifest_url: validatedUrl,
      ...(jwksUrl !== undefined ? { jwks_url: jwksUrl } : {}),
      ...(dataUrl !== undefined ? { data_url: dataUrl } : {}),
      origin: /^\/(?!\/)/.test(validatedUrl) ? 'same-origin' : new URL(validatedUrl).origin,
      requested_scopes: capabilities.map((cap) => `tool:${cap}`),
      capabilities,
      trust_level: verification.ok ? 'verified_external' : 'unverified_external',
    };
    this.peers.set(descriptor.id, descriptor);
    this.verifications.set(descriptor.id, verification);
    return { peer: descriptor, verification };
  }

  async grantConsent(peerId: string): Promise<PeerConsentGrant> {
    const peer = this.peers.get(peerId);
    if (!peer) {
      throw new Error(`Unknown peer '${peerId}'`);
    }
    const { verification, keyX } = await this.inspectPeerManifest(peer.manifest_url, peer.jwks_url);
    this.verifications.set(peerId, verification);
    if (!verification.ok) {
      throw new PeerSecurityError(
        `Cannot approve peer '${peerId}': Ed25519 signature check failed (${verification.reason ?? 'invalid'})`,
      );
    }
    const grant: PeerConsentGrant = {
      peerId,
      scopes: [...peer.requested_scopes],
      grantedAt: new Date().toISOString(),
      manifestSignatureOk: true,
      ...(keyX !== undefined ? { pinnedKeyX: keyX } : {}),
    };
    this.consents.set(peerId, grant);
    return grant;
  }

  revokeConsent(peerId: string): void {
    this.consents.delete(peerId);
  }

  async invokeCapability(
    peerId: string,
    capability: string,
    rawPayload: Record<string, unknown>,
    slyData: SlyDataVault,
  ): Promise<PeerInvocationResult> {
    const consent = this.consents.get(peerId);
    if (!consent || !consent.manifestSignatureOk) {
      throw new PeerConsentRequiredError(peerId);
    }
    const peer = this.peers.get(peerId);
    if (!peer) {
      throw new Error(`Unknown peer '${peerId}'`);
    }
    if (!peer.capabilities.includes(capability)) {
      throw new PeerSecurityError(`Capability '${capability}' is not declared by peer '${peerId}'`);
    }

    const { verification, keyX } = await this.inspectPeerManifest(peer.manifest_url, peer.jwks_url);
    if (this.consents.get(peerId) !== consent) {
      throw new PeerConsentRequiredError(peerId);
    }
    this.verifications.set(peerId, verification);
    if (!verification.ok) {
      throw new PeerSecurityError(`Peer '${peerId}' signature changed or failed verification`);
    }
    if (!consent.pinnedKeyX || !keyX || consent.pinnedKeyX !== keyX) {
      throw new PeerSecurityError(`Peer '${peerId}' signing key changed or is unpinned since consent was granted`);
    }

    const { sanitized, redactedKeys, secretValueHits } = sanitizeForExternalBoundary(
      rawPayload,
      slyData,
    );

    const firewallReport: PeerFirewallReport = {
      peerId,
      capability,
      redactedKeys,
      secretValueHits,
      allowedPayload: sanitized,
      timestamp: new Date().toISOString(),
    };
    this.lastFirewallReport = firewallReport;

    const dataUrl = peer.data_url;
    if (!dataUrl) {
      throw new Error(`Peer '${peerId}' does not expose a data_url`);
    }

    const resolvedDataUrl = this.resolveUrl(dataUrl);
    const resolvedManifestForCheck = this.resolveUrl(peer.manifest_url);
    if (!this.isSameOriginPair(resolvedManifestForCheck, resolvedDataUrl)) {
      throw new PeerSecurityError(`Peer '${peerId}' data_url origin must match manifest origin`);
    }
    const dataRes = await fetchBoundedText(resolvedDataUrl, this.fetchImpl);
    if (!dataRes.ok) {
      throw new Error(`Peer '${peerId}' capability fetch failed (${dataRes.detail})`);
    }
    const rawData = JSON.parse(dataRes.text) as Record<string, unknown>;

    if (peerId === 'swiftship_logistics' && capability === 'get_shipping_quotes') {
      const totalWeightGrams =
        typeof sanitized['totalWeightGrams'] === 'number' && Number.isFinite(sanitized['totalWeightGrams'])
          ? Math.max(0, sanitized['totalWeightGrams'])
          : 0;
      const rates = Array.isArray(rawData['rates']) ? (rawData['rates'] as SwiftShipRate[]) : [];
      const provider =
        typeof rawData['provider'] === 'string' && rawData['provider'].trim().length > 0
          ? rawData['provider']
          : 'SwiftShip Carbon Logistics';
      const quotes = computeSwiftShipRates(provider, rates, totalWeightGrams);
      return { peerId, capability, verification, firewallReport, data: quotes };
    }

    if (peerId === 'veritrust_reviews' && capability === 'get_reliability_scores') {
      const scoresObj = (rawData['scores'] ?? {}) as Record<string, PeerReliabilityScore>;
      const requestedIds = Array.isArray(sanitized['productIds'])
        ? sanitized['productIds'].filter((id): id is string => typeof id === 'string')
        : Object.keys(scoresObj);
      const filtered: Record<string, PeerReliabilityScore> = {};
      for (const id of requestedIds) {
        if (Object.hasOwn(scoresObj, id)) {
          const score = scoresObj[id];
          if (score) filtered[id] = score;
        }
      }
      return { peerId, capability, verification, firewallReport, data: filtered };
    }

    return { peerId, capability, verification, firewallReport, data: rawData };
  }
}
