import { containsPrivateKeyScalar, isPlainObject, verifySignedManifest, type JwksDocument } from '../crypto/jws';
import { fetchBoundedText, validateHttpOrigin } from './url-safety';

export type ConformanceStatus = 'pass' | 'fail' | 'info';

export interface ConformanceCheckItem {
  readonly id: string;
  readonly stageOneRequired: boolean;
  readonly label: string;
  readonly status: ConformanceStatus;
  readonly detail: string;
}

export interface OawConformanceReport {
  readonly origin: string;
  readonly checkedAt: string;
  readonly scorePct: number;
  readonly passedCount: number;
  readonly totalCount: number;
  readonly stageOnePass: boolean;
  readonly checks: readonly ConformanceCheckItem[];
}

export interface AuditOptions {
  readonly allowLocalhost?: boolean;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'typeof',
  'void',
  'delete',
  'in',
  'instanceof',
  'new',
  'yield',
  'await',
  'of',
  'else',
]);

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

function containsDynamicImport(source: string): boolean {
  const len = source.length;
  let i = 0;
  let prevToken = '';
  let canStartRegex = true;
  const templateBraceDepths: number[] = [];

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      prevToken = quote;
      canStartRegex = false;
      continue;
    }
    if (ch === '`') {
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          templateBraceDepths.push(0);
          i += 2;
          prevToken = '${';
          canStartRegex = true;
          break;
        }
        if (source[i] === '`') {
          i += 1;
          prevToken = '`';
          canStartRegex = false;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '}' && templateBraceDepths.length > 0) {
      const top = templateBraceDepths[templateBraceDepths.length - 1]!;
      if (top === 0) {
        templateBraceDepths.pop();
        i += 1;
        while (i < len) {
          if (source[i] === '\\') {
            i += 2;
            continue;
          }
          if (source[i] === '$' && source[i + 1] === '{') {
            templateBraceDepths.push(0);
            i += 2;
            prevToken = '${';
            canStartRegex = true;
            break;
          }
          if (source[i] === '`') {
            i += 1;
            prevToken = '`';
            canStartRegex = false;
            break;
          }
          i += 1;
        }
        continue;
      }
      templateBraceDepths[templateBraceDepths.length - 1] = top - 1;
    } else if (ch === '{' && templateBraceDepths.length > 0) {
      templateBraceDepths[templateBraceDepths.length - 1]! += 1;
    }
    if (ch === '/' && canStartRegex) {
      i += 1;
      let inClass = false;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '[') inClass = true;
        else if (source[i] === ']') inClass = false;
        else if (source[i] === '/' && !inClass) {
          i += 1;
          while (i < len && /[a-z]/i.test(source[i]!)) i += 1;
          break;
        } else if (source[i] === '\n') {
          break;
        }
        i += 1;
      }
      prevToken = '/';
      canStartRegex = false;
      continue;
    }
    if (isIdentChar(ch)) {
      const start = i;
      i += 1;
      while (i < len && isIdentChar(source[i]!)) i += 1;
      const ident = source.slice(start, i);
      if (ident === 'import' && prevToken !== '.') {
        let j = i;
        while (j < len) {
          const jc = source[j]!;
          const jn = source[j + 1];
          if (jc === ' ' || jc === '\t' || jc === '\r' || jc === '\n') {
            j += 1;
          } else if (jc === '/' && jn === '/') {
            j += 2;
            while (j < len && source[j] !== '\n') j += 1;
          } else if (jc === '/' && jn === '*') {
            j += 2;
            while (j < len && !(source[j] === '*' && source[j + 1] === '/')) j += 1;
            j += 2;
          } else {
            break;
          }
        }
        if (source[j] === '(') return true;
      }
      prevToken = ident;
      canStartRegex = REGEX_PRECEDING_KEYWORDS.has(ident);
      continue;
    }
    prevToken = ch;
    canStartRegex = '(,=:[!&|?;{}+-*%^~<>'.includes(ch);
    i += 1;
  }
  return false;
}

function validateAuditOrigin(originBase: string, allowLocalhost: boolean): string {
  const trimmed = originBase.trim().replace(/\/+$/g, '');
  if (trimmed === '') return '';
  const validated = validateHttpOrigin(trimmed, {
    allowLocalhost,
    label: 'audit origin',
  });
  const parsed = new URL(validated);
  return parsed.origin + parsed.pathname.replace(/\/+$/g, '');
}

function resolveSameOriginResource(base: string, rawPath: string): string {
  if (rawPath.includes('\\') || rawPath.startsWith('//')) {
    throw new Error('Manifest resource path must not contain backslashes or protocol-relative prefix');
  }
  if (!base) {
    if (/^\/(?!\/)/.test(rawPath)) return rawPath;
    throw new Error('Cross-origin manifest resource rejected on same-origin audit');
  }
  const baseUrl = new URL(base + '/');
  const resolved = /^\/(?!\/)/.test(rawPath)
    ? new URL(`${base}${rawPath}`)
    : new URL(rawPath, baseUrl);
  if (resolved.origin !== baseUrl.origin) {
    throw new Error(`Manifest resource origin '${resolved.origin}' must match '${baseUrl.origin}'`);
  }
  if (resolved.username || resolved.password) {
    throw new Error('Manifest resource URL must not contain credentials');
  }
  return resolved.toString();
}

const fetchTextSafe = fetchBoundedText;

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && item.trim().length > 0);
}

export async function auditAgenticSite(
  originBase: string,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  options: AuditOptions = {},
): Promise<OawConformanceReport> {
  const defaultLocalhost =
    typeof window !== 'undefined' && window.location?.protocol !== 'https:';
  const allowLocalhost = options.allowLocalhost ?? defaultLocalhost;
  const base = validateAuditOrigin(originBase, allowLocalhost);
  const urlFor = (path: string) => (base ? `${base}${path}` : path);
  const checks: ConformanceCheckItem[] = [];

  const [
    rootManifestRes,
    wellKnownManifestRes,
    jwksRes,
    linksRes,
    runtimeRes,
    agentCardRes,
    ucpRes,
    aiCatalogRes,
    ardRes,
    agentFactsRes,
  ] = await Promise.all([
    fetchTextSafe(urlFor('/agent-manifest.json'), fetchImpl),
    fetchTextSafe(urlFor('/.well-known/agent-manifest.json'), fetchImpl),
    fetchTextSafe(urlFor('/.well-known/jwks.json'), fetchImpl),
    fetchTextSafe(urlFor('/links.json'), fetchImpl),
    fetchTextSafe(urlFor('/runtime.js'), fetchImpl),
    fetchTextSafe(urlFor('/.well-known/agent-card.json'), fetchImpl),
    fetchTextSafe(urlFor('/.well-known/ucp'), fetchImpl),
    fetchTextSafe(urlFor('/.well-known/ai-catalog.json'), fetchImpl),
    fetchTextSafe(urlFor('/.well-known/ard.json'), fetchImpl),
    fetchTextSafe(urlFor('/.well-known/agentfacts.json'), fetchImpl),
  ]);

  const rootManifest = rootManifestRes.ok ? parseJsonObject(rootManifestRes.text) : null;
  const manifestValid = Boolean(
    rootManifest &&
      (rootManifest['awp_version'] === '0.3' || rootManifest['schema_version'] === '0.3') &&
      typeof rootManifest['front_agent'] === 'string' &&
      rootManifest['front_agent'].length > 0 &&
      !containsPrivateKeyScalar(rootManifest),
  );
  checks.push({
    id: 'oaw-manifest',
    stageOneRequired: true,
    label: 'OAW 0.3 /agent-manifest.json',
    status: manifestValid ? 'pass' : 'fail',
    detail: manifestValid
      ? `Profile 0.3 valid; front_agent=${String(rootManifest?.['front_agent'])}`
      : rootManifestRes.ok
        ? containsPrivateKeyScalar(rootManifest)
          ? 'Private key material detected in /agent-manifest.json'
          : 'Missing awp_version/schema_version "0.3" or front_agent'
        : rootManifestRes.detail,
  });

  const parityOk = Boolean(
    rootManifestRes.ok &&
      wellKnownManifestRes.ok &&
      rootManifestRes.text === wellKnownManifestRes.text,
  );
  checks.push({
    id: 'well-known-parity',
    stageOneRequired: false,
    label: 'Root & .well-known manifest parity',
    status: parityOk ? 'pass' : 'fail',
    detail: parityOk
      ? 'Byte-identical root and /.well-known/agent-manifest.json'
      : wellKnownManifestRes.ok
        ? 'Root and /.well-known/agent-manifest.json differ'
        : wellKnownManifestRes.detail,
  });

  const jwksObj = jwksRes.ok ? parseJsonObject(jwksRes.text) : null;
  const jwksHasKeys = Boolean(jwksObj && Array.isArray(jwksObj['keys']));
  const jwksHasPrivate = jwksObj ? containsPrivateKeyScalar(jwksObj) : false;
  const trustedJwks: JwksDocument | null =
    jwksObj && jwksHasKeys && !jwksHasPrivate ? { keys: jwksObj['keys'] as JwksDocument['keys'] } : null;

  const verifyWithCleanJwks = async (doc: Record<string, unknown> | null) => {
    if (!doc) return { ok: false, reason: 'Missing or invalid JSON document' };
    if (containsPrivateKeyScalar(doc)) return { ok: false, reason: 'Private key scalar detected in artifact' };
    if (!trustedJwks) {
      return {
        ok: false,
        reason: jwksHasPrivate ? 'Private scalar detected in JWKS' : jwksRes.ok ? 'Invalid JWKS' : jwksRes.detail,
      };
    }
    return verifySignedManifest(doc, trustedJwks);
  };

  const manifestSig = await verifyWithCleanJwks(rootManifest);
  checks.push({
    id: 'ed25519-provenance',
    stageOneRequired: false,
    label: 'Ed25519 JWS provenance & clean JWKS',
    status: manifestSig.ok ? 'pass' : 'fail',
    detail: manifestSig.ok
      ? `Verified ${manifestSig.alg ?? 'EdDSA'} (kid: ${manifestSig.kid ?? 'unknown'}); zero private keys`
      : manifestSig.reason ?? 'Signature verification failed',
  });

  const linksObj = linksRes.ok ? parseJsonObject(linksRes.text) : null;
  const linksSig = await verifyWithCleanJwks(linksObj);
  const linksOk = Boolean(
    linksObj &&
      linksSig.ok &&
      linksObj['default_consent_required'] === true &&
      linksObj['sly_data_stripping'] === true &&
      Array.isArray(linksObj['peers']),
  );
  checks.push({
    id: 'peer-links-policy',
    stageOneRequired: false,
    label: 'Signed /links.json with consent & sly_data policy',
    status: linksOk ? 'pass' : 'fail',
    detail: linksOk
      ? `${(linksObj?.['peers'] as unknown[]).length} peer(s); consent & sly_data stripping enabled`
      : linksRes.ok
        ? linksSig.reason ?? 'Missing default_consent_required or sly_data_stripping'
        : linksRes.detail,
  });

  const runtimeText = runtimeRes.ok ? runtimeRes.text : '';
  const hasBareImport = runtimeRes.ok
    ? /^\s*(?:import|export)\s*(?:[^'"]*from\s*)?['"][^./]/m.test(runtimeText)
    : true;
  const hasDynamicImport = runtimeRes.ok ? containsDynamicImport(runtimeText) : true;
  const hasPemKey = runtimeRes.ok
    ? /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:\\n|\r?\n)[A-Za-z0-9+/=]{16,}/.test(runtimeText)
    : true;
  const runtimeOk = runtimeRes.ok && runtimeText.length > 0 && !hasBareImport && !hasDynamicImport && !hasPemKey;
  checks.push({
    id: 'browser-runtime',
    stageOneRequired: true,
    label: 'Standalone ESM /runtime.js',
    status: runtimeOk ? 'pass' : 'fail',
    detail: runtimeOk
      ? `${runtimeText.length.toLocaleString('en-US')} bytes; zero bare or dynamic imports`
      : runtimeRes.ok
        ? hasPemKey
          ? 'Runtime bundle contains private key material'
          : hasDynamicImport
            ? 'Runtime bundle contains dynamic module import'
            : 'Runtime bundle contains bare static import'
        : runtimeRes.detail,
  });

  const netPath = typeof rootManifest?.['network_definition'] === 'string' ? rootManifest['network_definition'] : '';
  let networkOk = false;
  let networkDetail = 'Missing network_definition in manifest';
  if (netPath) {
    try {
      const netUrl = resolveSameOriginResource(base, netPath);
      const netRes = await fetchTextSafe(netUrl, fetchImpl);
      const netObj = netRes.ok ? parseJsonObject(netRes.text) : null;
      const nodes = Array.isArray(netObj?.['nodes']) ? netObj['nodes'] : [];
      const front = typeof rootManifest?.['front_agent'] === 'string' ? rootManifest['front_agent'] : '';
      const hasFront = nodes.some((n) => isPlainObject(n) && n['name'] === front);
      networkOk = Boolean(netObj && hasFront);
      networkDetail = networkOk
        ? `${nodes.length} node(s); front agent '${front}' reachable`
        : netRes.ok
          ? `Compiled graph missing front_agent '${front}'`
          : netRes.detail;
    } catch (error) {
      networkDetail = error instanceof Error ? error.message : 'Invalid network_definition URL';
    }
  }
  checks.push({
    id: 'compiled-network',
    stageOneRequired: true,
    label: 'Neuro SAN compiled network graph',
    status: networkOk ? 'pass' : 'fail',
    detail: networkDetail,
  });

  const guardrails = isPlainObject(rootManifest?.['guardrails']) ? rootManifest['guardrails'] : null;
  const approvalTools = guardrails?.['require_human_approval_for'];
  const slyKeys = guardrails?.['sly_data_private_keys'];
  const promptDefense = guardrails?.['prompt_injection_defense'] === true;
  const guardrailsOk =
    manifestSig.ok &&
    isNonEmptyStringArray(approvalTools) &&
    isNonEmptyStringArray(slyKeys) &&
    promptDefense;
  checks.push({
    id: 'safety-guardrails',
    stageOneRequired: false,
    label: 'Human gate, sly_data & prompt-injection guardrails',
    status: guardrailsOk ? 'pass' : 'fail',
    detail: guardrailsOk
      ? `${(approvalTools as string[]).length} approval-gated tool(s), ${(slyKeys as string[]).length} private key rule(s), injection defense ON`
      : 'Guardrails missing signature, non-empty approval tools/sly_data keys, or prompt_injection_defense',
  });

  const cardObj = agentCardRes.ok ? parseJsonObject(agentCardRes.text) : null;
  const cardSig = await verifyWithCleanJwks(cardObj);
  const interfaces = Array.isArray(cardObj?.['supportedInterfaces']) ? cardObj['supportedInterfaces'] : [];
  const skills = Array.isArray(cardObj?.['skills']) ? cardObj['skills'] : [];
  const cardOk = Boolean(
    cardObj &&
      cardSig.ok &&
      typeof cardObj['name'] === 'string' &&
      cardObj['name'].trim().length > 0 &&
      typeof cardObj['version'] === 'string' &&
      cardObj['version'].trim().length > 0 &&
      skills.length > 0 &&
      isNonEmptyStringArray(cardObj['defaultInputModes']) &&
      isNonEmptyStringArray(cardObj['defaultOutputModes']) &&
      interfaces.length > 0 &&
      interfaces.every(
        (iface) =>
          isPlainObject(iface) &&
          typeof iface['url'] === 'string' &&
          typeof iface['protocolBinding'] === 'string' &&
          typeof iface['protocolVersion'] === 'string',
      ),
  );
  checks.push({
    id: 'a2a-v1-card',
    stageOneRequired: false,
    label: 'A2A v1.0 /.well-known/agent-card.json',
    status: cardOk ? 'pass' : 'fail',
    detail: cardOk
      ? `${interfaces.length} conforming interface(s), ${skills.length} skill(s); Ed25519 verified`
      : agentCardRes.ok
        ? cardSig.reason ?? 'Missing A2A 1.0 name/version/skills/protocolBinding/modes'
        : agentCardRes.detail,
  });

  const ucpDoc = ucpRes.ok ? parseJsonObject(ucpRes.text) : null;
  const ucpSig = await verifyWithCleanJwks(ucpDoc);
  const ucp = isPlainObject(ucpDoc?.['ucp']) ? ucpDoc['ucp'] : null;
  const ucpServices = isPlainObject(ucp?.['services']) ? ucp['services'] : null;
  const ucpCaps = isPlainObject(ucp?.['capabilities']) ? ucp['capabilities'] : null;
  const ucpHandlers = isPlainObject(ucp?.['payment_handlers']) ? ucp['payment_handlers'] : null;
  const shoppingSvc = ucpServices && Array.isArray(ucpServices['dev.ucp.shopping']) ? ucpServices['dev.ucp.shopping'] : null;
  const ucpOk = Boolean(
    ucpDoc &&
      ucpSig.ok &&
      ucp?.['version'] === '2026-08-25' &&
      shoppingSvc &&
      shoppingSvc.length > 0 &&
      shoppingSvc.every((s) => isPlainObject(s) && typeof s['transport'] === 'string') &&
      ucpCaps &&
      Array.isArray(ucpCaps['dev.ucp.shopping.checkout']) &&
      ucpHandlers &&
      Object.values(ucpHandlers).every(Array.isArray),
  );
  checks.push({
    id: 'ucp-2026-08-25',
    stageOneRequired: false,
    label: 'UCP 2026-08-25 /.well-known/ucp',
    status: ucpOk ? 'pass' : 'fail',
    detail: ucpOk
      ? 'Name-keyed array registries with transport & AP2 handler; Ed25519 verified'
      : ucpRes.ok
        ? ucpSig.reason ?? 'Non-conforming UCP 2026-08-25 registry structure'
        : ucpRes.detail,
  });

  const aiCatalogObj = aiCatalogRes.ok ? parseJsonObject(aiCatalogRes.text) : null;
  const ardObj = ardRes.ok ? parseJsonObject(ardRes.text) : null;
  const catalogSig = await verifyWithCleanJwks(aiCatalogObj);
  const ardSig = await verifyWithCleanJwks(ardObj);
  const discoveryOk = Boolean(aiCatalogObj && ardObj && catalogSig.ok && ardSig.ok && ardObj['ard_version'] === '1.0');
  checks.push({
    id: 'nanda-ai-catalog-ard',
    stageOneRequired: false,
    label: 'NANDA AI Catalog & ARD 1.0',
    status: discoveryOk ? 'pass' : 'fail',
    detail: discoveryOk
      ? 'Signed ai-catalog.json and ard.json (v1.0) verified'
      : !aiCatalogRes.ok
        ? aiCatalogRes.detail
        : !ardRes.ok
          ? ardRes.detail
          : catalogSig.reason ?? ardSig.reason ?? 'Missing or unverified ai-catalog.json / ard.json',
  });

  const factsObj = agentFactsRes.ok ? parseJsonObject(agentFactsRes.text) : null;
  const factsSig = await verifyWithCleanJwks(factsObj);
  const factsOk = Boolean(
    factsObj &&
      factsSig.ok &&
      isPlainObject(factsObj['core_identity']) &&
      isPlainObject(factsObj['compliance_regulatory']) &&
      isPlainObject(factsObj['privacy_boundary']),
  );
  checks.push({
    id: 'agentfacts-kya',
    stageOneRequired: false,
    label: 'AgentFacts (KYA) /.well-known/agentfacts.json',
    status: factsOk ? 'pass' : 'fail',
    detail: factsOk
      ? 'Signed KYA metadata with identity, privacy & compliance sections'
      : agentFactsRes.ok
        ? factsSig.reason ?? 'Missing required AgentFacts fields'
        : agentFactsRes.detail,
  });

  const corsValue = rootManifestRes.ok ? rootManifestRes.headers.get('access-control-allow-origin') : null;
  const corsOk = corsValue === '*';
  const corsStatus: ConformanceStatus = corsOk ? 'pass' : base === '' && corsValue === null ? 'info' : 'fail';
  checks.push({
    id: 'cors-headers',
    stageOneRequired: false,
    label: 'CORS Access-Control-Allow-Origin',
    status: corsStatus,
    detail: corsOk
      ? 'Access-Control-Allow-Origin: * enabled on /agent-manifest.json'
      : corsStatus === 'info'
        ? 'Header absent in same-origin mock context (verify on deployed host)'
        : `Missing or unexpected Access-Control-Allow-Origin header: ${corsValue ?? 'absent'}`,
  });

  const passedCount = checks.filter((c) => c.status === 'pass').length;
  const scoredTotal = checks.filter((c) => c.status !== 'info').length;
  const stageOnePass = checks.filter((c) => c.stageOneRequired).every((c) => c.status === 'pass');
  const scorePct = scoredTotal === 0 ? 0 : Math.round((passedCount / scoredTotal) * 100);

  return {
    origin: base || 'same-origin',
    checkedAt: new Date().toISOString(),
    scorePct,
    passedCount,
    totalCount: scoredTotal,
    stageOnePass,
    checks,
  };
}
