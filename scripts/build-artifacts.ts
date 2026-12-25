import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { compileNeuroSanNetwork } from '../src/compiler/neuro-san';
import {
  exportPublicJwk,
  generateEd25519KeyPair,
  signManifestWithEntry,
  verifySignedManifest,
  type PrivateEd25519Jwk,
} from '../src/crypto/jws';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = resolve(ROOT, 'public');
const ISSUED_AT = '2026-12-20T00:00:00Z';
const VALID_UNTIL = '2027-12-20T00:00:00Z';

function loadEnvLocal(): void {
  const envPath = resolve(ROOT, '.env.local');
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function resolveSiteOrigin(): { origin: string; host: string } {
  const explicit = process.env['AGENTIFY_SITE_ORIGIN']?.trim();
  const vercelProd = process.env['VERCEL_PROJECT_PRODUCTION_URL']?.trim();
  const vercelUrl = process.env['VERCEL_URL']?.trim();
  const raw = explicit
    ? explicit
    : vercelProd
      ? `https://${vercelProd.replace(/^https?:\/\//i, '').replace(/\/+$/g, '')}`
      : vercelUrl
        ? `https://${vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/g, '')}`
        : 'https://agentifystore.example';
  const parsed = new URL(raw);
  const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error(`Invalid site origin protocol '${parsed.protocol}'; HTTPS is required (or HTTP for localhost)`);
  }
  return { origin: parsed.origin, host: parsed.hostname };
}

loadEnvLocal();
const { origin: SITE_ORIGIN, host: SITE_HOST } = resolveSiteOrigin();

function writeText(relativePath: string, content: string): void {
  const fullPath = resolve(PUBLIC_DIR, relativePath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf-8');
}

function writeJson(relativePath: string, value: unknown): string {
  const json = JSON.stringify(value, null, 2) + '\n';
  writeText(relativePath, json);
  return json;
}

function parsePrivateJwk(raw: unknown, label: string): PrivateEd25519Jwk {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error(`${label} is not an object`);
  }
  const rec = raw as Record<string, unknown>;
  if (
    rec['kty'] !== 'OKP' ||
    rec['crv'] !== 'Ed25519' ||
    typeof rec['x'] !== 'string' ||
    typeof rec['d'] !== 'string' ||
    typeof rec['kid'] !== 'string'
  ) {
    throw new Error(`${label} is missing required Ed25519 private JWK fields`);
  }
  return {
    kty: 'OKP',
    crv: 'Ed25519',
    x: rec['x'],
    d: rec['d'],
    kid: rec['kid'],
    use: 'sig',
    alg: 'EdDSA',
  };
}

async function loadSigningKeys(): Promise<{
  storeKey: PrivateEd25519Jwk;
  swiftShipKey: PrivateEd25519Jwk;
  veriTrustKey: PrivateEd25519Jwk;
}> {
  const envKey = process.env['AGENTIFY_SIGNING_JWK'];
  const storeKeyPath = resolve(import.meta.dirname, 'demo-signing-key.jwk.json');
  const peerKeysPath = resolve(import.meta.dirname, 'demo-peer-keys.jwk.json');

  let storeKey: PrivateEd25519Jwk;
  if (envKey) {
    storeKey = parsePrivateJwk(JSON.parse(envKey), 'AGENTIFY_SIGNING_JWK');
  } else if (existsSync(storeKeyPath)) {
    const file = JSON.parse(readFileSync(storeKeyPath, 'utf-8')) as { jwk?: unknown };
    storeKey = parsePrivateJwk(file.jwk, storeKeyPath);
  } else {
    storeKey = (await generateEd25519KeyPair('agentifystore-demo-2026-12')).privateJwk;
    writeFileSync(
      storeKeyPath,
      JSON.stringify(
        {
          warning: 'DEMO ONLY — non-production Ed25519 key for reproducible Open Agentic Web manifest signing. Override via AGENTIFY_SIGNING_JWK in production.',
          jwk: storeKey,
        },
        null,
        2,
      ) + '\n',
      'utf-8',
    );
  }

  let swiftShipKey: PrivateEd25519Jwk;
  let veriTrustKey: PrivateEd25519Jwk;
  if (existsSync(peerKeysPath)) {
    const peers = JSON.parse(readFileSync(peerKeysPath, 'utf-8')) as Record<string, unknown>;
    swiftShipKey = parsePrivateJwk(peers['swiftship_logistics'], 'swiftship_logistics');
    veriTrustKey = parsePrivateJwk(peers['veritrust_reviews'], 'veritrust_reviews');
  } else {
    swiftShipKey = (await generateEd25519KeyPair('swiftship-demo-2026-12')).privateJwk;
    veriTrustKey = (await generateEd25519KeyPair('veritrust-demo-2026-12')).privateJwk;
    writeFileSync(
      peerKeysPath,
      JSON.stringify(
        {
          warning: 'DEMO ONLY — non-production peer signing keys for self-hosted /peers/* federation demos.',
          swiftship_logistics: swiftShipKey,
          veritrust_reviews: veriTrustKey,
        },
        null,
        2,
      ) + '\n',
      'utf-8',
    );
  }

  return { storeKey, swiftShipKey, veriTrustKey };
}

function assertNoPrivateKeyLeak(label: string, jsonText: string): void {
  const parsed: unknown = JSON.parse(jsonText);
  const stack: unknown[] = [parsed];
  while (stack.length > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      stack.push(...node);
    } else if (typeof node === 'object' && node !== null) {
      for (const [k, v] of Object.entries(node)) {
        if (k === 'd' && typeof v === 'string' && v.length >= 32) {
          throw new Error(`SECURITY FAILURE: private JWK scalar 'd' leaked into ${label}`);
        }
        stack.push(v);
      }
    }
  }
}

async function verifyAndWrite(
  relativePath: string,
  doc: Record<string, unknown>,
  key: PrivateEd25519Jwk,
): Promise<Record<string, unknown>> {
  const signed = await signManifestWithEntry(doc, key, ISSUED_AT);
  const jwks = { keys: [exportPublicJwk(key)] };
  const result = await verifySignedManifest(signed, jwks);
  if (!result.ok) {
    throw new Error(`Self-verification failed for ${relativePath}: ${result.reason ?? 'unknown'}`);
  }
  const json = writeJson(relativePath, signed);
  assertNoPrivateKeyLeak(relativePath, json);
  return signed;
}

async function main(): Promise<void> {
  const hoconSource = readFileSync(resolve(ROOT, 'networks/agentify_store.hocon'), 'utf-8');
  const catalogRaw = JSON.parse(readFileSync(resolve(ROOT, 'shared/catalog.json'), 'utf-8')) as {
    products: Array<{ id: string; sku: string; category: string; priceCents: number; weightGrams: number }>;
  };

  const network = compileNeuroSanNetwork(hoconSource);
  const { storeKey, swiftShipKey, veriTrustKey } = await loadSigningKeys();

  const storeJwks = { keys: [exportPublicJwk(storeKey)] };
  const swiftShipJwks = { keys: [exportPublicJwk(swiftShipKey)] };
  const veriTrustJwks = { keys: [exportPublicJwk(veriTrustKey)] };

  writeText('networks/agentify_store.hocon', hoconSource);
  writeJson('networks/agentify_store.network.json', network);
  assertNoPrivateKeyLeak('.well-known/jwks.json', writeJson('.well-known/jwks.json', storeJwks));
  assertNoPrivateKeyLeak('peers/swiftship-logistics/jwks.json', writeJson('peers/swiftship-logistics/jwks.json', swiftShipJwks));
  assertNoPrivateKeyLeak('peers/veritrust-reviews/jwks.json', writeJson('peers/veritrust-reviews/jwks.json', veriTrustJwks));

  const oawManifestUnsigned = {
    schema_version: '0.3',
    awp_version: '0.3',
    name: network.displayName,
    description: network.description,
    version: network.version,
    publisher: {
      name: 'AgentifyStore',
      origin: SITE_ORIGIN,
      did: `did:web:${SITE_HOST}`,
    },
    front_agent: network.frontAgent,
    network_definition: '/networks/agentify_store.network.json',
    hocon_source: '/networks/agentify_store.hocon',
    runtime_url: '/runtime.js',
    links_url: '/links.json',
    jwks_url: '/.well-known/jwks.json',
    inference_policy: {
      mode: 'hybrid_browser_native',
      router: 'mozilla-otari',
      default_base_url: network.llmConfig.baseUrl,
      chat_completions_path: '/v1/chat/completions',
      byok_allowed: network.llmConfig.byokAllowed,
      deterministic_fastpath: true,
    },
    capabilities: {
      streaming: false,
      webmcp_document_context: true,
      ap2_mandates: true,
      ucp_version: '2026-08-25',
      a2a_card: '/.well-known/agent-card.json',
      tools: network.codedTools,
    },
    guardrails: {
      require_human_approval_for: network.guardrails.requireHumanApprovalFor,
      sly_data_private_keys: network.guardrails.slyDataPrivateKeys,
      deny_origins: network.guardrails.denyOrigins,
      max_negotiation_rounds: network.guardrails.maxNegotiationRounds,
      allow_below_floor_pricing: network.guardrails.allowBelowFloorPricing,
      prompt_injection_defense: network.guardrails.promptInjectionDefense,
    },
    discovery_refs: {
      agent_card: '/.well-known/agent-card.json',
      ucp: '/.well-known/ucp',
      ai_catalog: '/.well-known/ai-catalog.json',
      ard: '/.well-known/ard.json',
      agent_facts: '/.well-known/agentfacts.json',
    },
  };

  const signedOaw = await signManifestWithEntry(oawManifestUnsigned, storeKey, ISSUED_AT);
  const oawCheck = await verifySignedManifest(signedOaw, storeJwks);
  if (!oawCheck.ok) {
    throw new Error(`OAW manifest self-verification failed: ${oawCheck.reason ?? 'unknown'}`);
  }
  const oawJson = JSON.stringify(signedOaw, null, 2) + '\n';
  writeText('agent-manifest.json', oawJson);
  writeText('.well-known/agent-manifest.json', oawJson);
  assertNoPrivateKeyLeak('agent-manifest.json', oawJson);

  const swiftShipNetwork = {
    networkId: 'swiftship_logistics',
    displayName: 'SwiftShip Carbon Logistics',
    version: '1.0.0',
    frontAgent: 'shipping_quoter',
    tools: ['get_shipping_quotes'],
  };
  writeJson('peers/swiftship-logistics/network.json', swiftShipNetwork);
  writeJson('peers/swiftship-logistics/data.json', {
    provider: 'SwiftShip Carbon Logistics',
    rates: [
      { id: 'eco_ground', label: 'Eco Ground (Carbon Neutral)', etaDays: 4, baseCents: 600, perKgCents: 250, carbonGrams: 180 },
      { id: 'priority_air', label: 'Priority Express Air', etaDays: 2, baseCents: 1800, perKgCents: 500, carbonGrams: 920 },
      { id: 'local_locker', label: 'Smart Locker Pickup', etaDays: 3, baseCents: 0, perKgCents: 0, carbonGrams: 65 },
    ],
  });
  await verifyAndWrite(
    'peers/swiftship-logistics/agent-manifest.json',
    {
      schema_version: '0.3',
      name: 'SwiftShip Carbon Logistics',
      description: 'Peer agent network providing weight-based shipping quotes and carbon footprints.',
      front_agent: 'shipping_quoter',
      network_definition: '/peers/swiftship-logistics/network.json',
      data_endpoint: '/peers/swiftship-logistics/data.json',
      jwks_url: '/peers/swiftship-logistics/jwks.json',
      capabilities: { tools: ['get_shipping_quotes'] },
      guardrails: { sly_data_private_keys: ['paymentToken', 'otariApiKey', 'customerEmail'] },
    },
    swiftShipKey,
  );

  const veriTrustNetwork = {
    networkId: 'veritrust_reviews',
    displayName: 'VeriTrust Hardware Reliability',
    version: '1.0.0',
    frontAgent: 'reliability_oracle',
    tools: ['get_reliability_scores'],
  };
  writeJson('peers/veritrust-reviews/network.json', veriTrustNetwork);
  const scoreMap: Record<string, { score: number; sampleCount: number; warrantyClaimRatePct: number; badge: string }> = {};
  catalogRaw.products.forEach((product, idx) => {
    const score = Number((4.5 + ((idx * 7) % 5) * 0.1).toFixed(1));
    scoreMap[product.id] = {
      score: Math.min(score, 4.9),
      sampleCount: 42 + ((idx * 19) % 140),
      warrantyClaimRatePct: Number((0.4 + (idx % 4) * 0.2).toFixed(1)),
      badge: idx % 3 === 0 ? 'Lab Verified' : 'Field Tested',
    };
  });
  writeJson('peers/veritrust-reviews/data.json', {
    provider: 'VeriTrust Hardware Reliability',
    updatedAt: ISSUED_AT,
    scores: scoreMap,
  });
  await verifyAndWrite(
    'peers/veritrust-reviews/agent-manifest.json',
    {
      schema_version: '0.3',
      name: 'VeriTrust Hardware Reliability',
      description: 'Peer agent network returning independent hardware reliability scores and warranty metrics.',
      front_agent: 'reliability_oracle',
      network_definition: '/peers/veritrust-reviews/network.json',
      data_endpoint: '/peers/veritrust-reviews/data.json',
      jwks_url: '/peers/veritrust-reviews/jwks.json',
      capabilities: { tools: ['get_reliability_scores'] },
      guardrails: { sly_data_private_keys: ['paymentToken', 'otariApiKey', 'shippingAddress'] },
    },
    veriTrustKey,
  );

  await verifyAndWrite(
    'links.json',
    {
      schema_version: '0.3',
      updated_at: ISSUED_AT,
      default_consent_required: true,
      sly_data_stripping: true,
      peers: [
        {
          id: 'swiftship_logistics',
          name: 'SwiftShip Carbon Logistics',
          description: 'Computes live shipping options and carbon estimates strictly from total cart weight in grams.',
          manifest_url: '/peers/swiftship-logistics/agent-manifest.json',
          jwks_url: '/peers/swiftship-logistics/jwks.json',
          data_url: '/peers/swiftship-logistics/data.json',
          origin: 'same-origin',
          requested_scopes: ['shipping:quote', 'cart:weight_grams'],
          capabilities: ['get_shipping_quotes'],
          trust_level: 'signed_demo_peer',
        },
        {
          id: 'veritrust_reviews',
          name: 'VeriTrust Hardware Reliability',
          description: 'Returns independent reliability ratings and warranty claim rates keyed strictly by product ID.',
          manifest_url: '/peers/veritrust-reviews/agent-manifest.json',
          jwks_url: '/peers/veritrust-reviews/jwks.json',
          data_url: '/peers/veritrust-reviews/data.json',
          origin: 'same-origin',
          requested_scopes: ['catalog:read_ids', 'reviews:reliability'],
          capabilities: ['get_reliability_scores'],
          trust_level: 'signed_demo_peer',
        },
      ],
    },
    storeKey,
  );

  await verifyAndWrite(
    '.well-known/agent-card.json',
    {
      name: 'AgentifyStore Concierge',
      description: 'Browser-native Open Agentic Web storefront supporting catalog search, floor-protected negotiation, peer federation, and AP2 human-approved checkout.',
      version: '1.0.0',
      provider: {
        organization: 'AgentifyStore Open Reference',
        url: SITE_ORIGIN,
      },
      defaultInputModes: ['application/json', 'text/plain'],
      defaultOutputModes: ['application/json', 'text/plain'],
      supportedInterfaces: [
        {
          url: `${SITE_ORIGIN}/agent-manifest.json`,
          protocolBinding: 'HTTP+JSON',
          protocolVersion: '1.0',
        },
        {
          url: `${SITE_ORIGIN}/mcp`,
          protocolBinding: 'JSONRPC',
          protocolVersion: '1.0',
        },
      ],
      capabilities: {
        streaming: false,
        pushNotifications: false,
        stateTransitionHistory: true,
        extensions: [
          {
            uri: 'https://fidoalliance.org/specs/ap2/v1',
            description: 'Requires ECDSA P-256 signed CheckoutMandateSdJwt and PaymentMandateSdJwt before order finalization.',
            required: true,
          },
          {
            uri: 'https://ucp.dev/specs/shopping/2026-08-25',
            description: 'Universal Commerce Protocol catalog, discount, fulfillment, and checkout contract.',
            required: false,
          },
        ],
      },
      skills: [
        { id: 'search_catalog', name: 'Search Catalog', description: 'Deterministic search, filter, and comparison over hardware catalog.', tags: ['commerce', 'catalog'] },
        { id: 'negotiate_cart', name: 'Negotiate Cart', description: 'Floor-margin-enforced multi-round bundle discount negotiation.', tags: ['commerce', 'negotiation'] },
        { id: 'peer_federation', name: 'Federate Peers', description: 'Query consented shipping and review peers with sly_data stripped.', tags: ['federation', 'privacy'] },
        { id: 'ap2_checkout', name: 'AP2 Checkout Gate', description: 'Prepare JCS checkout quote and verify human-signed AP2 mandates.', tags: ['checkout', 'ap2', 'security'] },
      ],
      securitySchemes: {
        otariVirtualKey: {
          type: 'http',
          scheme: 'bearer',
          description: 'Optional client-local Mozilla Otari virtual key (otari-mk-...) stored in browser only.',
        },
      },
      jwksUri: '/.well-known/jwks.json',
    },
    storeKey,
  );

  await verifyAndWrite(
    '.well-known/ucp',
    {
      ucp: {
        version: '2026-08-25',
        services: {
          'dev.ucp.shopping': [
            {
              version: '2026-08-25',
              spec: 'https://ucp.dev/specs/shopping',
              transport: 'embedded',
              endpoint: '/runtime.js',
              schema: '/agent-manifest.json',
            },
            {
              version: '2026-08-25',
              spec: 'https://ucp.dev/specs/shopping/mcp',
              transport: 'mcp',
              endpoint: 'stdio://server.mcp_server',
              schema: 'https://ucp.dev/services/shopping/mcp.openrpc.json',
            },
          ],
        },
        capabilities: {
          'dev.ucp.shopping.catalog': [
            {
              version: '2026-08-25',
              spec: 'https://ucp.dev/specs/shopping/catalog',
              schema: 'https://ucp.dev/schemas/shopping/catalog.json',
            },
          ],
          'dev.ucp.shopping.checkout': [
            {
              version: '2026-08-25',
              spec: 'https://ucp.dev/specs/shopping/checkout',
              schema: 'https://ucp.dev/schemas/shopping/checkout.json',
            },
          ],
          'dev.ucp.shopping.discount': [
            {
              version: '2026-08-25',
              spec: 'https://ucp.dev/specs/shopping/discount',
              schema: 'https://ucp.dev/schemas/shopping/discount.json',
              extends: 'dev.ucp.shopping.checkout',
            },
          ],
          'dev.ucp.shopping.fulfillment': [
            {
              version: '2026-08-25',
              spec: 'https://ucp.dev/specs/shopping/fulfillment',
              schema: 'https://ucp.dev/schemas/shopping/fulfillment.json',
              extends: 'dev.ucp.shopping.checkout',
            },
          ],
          'dev.ucp.ap2_mandate': [
            {
              version: '2026-08-25',
              spec: 'https://ucp.dev/specs/shopping/ap2_mandate',
              schema: 'https://ucp.dev/schemas/shopping/ap2_mandate.json',
              extends: 'dev.ucp.shopping.checkout',
            },
          ],
        },
        payment_handlers: {
          'org.fidoalliance.ap2': [
            {
              id: 'ap2_browser_demo_signer',
              version: '2026-08-25',
              spec: 'https://fidoalliance.org/specs/ap2/v1',
              config: {
                type: 'ap2.sd-jwt.es256',
                requires_human_presence: true,
              },
            },
          ],
        },
      },
      keys: [exportPublicJwk(storeKey)],
    },
    storeKey,
  );

  await verifyAndWrite(
    '.well-known/ai-catalog.json',
    {
      $schema: 'https://ai-catalog.io/schemas/v1/ai-catalog.json',
      version: '1.0',
      publisher: {
        name: 'AgentifyStore',
        domain: SITE_HOST,
        did: `did:web:${SITE_HOST}`,
        nanda_handle: 'urn:nanda:agentifystore:concierge',
      },
      resources: [
        {
          resource_id: 'urn:nanda:agentifystore:concierge',
          type: 'agent-card',
          name: 'AgentifyStore Concierge',
          description: 'Primary browser-native Neuro SAN storefront concierge.',
          endpoint: '/agent-manifest.json',
          ard_enabled: true,
          capabilities: {
            modalities: ['text', 'structured-json'],
            protocols: ['oaw-0.3', 'a2a-1.0', 'ucp-2026-08-25', 'mcp', 'webmcp'],
          },
          agent_facts_ref: '/.well-known/agentfacts.json',
          card_ref: '/.well-known/agent-card.json',
        },
        {
          resource_id: 'urn:nanda:agentifystore:peer:swiftship',
          type: 'peer-network',
          name: 'SwiftShip Carbon Logistics',
          description: 'Signed peer shipping rate and carbon estimator.',
          endpoint: '/peers/swiftship-logistics/agent-manifest.json',
          ard_enabled: true,
          capabilities: { modalities: ['structured-json'], protocols: ['oaw-0.3'] },
        },
        {
          resource_id: 'urn:nanda:agentifystore:peer:veritrust',
          type: 'peer-network',
          name: 'VeriTrust Hardware Reliability',
          description: 'Signed peer hardware reliability ratings provider.',
          endpoint: '/peers/veritrust-reviews/agent-manifest.json',
          ard_enabled: true,
          capabilities: { modalities: ['structured-json'], protocols: ['oaw-0.3'] },
        },
      ],
    },
    storeKey,
  );

  await verifyAndWrite(
    '.well-known/ard.json',
    {
      ard_version: '1.0',
      catalog_ref: '/.well-known/ai-catalog.json',
      nanda_switchboard: {
        handle: 'urn:nanda:agentifystore:concierge',
        resolution_mode: 'static_well_known',
      },
      query_capabilities: ['filter_by_protocol', 'filter_by_capability', 'verify_jws_signature'],
      indexed_resources: [
        { id: 'urn:nanda:agentifystore:concierge', protocols: ['oaw-0.3', 'a2a-1.0', 'ucp-2026-08-25', 'webmcp', 'mcp'] },
        { id: 'urn:nanda:agentifystore:peer:swiftship', protocols: ['oaw-0.3'] },
        { id: 'urn:nanda:agentifystore:peer:veritrust', protocols: ['oaw-0.3'] },
      ],
    },
    storeKey,
  );

  await verifyAndWrite(
    '.well-known/agentfacts.json',
    {
      $schema: 'https://agentfacts.org/schemas/v1/agentfacts-core-v1.json',
      core_identity: {
        agent_id: 'urn:nanda:agentifystore:concierge',
        agent_name: 'AgentifyStore Concierge',
        agent_framework: 'Cognizant Neuro SAN (Browser ESM + Python CodedTool parity)',
        version: '1.0.0',
        created_timestamp: ISSUED_AT,
      },
      baseline_model: {
        model_provider: 'Mozilla Otari (BYOK / Optional) + Deterministic Local Fast-Path',
        model_name: network.llmConfig.modelName,
        safety_evaluations_passed: true,
      },
      classification: {
        agent_type: 'ecommerce_concierge_network',
        operational_level: 'human_in_the_loop_checkout',
      },
      capabilities: {
        supported_modalities: ['text', 'structured-json'],
        tools_supported: network.codedTools,
        catalog_sku_count: catalogRaw.products.length,
      },
      authentication_permissions: {
        auth_type: 'optional_bearer_otari_virtual_key_plus_ap2_es256_mandate',
        scopes_required: ['catalog:read', 'cart:write_local', 'checkout:ap2_user_signed'],
      },
      privacy_boundary: {
        sly_data_isolation: true,
        redacted_keys: network.guardrails.slyDataPrivateKeys,
        peer_consent_required: true,
      },
      compliance_regulatory: {
        eu_ai_act_risk_tier: 'limited_transparency',
        human_oversight_gate: true,
        prompt_injection_defense: network.guardrails.promptInjectionDefense,
      },
      performance_reputation: {
        deterministic_fastpath_enabled: true,
        target_fastpath_latency_ms: 5,
      },
      supply_chain: {
        network_source: '/networks/agentify_store.hocon',
        jwks_url: '/.well-known/jwks.json',
        license: 'MIT',
      },
      verification: {
        issuer: `did:web:${SITE_HOST}`,
        kid: storeKey.kid,
        valid_until: VALID_UNTIL,
        algorithm: 'EdDSA (Ed25519 + RFC 8785 JCS)',
      },
    },
    storeKey,
  );

  process.stdout.write('Built and Ed25519 self-verified all Open Agentic Web artifacts in public/.\n');
}

void main();
