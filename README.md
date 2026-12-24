# AgentifyStore

Browser-native, Open Agentic Web (OAW) reference e-commerce storefront implementing December 2026 multi-agent, discovery, cryptographic provenance, LLM control-plane, and payment authorization standards.

Built for the **Open Agentic Web Challenge** (MIT License).

## High-Level Architecture

```text
┌───────────────────────────────────────────────────────────────────┐
│                         User Browser                              │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │  React 19 + Tailwind CSS v4 Workbench                       │  │
│  │  - Hardware Catalog (12 SKUs, custom SVG plates, WebMCP)    │  │
│  │  - Neuro SAN Agent Concierge (zero-token fast-path)         │  │
│  │  - Live Neuro SAN Topology SVG + Prompt-Injection Guard     │  │
│  │  - Judge 5-Step Walkthrough + Product Quick-View Modal      │  │
│  │  - AP2 Checkout Approval Gate + Downloadable JSON Receipt   │  │
│  │  - Peer Federation Consent + sly_data Privacy Firewall      │  │
│  │  - OAW 0.3 Conformance Auditor + Tamper Simulation          │  │
│  │  - Agentify Any Store Generator (Browser Ed25519 Signer)    │  │
│  │  - Mozilla Otari Control Plane (BYOK, budgets, traces)      │  │
│  └──────────────────────────────┬──────────────────────────────┘  │
│                                 │                                 │
│  ┌──────────────────────────────▼──────────────────────────────┐  │
│  │  Standalone ESM Runtime (/runtime.js — 71 kB / 20 kB gzip)  │  │
│  │  - Neuro SAN compiled HOCON graph (Prepare/Reason/Evaluate) │  │
│  │  - Pure Web Crypto (RFC 8785 JCS, Ed25519 JWS, ES256 AP2)   │  │
│  │  - Hybrid router: deterministic tools + optional Otari LLM  │  │
│  │  - document.modelContext (W3C WebMCP late-2026 spec)        │  │
│  └─────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────┬─────────────────────────────────┘
                                  │ Static HTTPS + CORS
┌─────────────────────────────────▼─────────────────────────────────┐
│                Public Website (Vercel / Cloudflare)               │
│  - /agent-manifest.json & /.well-known/agent-manifest.json        │
│  - /links.json (signed peer topology)                             │
│  - /runtime.js (zero-dependency ESM browser runtime)              │
│  - /networks/agentify_store.{hocon,network.json}                  │
│  - /.well-known/{jwks,agent-card,ai-catalog,ard,agentfacts}.json  │
│  - /.well-known/ucp (UCP 2026-08-25 capabilities)                 │
│  - /peers/{swiftship-logistics,veritrust-reviews}/*               │
└─────────────────────────────────┬─────────────────────────────────┘
                                  │ Optional Server Parity
┌─────────────────────────────────▼─────────────────────────────────┐
│           Optional Python CodedTool & MCP Server (server/)        │
│  - Cognizant Neuro SAN CodedTool interface (invoke(args,sly_data))│
│  - MCP JSON-RPC 2.0 server (stdio or HTTP, shared catalog.json)   │
└───────────────────────────────────────────────────────────────────┘
```

## December 2026 Standards Compliance Matrix

| Standard / Partner Tech | Implementation | Public Artifact / API |
|---|---|---|
| **OAW MVP Profile 0.3** | Signed root & `.well-known` manifests, links, standalone ESM runtime, `sly_data` firewall | `/agent-manifest.json`, `/.well-known/agent-manifest.json`, `/links.json`, `/runtime.js` |
| **Cognizant Neuro SAN** | Declarative HOCON compiled to validated DAG + Prepare/Reason/Evaluate browser loop + Python `CodedTool` parity | `/networks/agentify_store.hocon`, `/networks/agentify_store.network.json`, `server/coded_tools/` |
| **Mozilla Otari** | BYOK virtual key (`otari-mk-...`), `/api/v1/chat/completions` normalization, pre-flight spend cap, failover chain, cache | Otari Control Plane tab (`src/runtime/otari.ts`) |
| **A2A Agent Card + JWS** | RFC 8785 JCS canonicalization + RFC 7515 Ed25519 JWS signatures verified via Web Crypto | `/.well-known/agent-card.json`, `/.well-known/jwks.json` |
| **Universal Commerce Protocol** | UCP `2026-08-25` shopping capabilities (`catalog`, `checkout`, `discount`, `fulfillment`, `ap2_mandate`) | `/.well-known/ucp` |
| **FIDO Alliance AP2** | ECDSA P-256 signed `CheckoutMandateSdJwt` + `PaymentMandateSdJwt` verified deterministically before order minting | `src/crypto/ap2.ts`, `ApprovalGateModal` |
| **MIT NANDA / AI Catalog / ARD 1.0** | Federated resource discovery descriptors + NandaIndex URN handle | `/.well-known/ai-catalog.json`, `/.well-known/ard.json` |
| **AgentFacts (KYA)** | 10-category signed agent transparency metadata | `/.well-known/agentfacts.json` |
| **W3C WebMCP (late-2026)** | `document.modelContext.registerTool` with `AbortSignal` teardown + declarative HTML form `toolname`/`tooldescription` | `src/runtime/webmcp.ts`, `StorefrontCatalog` |
| **MCP (JSON-RPC 2.0)** | Optional zero-dependency Python stdio/HTTP MCP server exposing catalog, negotiation, and quote tools | `server/mcp_server.py` |

## Quick Start

```bash
npm install
npm run build        # compiles manifests + /runtime.js + production dist/
npm run dev          # launches local Vite dev server
```

## Verification Suite

```bash
npm run typecheck    # strict TypeScript (noUncheckedIndexedAccess + exactOptionalPropertyTypes)
npm test             # Vitest unit, crypto, runtime, peer, and React E2E tests
npm run test:server  # Python Neuro SAN CodedTool & MCP JSON-RPC parity tests
npm run verify:dist  # serves dist/ live, checks 18 endpoints, JWS signatures, sly_data & AP2 gates
npm run oaw:check -- --dist          # audits built dist/ against 12 OAW 0.3 / A2A 1.0 / UCP checks
npm run oaw:check -- --url https://your-oaw-site.example   # audits any public OAW site
npm run benchmark    # 9 alternating trials measuring fast-path AP2 vs Ed25519 bootstrap
```

## Embedding the Standalone Runtime (`/runtime.js`)

Any page or external agent host can import the zero-dependency ESM bundle directly:

```js
import {
  createAgentifyRuntime,
  createUserApprovalMandates,
} from 'https://your-deployment.example/runtime.js';

const runtime = createAgentifyRuntime({
  originBase: 'https://your-deployment.example',
});

const loaded = await runtime.loadFromOrigin();
console.log('Manifest verified:', loaded.manifestVerification.ok);

const turn = await runtime.runPrompt('Assemble a creator desk kit under $650 and negotiate 12% off');
const pending = await runtime.prepareCheckoutApproval();
const mandates = await createUserApprovalMandates(pending.quote, 'Demo Card');
const result = await runtime.approveAndFinalizeCheckout(pending.quote, mandates);
```

## Mozilla Otari Configuration (Optional BYOK)

By default, AgentifyStore runs in **Local Deterministic Fast-Path** mode with **0 LLM calls and 0 tokens** required so judges can evaluate every flow immediately.

To route summary planning through Mozilla Otari:
1. Open **Otari & Traces**.
2. Choose **Mozilla Otari Cloud (US)** (`https://api.otari.ai/api`), **EU** (`https://eu.api.otari.ai/api`), or **Self-Hosted** (`http://localhost:8000/api`).
3. Paste your Otari virtual key (`otari-mk-...`) and set your session spend cap.
4. Click **Save Configuration** and **Test Connection**.

Keys are stored exclusively in browser `sly_data` storage and are stripped before every prompt, peer call, and trace record.

## Optional Python MCP & Neuro SAN `CodedTool` Server

```bash
# stdio transport
python3 -m server.mcp_server

# HTTP JSON-RPC transport
python3 -m server.mcp_server --http --port 8765
```

Both TypeScript and Python read `shared/catalog.json` directly so SKUs, integer-cent pricing, and margin floors stay identical. For zero-backend browser evaluation, `/runtime.js` bundles `shared/catalog.json` locally; production merchants should keep `minFloorCents` server-side and invoke `server/coded_tools/store_tools.py` via MCP.

## Signing Keys Note

`scripts/demo-signing-key.jwk.json` and `scripts/demo-peer-keys.jwk.json` are **gitignored non-production demo Ed25519 keys** auto-generated locally by `npm run build:artifacts` when absent (never committed to Git or copied into `public/`/`dist/`). Override in production via:

```bash
AGENTIFY_SIGNING_JWK='{"kty":"OKP","crv":"Ed25519",...}' npm run build:artifacts
```

## Deployment (Vercel / Cloudflare Pages)

- **Vercel**: `vercel.json` is pre-configured with CORS headers, explicit MIME types (`application/ai-catalog+json`, `application/json`, `application/javascript`), and SPA rewrites that never shadow `/.well-known/*`, `/agent-manifest.json`, `/links.json`, `/runtime.js`, `/networks/*`, or `/peers/*`. Run `vercel --prod`.
- **Cloudflare Pages**: Build command `npm run build`, output directory `dist`.

## Devpost Submission Kit

- Project writeup: [docs/devpost/submission.md](docs/devpost/submission.md)
- 115-second live demo video script: [docs/devpost/demo-script-120s.md](docs/devpost/demo-script-120s.md)

## Detailed Verification Report

See [docs/verification-report.md](docs/verification-report.md) for measured test, blast-radius, bundle-size, and latency results.
