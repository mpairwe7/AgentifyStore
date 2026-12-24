import { compileNeuroSanNetwork } from '../compiler/neuro-san';
import {
  containsPrivateKeyScalar,
  generateEd25519KeyPair,
  sha256Hex,
  signManifestWithEntry,
  verifySignedManifest,
} from '../crypto/jws';

export interface GeneratorProductInput {
  readonly name: string;
  readonly category: string;
  readonly priceCents: number;
  readonly minFloorCents: number;
}

export interface StoreKitInput {
  readonly storeName: string;
  readonly domain: string;
  readonly description: string;
  readonly maxDiscountPct: number;
  readonly currency: 'USD' | 'EUR' | 'GBP';
  readonly products: readonly GeneratorProductInput[];
}

export interface GeneratedStoreKit {
  readonly kid: string;
  readonly files: Readonly<Record<string, string>>;
  readonly embedSnippet: string;
  readonly compiledAgentCount: number;
  readonly compiledToolCount: number;
}

const VALID_CURRENCIES = new Set(['USD', 'EUR', 'GBP']);

function sanitizeSlug(input: string): string {
  const cleaned = input.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'agentic_store';
}

function normalizeDomainUrl(rawDomain: string): { origin: string; hostname: string } {
  const trimmed = rawDomain.trim();
  if (trimmed.includes('\\') || trimmed.startsWith('//')) {
    throw new Error('Store domain must not contain backslashes or protocol-relative prefix');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Store domain must be a clean origin without credentials, query, or fragment');
  }
  if (!/^[A-Za-z0-9.-]+$/.test(parsed.hostname)) {
    throw new Error('Store hostname contains invalid characters');
  }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('Store domain must use HTTPS (or localhost for local testing)');
  }
  return { origin: parsed.origin, hostname: parsed.hostname };
}

export async function generateAgenticStoreKit(input: StoreKitInput): Promise<GeneratedStoreKit> {
  if (typeof input.storeName !== 'string' || typeof input.description !== 'string' || typeof input.domain !== 'string') {
    throw new Error('Store name, domain, and description must be strings');
  }
  if (!VALID_CURRENCIES.has(input.currency)) {
    throw new Error(`Unsupported currency '${String(input.currency)}'`);
  }
  const storeName = input.storeName.trim().slice(0, 80);
  const description = input.description.trim().slice(0, 400);
  if (storeName.length < 2) throw new Error('Store name must be at least 2 characters');
  if (description.length < 8) throw new Error('Store description must be at least 8 characters');
  if (!Number.isFinite(input.maxDiscountPct) || input.maxDiscountPct < 0 || input.maxDiscountPct > 50) {
    throw new Error('Maximum discount percent must be between 0 and 50');
  }
  if (!Array.isArray(input.products) || input.products.length === 0) {
    throw new Error('Add at least one catalog product');
  }
  for (const product of input.products) {
    if (typeof product.name !== 'string' || !product.name.trim()) {
      throw new Error('Every product requires a name');
    }
    if (!Number.isInteger(product.priceCents) || product.priceCents <= 0) {
      throw new Error(`Product '${product.name}' requires a positive integer price in cents`);
    }
    if (
      !Number.isInteger(product.minFloorCents) ||
      product.minFloorCents <= 0 ||
      product.minFloorCents > product.priceCents
    ) {
      throw new Error(`Product '${product.name}' floor must be between 1 and ${product.priceCents} cents`);
    }
  }

  const { origin, hostname } = normalizeDomainUrl(input.domain);
  const slug = sanitizeSlug(storeName);
  const issuedAt = new Date().toISOString();
  const baseKid = `${slug}-oaw-${issuedAt.slice(0, 10)}`;
  const { publicJwk, privateJwk } = await generateEd25519KeyPair(baseKid);
  const thumb = (await sha256Hex(publicJwk.x)).slice(0, 8);
  const kid = `${baseKid}-${thumb}`;
  const keyedPublicJwk = { ...publicJwk, kid };
  const keyedPrivateJwk = { ...privateJwk, kid };

  const hoconObject = {
    metadata: {
      network_id: `${slug}_commerce`,
      display_name: `${storeName} Concierge`,
      description,
      version: '1.0.0',
      profile: 'oaw-0.3',
      front_agent: 'store_concierge',
      sample_queries: [
        `Browse ${storeName} catalog`,
        `Negotiate up to ${Math.round(input.maxDiscountPct)}% off my cart`,
        'Prepare AP2-signed checkout approval',
      ],
    },
    llm_config: {
      model_name: 'otari/auto-router',
      provider: 'mozilla-otari',
      base_url: 'https://api.otari.ai/api',
      fallback_models: ['gpt-4.1-mini', 'claude-3.5-haiku'],
      temperature: 0.2,
      max_tokens: 1024,
      byok_allowed: true,
    },
    guardrails: {
      require_human_approval_for: ['finalize_checkout'],
      sly_data_private_keys: ['otariApiKey', 'paymentToken', 'shippingAddress', 'customerEmail'],
      deny_origins: [],
      max_negotiation_rounds: 3,
      allow_below_floor_pricing: false,
      prompt_injection_defense: true,
    },
    tools: [
      {
        name: 'store_concierge',
        function: { description: `Front-facing Open Agentic Web concierge for ${storeName}.` },
        instructions: 'Route lookups to catalog_specialist, discounts to negotiation_agent, and checkout to checkout_guardian.',
        tools: ['catalog_specialist', 'negotiation_agent', 'checkout_guardian'],
      },
      {
        name: 'catalog_specialist',
        function: { description: `Searches ${storeName} products deterministically.` },
        tools: ['search_catalog'],
      },
      {
        name: 'negotiation_agent',
        function: { description: `Negotiates discounts up to ${Math.round(input.maxDiscountPct)}% without breaching floors.` },
        tools: ['evaluate_negotiation'],
      },
      {
        name: 'checkout_guardian',
        function: { description: 'Gates irreversible checkout on human-signed AP2 mandates.' },
        tools: ['finalize_checkout'],
      },
      {
        name: 'search_catalog',
        function: { description: 'Search storefront catalog items.' },
        parameters: { type: 'object', properties: { query: { type: 'string' } }, required: [] },
        class: 'server.coded_tools.store_tools.CatalogSearchTool',
        annotations: { readOnlyHint: true, requiresApproval: false },
      },
      {
        name: 'evaluate_negotiation',
        function: { description: 'Evaluate discount proposal against product floor margins.' },
        parameters: { type: 'object', properties: { requestedDiscountPct: { type: 'number' } }, required: [] },
        class: 'server.coded_tools.store_tools.NegotiationEvaluatorTool',
        annotations: { readOnlyHint: false, requiresApproval: false },
      },
      {
        name: 'finalize_checkout',
        function: { description: 'Complete checkout only after verifying AP2 human-signed mandates.' },
        parameters: { type: 'object', properties: { quoteHash: { type: 'string' } }, required: ['quoteHash'] },
        class: 'server.coded_tools.store_tools.CheckoutMandateVerifierTool',
        annotations: { readOnlyHint: false, requiresApproval: true },
      },
    ],
  };

  const hoconSource = JSON.stringify(hoconObject, null, 2) + '\n';
  const compiled = compileNeuroSanNetwork(hoconSource);
  const jwks = { keys: [keyedPublicJwk] };

  const oawManifest = await signManifestWithEntry(
    {
      schema_version: '0.3',
      awp_version: '0.3',
      name: compiled.displayName,
      description: compiled.description,
      version: compiled.version,
      publisher: { name: storeName, origin, did: `did:web:${hostname}` },
      front_agent: compiled.frontAgent,
      network_definition: '/networks/agentify_store.network.json',
      hocon_source: '/networks/agentify_store.hocon',
      runtime_url: '/runtime.js',
      links_url: '/links.json',
      jwks_url: '/.well-known/jwks.json',
      inference_policy: {
        mode: 'hybrid_browser_native',
        router: 'mozilla-otari',
        default_base_url: compiled.llmConfig.baseUrl,
        chat_completions_path: '/v1/chat/completions',
        byok_allowed: true,
        deterministic_fastpath: true,
      },
      guardrails: {
        require_human_approval_for: compiled.guardrails.requireHumanApprovalFor,
        sly_data_private_keys: compiled.guardrails.slyDataPrivateKeys,
        deny_origins: compiled.guardrails.denyOrigins,
        max_negotiation_rounds: compiled.guardrails.maxNegotiationRounds,
        allow_below_floor_pricing: compiled.guardrails.allowBelowFloorPricing,
        prompt_injection_defense: compiled.guardrails.promptInjectionDefense,
      },
      catalog_summary: {
        currency: input.currency,
        sku_count: input.products.length,
        max_discount_pct: Math.round(input.maxDiscountPct),
      },
    },
    keyedPrivateJwk,
    issuedAt,
  );

  const linksManifest = await signManifestWithEntry(
    {
      schema_version: '0.3',
      updated_at: issuedAt,
      default_consent_required: true,
      sly_data_stripping: true,
      peers: [],
    },
    keyedPrivateJwk,
    issuedAt,
  );

  const agentCard = await signManifestWithEntry(
    {
      name: compiled.displayName,
      description: compiled.description,
      version: compiled.version,
      provider: { organization: storeName, url: origin },
      defaultInputModes: ['application/json', 'text/plain'],
      defaultOutputModes: ['application/json', 'text/plain'],
      supportedInterfaces: [
        { url: `${origin}/agent-manifest.json`, protocolBinding: 'HTTP+JSON', protocolVersion: '1.0' },
      ],
      capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: true },
      skills: [
        { id: 'search_catalog', name: 'Search Catalog', description: 'Find store products.', tags: ['commerce'] },
        { id: 'negotiate_cart', name: 'Negotiate Cart', description: 'Floor-safe discounts.', tags: ['negotiation'] },
      ],
      jwksUri: '/.well-known/jwks.json',
    },
    keyedPrivateJwk,
    issuedAt,
  );

  const ucpManifest = await signManifestWithEntry(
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
          ],
        },
        capabilities: {
          'dev.ucp.shopping.catalog': [{ version: '2026-08-25', spec: 'https://ucp.dev/specs/shopping/catalog', schema: 'https://ucp.dev/schemas/shopping/catalog.json' }],
          'dev.ucp.shopping.checkout': [{ version: '2026-08-25', spec: 'https://ucp.dev/specs/shopping/checkout', schema: 'https://ucp.dev/schemas/shopping/checkout.json' }],
        },
        payment_handlers: {
          'org.fidoalliance.ap2': [{ id: 'ap2_browser_signer', version: '2026-08-25', spec: 'https://fidoalliance.org/specs/ap2/v1' }],
        },
      },
      keys: [keyedPublicJwk],
    },
    keyedPrivateJwk,
    issuedAt,
  );

  const checks = await Promise.all([
    verifySignedManifest(oawManifest, jwks),
    verifySignedManifest(linksManifest, jwks),
    verifySignedManifest(agentCard, jwks),
    verifySignedManifest(ucpManifest, jwks),
  ]);
  if (!checks.every((c) => c.ok)) {
    throw new Error('Generated store kit failed Ed25519 self-verification');
  }

  const oawJson = JSON.stringify(oawManifest, null, 2) + '\n';
  const files: Record<string, string> = {
    'networks/agentify_store.hocon': hoconSource,
    'networks/agentify_store.network.json': JSON.stringify(compiled, null, 2) + '\n',
    'agent-manifest.json': oawJson,
    '.well-known/agent-manifest.json': oawJson,
    'links.json': JSON.stringify(linksManifest, null, 2) + '\n',
    '.well-known/agent-card.json': JSON.stringify(agentCard, null, 2) + '\n',
    '.well-known/ucp': JSON.stringify(ucpManifest, null, 2) + '\n',
    '.well-known/jwks.json': JSON.stringify(jwks, null, 2) + '\n',
    'catalog-draft.json':
      JSON.stringify(
        {
          currency: input.currency,
          products: input.products.map((p, idx) => ({
            id: `prod_${sanitizeSlug(p.name)}_${idx + 1}`,
            name: p.name.trim(),
            category: p.category.trim() || 'general',
            priceCents: p.priceCents,
            minFloorCents: p.minFloorCents,
          })),
        },
        null,
        2,
      ) + '\n',
  };

  const safeOriginLiteral = JSON.stringify(origin).replace(/</g, '\\u003c');
  const embedSnippet = `<link rel="agent-manifest" href="/agent-manifest.json" type="application/json" />\n<script type="module">\n  import { createAgentifyRuntime } from '/runtime.js';\n  const runtime = createAgentifyRuntime({ originBase: ${safeOriginLiteral} });\n  await runtime.loadFromOrigin();\n</script>`;

  for (const [name, content] of Object.entries(files)) {
    if (content.includes(keyedPrivateJwk.d)) {
      throw new Error(`SECURITY FAILURE: private scalar leaked into generated ${name}`);
    }
    if (name.endsWith('.json') || name.endsWith('/ucp')) {
      if (containsPrivateKeyScalar(JSON.parse(content))) {
        throw new Error(`SECURITY FAILURE: private key field leaked into generated ${name}`);
      }
    }
  }
  if (embedSnippet.includes(keyedPrivateJwk.d)) {
    throw new Error('SECURITY FAILURE: private scalar leaked into embedSnippet');
  }

  return {
    kid,
    files,
    embedSnippet,
    compiledAgentCount: compiled.agents.length,
    compiledToolCount: compiled.codedTools.length,
  };
}
