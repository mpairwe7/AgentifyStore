# AgentifyStore Verification Report

All numbers below come directly from executing commands against the hardened build on branch `feat/agentifystore-oaw-mvp` (Node `v26.15.1`, Python `3.13.5`, 12 CPU cores, 1m loadavg `6.03`).

## Automated Test & Build Results

| Check | Command | Result |
|---|---|---|
| Artifact generation & self-verify | `npm run build:artifacts` | PASS — all store and peer manifests signed and Ed25519 self-verified |
| Standalone runtime bundle | `npm run build:runtime` | PASS — `public/runtime.js` `71,119 B` raw (`20,438 B` gzip), 0 bare imports, 0 dynamic `import()` |
| Production app build | `npm run build` | PASS — `index.html` `1.37 kB`, CSS `26.64 kB` (`6.01 kB` gzip), JS `361.01 kB` (`107.45 kB` gzip) |
| Strict TypeScript | `npm run typecheck` | PASS — 0 errors (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| Unit, crypto, runtime & React E2E | `npm test` | PASS — 5/5 files, 20/20 tests in `3.57s` |
| Python CodedTool & MCP parity | `npm run test:server` | PASS — 5/5 tests in `0.009s` |
| Live served `dist/` proof | `node scripts/verify-dist.mjs` | PASS — 18/18 CORS endpoints verified, 3 private Ed25519 scalars scanned absent across `public/` + `dist/` |

## Blast-Radius Safety Proofs (`scripts/verify-dist.mjs` + unit regressions)

1. **Invariant A — AP2 Checkout Approval Gate (Step 4, proven on `dist/runtime.js`):**
   - Missing mandate → rejected (`MISSING_MANDATE`).
   - Forged `$0.01` quote signed with an attacker key → rejected (`QUOTE_HASH_MISMATCH`) against live cart totals and floor.
   - Wrong session key when `expectedBuyerPublicJwk` is passed → rejected (`SIGNATURE_INVALID`).
   - Concurrent `Promise.all` replay of the same mandate → exactly 1 order minted, 1 rejected (`REPLAYED_NONCE`).
   - Post-settlement replay → rejected by both live-cart gate and `verifyApprovalMandates` (`REPLAYED_NONCE`).
   - Invalid `quote.expiresAt`, future `iat`, missing `human_presence`, and mismatched `cnf.jwk` → rejected (`INVALID_FORMAT` / `SIGNATURE_INVALID`).
2. **Invariant B — `sly_data` Privacy Firewall (Step 4, proven on `dist/runtime.js`):**
   - Peer invocation (`swiftship_logistics`) before consent → blocked (`PeerConsentRequiredError`).
   - After Ed25519 signature check + consent → outbound payload stripped `["paymentToken", "otariApiKey", "shippingAddress"]`; neither secret string appeared in `allowedPayload`.
   - Prompt containing `otari-mk-live-check-secret` → redacted to `[REDACTED_SLY_DATA]` in public `trace.query` and replies.
   - Direct `OtariGatewayClient.updateConfig(cfg, key)` secrets are passed as `extraSecretValues` so LLM request bodies never echo the virtual key.
3. **Invariant C — Private Signing Key Exclusion (Step 4, proven across `public/` and `dist/`):**
   - Loaded all 3 actual Ed25519 private scalars (`d`) from `scripts/demo-signing-key.jwk.json` and `scripts/demo-peer-keys.jwk.json`.
   - Scanned every file in `public/` and `dist/` (JSON, HOCON, HTML, CSS, JS): 0 hits for any private scalar `d` and 0 hits for `DEMO ONLY — non-production`.
   - Note: `dist/runtime.js` intentionally embeds `shared/catalog.json` (including `minFloorCents`) for zero-backend browser evaluation; production merchants enforce floor pricing server-side via `server/coded_tools/store_tools.py`.

## Performance Benchmark (`scripts/benchmark.mjs` — `benchmark-checklist`)

Protocol: 1 full warmup run per side (discarded), then **9 alternating trials** (A, B, A, B, …) of 25 ops/trial (225 end-to-end ops per side) on localhost loopback HTTP against built `dist/`.

| Workload | Median | Range (min–max) | Errors | Work Completed | Limiter |
|---|---:|---:|---:|---:|---|
| Side A: Deterministic commerce + AP2 keygen/sign/verify/finalize | `3.474 ms` | `2.351–5.812 ms` | `0` | `225/225` orders (0 LLM tokens) | ECDSA P-256 Web Crypto keygen + sign + double verify + SHA-256 JCS on 1 CPU core |
| Side B: Manifest bootstrap (4 HTTP fetches) + 2× Ed25519 JWS verify | `4.680 ms` | `3.418–8.477 ms` | `0` | `450/450` verified manifests | Loopback HTTP fetch + 2× Ed25519 verify + JCS canonicalization |

Checklist notes:
- **Limiter:** single-core Web Crypto (Side A) and loopback HTTP + Ed25519 verify (Side B). Note 1m loadavg was `6.03` during this measurement; alternating trials expose both sides to the same host noise.
- **Tuning:** production Vite/Rolldown builds (`public/runtime.js` and `dist/`).
- **Physical limits:** sub-5 ms per op fits comfortably inside single-core Web Crypto and loopback HTTP bounds.
- **Errors:** `0` across all 450 measured trials.
- **Work verified:** every Side A trial asserted `done.ok && turn.trace.tokens === 0` and incremented order count; every Side B trial asserted both manifest and links Ed25519 checks passed.
- **End-to-end relevance:** deterministic shopping tasks add `<4 ms` client-side instead of multi-second LLM round trips; external HTTPS latency will dominate Side B in production.

## Audit Findings Resolved (`comment-sicko` + independent `poteto-agent`)

- Fixed AP2 `expectedBuyerPublicJwk`, `cnf.jwk`, `human_presence`, `jti`, `paymentRail`, `iat`, `quote.expiresAt`, and integer-cent checks; guarded `verifyEs256SdJwt` before `split('.')`.
- Closed async `Promise.all` AP2 replay race using synchronous `inFlightNonces` reservation in `src/domain/checkout.ts`.
- Validated live cart fingerprint, total, and floor inside `AgentifyRuntime.approveAndFinalizeCheckout`.
- Redacted `sly_data` from public `trace.query`, `trace.fallbackReason`, and replies; expanded forbidden keys and recursive secret extraction with cycle/prototype guards.
- Hardened `PeerFederationClient` URL validation (`//`, backslashes, HTTPS enforcement, `denyOrigins` wiring), capability allowlist, `Object.hasOwn`, and consent-time public key pinning (`pinnedKeyX`).
- Hardened `OtariGatewayClient` URL validation (HTTPS/localhost), concurrent pre-flight budget reservation, safe token parsing, `temperature` cache key, FIFO eviction, and virtual-key redaction.
- Aligned Python `server/coded_tools/store_tools.py` to 14-field `quoteHash`, UTF-16 JCS ordering, half-up rounding, strict non-bool/finite checks, `round >= 1`, and `shippingCents >= 0`; hardened `server/mcp_server.py` JSON-RPC/HTTP parsing.
- Reordered `vercel.json` headers so `/.well-known/ai-catalog.json` keeps `application/ai-catalog+json`.
- Removed 12 redundant comments, dead symbols (`generate-demo-key.ts`, `getProductBySku`, `toSku`, `AgentifyRuntime.resolve`, `resetBudgetAndCache`, `ProtocolTab.format`, `mandateAuditLog`, default `App` export), and unsafe casts/assertions (`StorefrontCatalog` React augmentation, `AgentConciergePanel`, `ProtocolInspectorPanel`, `otari.ts`).
- Fixed `persistence.ts` to narrow storage `catch` blocks to `DOMException`, avoid caching rejected `dbPromise`, and persist reset Otari config on `clearOtariKey`.
- Open note: browser-side `useAgentifyStore.ts` still uses a revision counter for React reactivity over the mutable standalone `AgentifyRuntime` class (keeps zero-dependency runtime decoupled from React).
