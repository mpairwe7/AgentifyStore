import type { AgentifyRuntime } from './orchestrator';
import type { ProductCategory } from '../domain/types';

export interface WebMcpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint?: boolean;
  };
  readonly execute: (input: Record<string, unknown>) => Promise<string>;
}

export interface DocumentModelContext {
  registerTool(
    tool: WebMcpToolDefinition,
    options?: { signal?: AbortSignal },
  ): Promise<void>;
}

declare global {
  interface Document {
    modelContext?: DocumentModelContext;
  }
}

export interface WebMcpRegistrationStatus {
  readonly mode: 'native_document_model_context' | 'polyfill_inspector_ready';
  readonly tools: readonly {
    readonly name: string;
    readonly description: string;
    readonly readOnlyHint: boolean;
    readonly requiresApproval: boolean;
  }[];
  readonly dispose: () => void;
}

export async function registerWebMcpTools(
  runtime: AgentifyRuntime,
  onStateChange?: () => void,
): Promise<WebMcpRegistrationStatus> {
  const controller = new AbortController();

  const definitions: WebMcpToolDefinition[] = [
    {
      name: 'search_catalog',
      description: 'Search AgentifyStore hardware catalog by query, category, or max price in cents.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          category: { type: 'string', enum: ['all', 'compute', 'audio', 'input', 'security', 'power', 'accessories'] },
          maxPriceCents: { type: 'integer' },
        },
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const products = runtime.searchProducts({
          ...(typeof input['query'] === 'string' ? { query: input['query'] } : {}),
          ...(typeof input['category'] === 'string' ? { category: input['category'] as ProductCategory | 'all' } : {}),
          ...(typeof input['maxPriceCents'] === 'number' ? { maxPriceCents: input['maxPriceCents'] } : {}),
        });
        return JSON.stringify({ count: products.length, products });
      },
    },
    {
      name: 'add_to_cart',
      description: 'Add a hardware item to the visitor local cart with stock validation.',
      inputSchema: {
        type: 'object',
        properties: {
          productId: { type: 'string' },
          quantity: { type: 'integer', minimum: 1 },
        },
        required: ['productId'],
      },
      annotations: { readOnlyHint: false },
      execute: async (input) => {
        const productId = typeof input['productId'] === 'string' ? input['productId'] : '';
        const quantity = typeof input['quantity'] === 'number' ? input['quantity'] : 1;
        const result = runtime.addToCart(productId, quantity);
        onStateChange?.();
        return JSON.stringify(result);
      },
    },
    {
      name: 'negotiate_cart',
      description: 'Request a deterministic bundle discount without breaching merchant floor margins.',
      inputSchema: {
        type: 'object',
        properties: {
          requestedDiscountPct: { type: 'number' },
          targetTotalCents: { type: 'integer' },
          reason: { type: 'string' },
        },
      },
      annotations: { readOnlyHint: false },
      execute: async (input) => {
        const result = runtime.negotiate({
          ...(typeof input['requestedDiscountPct'] === 'number' ? { requestedDiscountPct: input['requestedDiscountPct'] } : {}),
          ...(typeof input['targetTotalCents'] === 'number' ? { targetTotalCents: input['targetTotalCents'] } : {}),
          ...(typeof input['reason'] === 'string' ? { reason: input['reason'] } : {}),
        });
        onStateChange?.();
        return JSON.stringify(result);
      },
    },
    {
      name: 'request_checkout_approval',
      description: 'Build a canonical AP2 CheckoutQuote and pause at the mandatory human approval gate.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
      execute: async () => {
        const request = await runtime.prepareCheckoutApproval();
        onStateChange?.();
        return JSON.stringify({ status: 'awaiting_user_approval', request });
      },
    },
    {
      name: 'get_store_manifest',
      description: 'Return the loaded Open Agentic Web agent-manifest.json and Ed25519 verification result.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      annotations: { readOnlyHint: true },
      execute: async () => {
        const loaded = runtime.getLoadedManifest() ?? (await runtime.loadFromOrigin());
        return JSON.stringify({
          manifest: loaded.manifest,
          verification: loaded.manifestVerification,
        });
      },
    },
  ];

  const metaTools = definitions.map((def) => ({
    name: def.name,
    description: def.description,
    readOnlyHint: def.annotations.readOnlyHint,
    requiresApproval: def.name === 'request_checkout_approval',
  }));

  const nativeContext = typeof document !== 'undefined' ? document.modelContext : undefined;
  if (nativeContext && typeof nativeContext.registerTool === 'function') {
    await Promise.all(
      definitions.map((tool) => nativeContext.registerTool(tool, { signal: controller.signal })),
    );
    return {
      mode: 'native_document_model_context',
      tools: metaTools,
      dispose: () => controller.abort(),
    };
  }

  return {
    mode: 'polyfill_inspector_ready',
    tools: metaTools,
    dispose: () => controller.abort(),
  };
}
