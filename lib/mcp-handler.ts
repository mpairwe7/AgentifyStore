import { canonicalizeJson } from '../src/crypto/jcs.js';
import { containsPrivateKeyScalar, sha256Hex } from '../src/crypto/jws.js';
import {
  computeCartTotals,
  DEFAULT_SHIPPING_OPTION,
  TAX_RATE_BPS,
} from '../src/domain/cart.js';
import {
  compareProducts,
  PUBLIC_CATALOG,
  searchCatalog,
} from '../src/domain/catalog.js';
import { evaluateNegotiation } from '../src/domain/negotiation.js';
import {
  isProductId,
  toProductId,
  type CartItem,
  type NegotiationProposal,
  type ProductCategory,
} from '../src/domain/types.js';
import { inspectPromptForInjection } from '../src/runtime/guardrails.js';
import { containsSecretPattern, SlyDataVault } from '../src/runtime/sly-data.js';
import {
  resolveAuthoritativeShippingQuote,
  SUPPORTED_SHIPPING_OPTION_IDS,
} from './shipping-tariff.js';

export const MCP_PROTOCOL_VERSION = '2025-11-25';

const MAX_JSON_DEPTH = 16;
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SLY_DATA_GUARD = new SlyDataVault();
const VALID_CATEGORIES = new Set<string>([
  'all',
  'compute',
  'audio',
  'input',
  'security',
  'power',
  'accessories',
]);

export const MCP_TOOLS = [
  {
    name: 'search_catalog',
    description:
      'Search AgentifyStore hardware catalog by query, category, maxPriceCents, or productIds comparison.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string' },
        maxPriceCents: { type: 'integer' },
        productIds: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'evaluate_negotiation',
    description:
      'Evaluate a cart discount proposal deterministically without breaching merchant floor margins.',
    inputSchema: {
      type: 'object',
      properties: {
        cartItems: { type: 'array' },
        requestedDiscountPct: { type: 'number' },
        targetTotalCents: { type: 'integer' },
        round: { type: 'integer' },
        reason: { type: 'string' },
      },
      required: ['cartItems'],
    },
  },
  {
    name: 'verify_checkout_quote',
    description:
      'Compute canonical integer-cent checkout quote and quoteHash or reject missing AP2 mandates.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['verify_quote', 'finalize_checkout'] },
        cartItems: { type: 'array' },
        negotiatedDiscountCents: { type: 'integer' },
        shippingOptionId: {
          type: 'string',
          enum: SUPPORTED_SHIPPING_OPTION_IDS,
          default: DEFAULT_SHIPPING_OPTION.id,
        },
        shippingLabel: { type: 'string' },
        shippingCents: { type: 'integer' },
        quoteHash: { type: 'string' },
        mandateBundle: { type: 'object' },
      },
    },
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scanMcpPayload(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): { ok: true } | { ok: false; message: string } {
  if (depth > MAX_JSON_DEPTH) {
    return { ok: false, message: 'Input nesting depth exceeds security limit.' };
  }
  if (typeof value === 'string') {
    if (containsSecretPattern(value)) {
      return { ok: false, message: 'Secret token or private key material rejected.' };
    }
    return { ok: true };
  }
  if (typeof value !== 'object' || value === null) return { ok: true };
  if (seen.has(value)) return { ok: true };
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const check = scanMcpPayload(item, depth + 1, seen);
      if (!check.ok) return check;
    }
    return { ok: true };
  }
  for (const [key, nested] of Object.entries(value)) {
    if (PROTOTYPE_KEYS.has(key)) {
      return { ok: false, message: `Forbidden key '${key}' rejected.` };
    }
    if (SLY_DATA_GUARD.isForbiddenKey(key)) {
      return { ok: false, message: `Forbidden sly_data key '${key}' rejected.` };
    }
    const check = scanMcpPayload(nested, depth + 1, seen);
    if (!check.ok) return check;
  }
  return { ok: true };
}

function parseCartItems(raw: unknown): CartItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: CartItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const productId = entry['productId'];
    const quantity = entry['quantity'];
    if (typeof productId !== 'string' || !isProductId(productId)) continue;
    if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    items.push({ productId: toProductId(productId), quantity });
  }
  return items;
}

function rpcError(id: unknown, code: number, message: string): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code, message },
  };
}

function runSearchCatalog(args: Record<string, unknown>): Record<string, unknown> {
  const compareIds = args['productIds'];
  if (Array.isArray(compareIds) && compareIds.length > 0) {
    const matched = compareProducts(compareIds.filter((id): id is string => typeof id === 'string'));
    return { count: matched.length, products: matched };
  }
  const rawCategory = typeof args['category'] === 'string' ? args['category'].trim().toLowerCase() : undefined;
  if (rawCategory !== undefined && rawCategory !== '' && !VALID_CATEGORIES.has(rawCategory)) {
    throw new Error(`Invalid category '${rawCategory}'`);
  }
  const rawMax = args['maxPriceCents'];
  if (rawMax !== undefined && (typeof rawMax !== 'number' || !Number.isSafeInteger(rawMax) || rawMax < 0)) {
    throw new Error('maxPriceCents must be a non-negative integer');
  }
  const query = typeof args['query'] === 'string' ? args['query'].trim().slice(0, 120) : undefined;
  const products = searchCatalog({
    ...(query ? { query } : {}),
    ...(rawCategory && rawCategory !== '' ? { category: rawCategory as ProductCategory | 'all' } : {}),
    ...(typeof rawMax === 'number' ? { maxPriceCents: rawMax } : {}),
  });
  return { count: products.length, products };
}

function runEvaluateNegotiation(args: Record<string, unknown>): Record<string, unknown> {
  const cartItems = parseCartItems(args['cartItems']);
  if (!cartItems) {
    return { kind: 'rejected', rationale: 'cartItems must be a list.' };
  }
  const rawRound = args['round'] === undefined ? 1 : args['round'];
  if (typeof rawRound !== 'number' || !Number.isSafeInteger(rawRound) || rawRound < 1) {
    return { kind: 'rejected', rationale: 'round must be an integer >= 1.' };
  }
  const rawReason = typeof args['reason'] === 'string' ? args['reason'].slice(0, 200) : undefined;
  if (rawReason !== undefined) {
    const check = inspectPromptForInjection(rawReason);
    if (!check.safe) {
      return {
        kind: 'rejected',
        round: rawRound,
        maxRoundsReached: false,
        guardrailTriggered: check.ruleId,
        rationale: check.explanation,
      };
    }
  }
  const proposal: NegotiationProposal = {
    ...(typeof args['requestedDiscountPct'] === 'number'
      ? { requestedDiscountPct: args['requestedDiscountPct'] }
      : {}),
    ...(typeof args['targetTotalCents'] === 'number'
      ? { targetTotalCents: args['targetTotalCents'] }
      : {}),
    ...(rawReason !== undefined ? { reason: rawReason } : {}),
  };
  const result = evaluateNegotiation(cartItems, proposal, rawRound - 1);
  if (result.kind === 'accepted') {
    return {
      kind: result.kind,
      round: result.round,
      appliedDiscountCents: result.appliedDiscountCents,
      newSubtotalAfterDiscountCents: result.newSubtotalAfterDiscountCents,
      effectiveDiscountPct: result.effectiveDiscountPct,
    };
  }
  if (result.kind === 'counter_offer') {
    return {
      kind: result.kind,
      round: result.round,
      offeredDiscountCents: result.offeredDiscountCents,
      counterSubtotalCents: result.counterSubtotalCents,
      effectiveDiscountPct: result.effectiveDiscountPct,
    };
  }
  return {
    kind: result.kind,
    round: result.round,
    maxRoundsReached: result.maxRoundsReached,
    rationale: result.rationale,
  };
}

async function runVerifyCheckoutQuote(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const rawAction = args['action'];
  if (rawAction !== undefined && typeof rawAction !== 'string') {
    return { ok: false, message: 'action must be a string.' };
  }
  const action = rawAction ?? 'verify_quote';
  if (action === 'finalize_checkout') {
    const bundle = args['mandateBundle'];
    const quoteHash = args['quoteHash'];
    if (
      !isRecord(bundle) ||
      typeof bundle['checkoutMandateSdJwt'] !== 'string' ||
      !bundle['checkoutMandateSdJwt'] ||
      typeof bundle['paymentMandateSdJwt'] !== 'string' ||
      !bundle['paymentMandateSdJwt']
    ) {
      return {
        ok: false,
        code: 'MISSING_MANDATE',
        message: 'Human-signed AP2 Checkout and Payment Mandates are required before finalization.',
      };
    }
    if (typeof quoteHash !== 'string' || !/^[a-f0-9]{64}$/.test(quoteHash)) {
      return {
        ok: false,
        code: 'INVALID_FORMAT',
        message: 'Invalid SHA-256 quoteHash.',
      };
    }
    return {
      ok: false,
      code: 'BROWSER_SIGNATURE_GATE',
      message: 'Remote MCP defers final ECDSA P-256 settlement verification to POST /api/orders or the browser approval gate.',
    };
  }

  const cartItems = parseCartItems(args['cartItems']);
  if (!cartItems) {
    return { ok: false, message: 'cartItems must be a list.' };
  }
  const rawNegotiated = args['negotiatedDiscountCents'] === undefined ? 0 : args['negotiatedDiscountCents'];
  if (typeof rawNegotiated !== 'number' || !Number.isSafeInteger(rawNegotiated)) {
    return { ok: false, message: 'negotiatedDiscountCents must be a safe integer.' };
  }

  const baseTotals = computeCartTotals(cartItems, Math.max(0, rawNegotiated), DEFAULT_SHIPPING_OPTION);
  if (baseTotals.itemCount === 0) {
    return { ok: false, message: 'Cart is empty.' };
  }

  const rawShippingOptionId = args['shippingOptionId'];
  if (rawShippingOptionId !== undefined && typeof rawShippingOptionId !== 'string') {
    return { ok: false, message: 'shippingOptionId must be a string.' };
  }
  const shippingOptionId = rawShippingOptionId ?? DEFAULT_SHIPPING_OPTION.id;
  const authoritativeShipping = resolveAuthoritativeShippingQuote(
    shippingOptionId,
    baseTotals.totalWeightGrams,
  );
  if (!authoritativeShipping) {
    return { ok: false, message: `Unknown shippingOptionId '${shippingOptionId}'.` };
  }

  if (args['shippingCents'] !== undefined) {
    if (typeof args['shippingCents'] !== 'number' || !Number.isSafeInteger(args['shippingCents'])) {
      return { ok: false, message: 'shippingCents must be a safe integer.' };
    }
    if (args['shippingCents'] !== authoritativeShipping.priceCents) {
      return {
        ok: false,
        code: 'QUOTE_TAMPERED',
        message: `shippingCents ${args['shippingCents']} does not match authoritative tariff ${authoritativeShipping.priceCents} for '${authoritativeShipping.id}'.`,
      };
    }
  }
  if (args['shippingLabel'] !== undefined) {
    if (typeof args['shippingLabel'] !== 'string') {
      return { ok: false, message: 'shippingLabel must be a string.' };
    }
    if (args['shippingLabel'] !== authoritativeShipping.label) {
      return {
        ok: false,
        code: 'QUOTE_TAMPERED',
        message: `shippingLabel does not match authoritative tariff for '${authoritativeShipping.id}'.`,
      };
    }
  }

  const shippingCents = authoritativeShipping.priceCents;
  const taxCents = baseTotals.taxableCents > 0 ? Math.round((baseTotals.taxableCents * TAX_RATE_BPS) / 10000) : 0;
  const totalCents = baseTotals.taxableCents + taxCents + shippingCents;
  if (!Number.isSafeInteger(totalCents)) {
    return { ok: false, message: 'Computed totalCents exceeds safe integer range.' };
  }

  const now = new Date();
  const issuedAt = typeof args['issuedAt'] === 'string' && args['issuedAt'] ? args['issuedAt'] : now.toISOString();
  const expiresAt =
    typeof args['expiresAt'] === 'string' && args['expiresAt']
      ? args['expiresAt']
      : new Date(now.getTime() + 10 * 60 * 1000).toISOString();

  const lines = baseTotals.items.map((line) => ({
    productId: line.product.id,
    sku: line.product.sku,
    name: line.product.name,
    quantity: line.quantity,
    unitPriceCents: line.unitPriceCents,
    lineSubtotalCents: line.lineSubtotalCents,
  }));

  const payload = {
    version: 'ap2-quote-v1',
    currency: 'USD',
    lines,
    subtotalCents: baseTotals.subtotalCents,
    bundleDiscountCents: baseTotals.bundleDiscountCents,
    negotiatedDiscountCents: baseTotals.negotiatedDiscountCents,
    shippingOptionId: authoritativeShipping.id,
    shippingLabel: authoritativeShipping.label,
    shippingCents,
    taxCents,
    totalCents,
    cartFingerprint: baseTotals.cartFingerprint,
    issuedAt,
    expiresAt,
  };

  return {
    ok: true,
    quote: payload,
    quoteHash: await sha256Hex(canonicalizeJson(payload)),
  };
}

export async function handleMcpJsonRpc(request: unknown): Promise<Record<string, unknown> | null> {
  if (!isRecord(request)) {
    return rpcError(null, -32600, 'Invalid Request: expected JSON object');
  }
  const method = request['method'];
  const hasId = Object.hasOwn(request, 'id');
  const reqId = request['id'] ?? null;
  if (typeof method !== 'string') {
    return rpcError(reqId, -32600, 'Invalid Request: method must be a string');
  }
  if (!hasId && method.startsWith('notifications/')) {
    return null;
  }
  const scan = scanMcpPayload(request);
  if (!scan.ok) {
    return rpcError(reqId, -32602, scan.message);
  }
  if (containsPrivateKeyScalar(request)) {
    return rpcError(reqId, -32602, 'Private key material rejected.');
  }

  const params = isRecord(request['params']) ? request['params'] : {};

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: reqId,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        serverInfo: { name: 'agentifystore-mcp', version: '1.0.0' },
        capabilities: { tools: {}, resources: {} },
      },
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id: reqId,
      result: { tools: MCP_TOOLS },
    };
  }

  if (method === 'tools/call') {
    const name = params['name'];
    const rawArgs = params['arguments'];
    if (rawArgs !== undefined && !isRecord(rawArgs)) {
      return rpcError(reqId, -32602, 'Tool arguments must be an object');
    }
    const args = rawArgs ?? {};
    try {
      let out: Record<string, unknown>;
      if (name === 'search_catalog') {
        out = runSearchCatalog(args);
      } else if (name === 'evaluate_negotiation') {
        out = runEvaluateNegotiation(args);
      } else if (name === 'verify_checkout_quote') {
        out = await runVerifyCheckoutQuote(args);
      } else if (typeof name !== 'string') {
        return rpcError(reqId, -32602, 'Tool name must be a string');
      } else {
        return rpcError(reqId, -32602, `Unknown tool: ${name}`);
      }
      return {
        jsonrpc: '2.0',
        id: reqId,
        result: {
          content: [{ type: 'text', text: JSON.stringify(out) }],
          structuredContent: out,
        },
      };
    } catch (error) {
      return rpcError(reqId, -32602, `Invalid tool arguments: ${error instanceof Error ? error.message : 'error'}`);
    }
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id: reqId,
      result: {
        resources: [
          {
            uri: 'catalog://products',
            name: 'AgentifyStore Public Catalog',
            mimeType: 'application/json',
          },
        ],
      },
    };
  }

  if (method === 'resources/read') {
    const uri = params['uri'];
    if (typeof uri !== 'string') {
      return rpcError(reqId, -32602, 'Resource uri must be a string');
    }
    if (uri === 'catalog://products') {
      return {
        jsonrpc: '2.0',
        id: reqId,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify({ products: PUBLIC_CATALOG }),
            },
          ],
        },
      };
    }
    return rpcError(reqId, -32002, `Unknown resource: ${uri}`);
  }

  return rpcError(reqId, -32601, `Method not found: ${method}`);
}
