# AgentifyStore Verification Report

All numbers below come directly from executing commands on branch `feat/devpost-winning-enhancements` (Node `v26.15.1`, Python `3.13.5`, 12 CPU cores, 1m loadavg `3.03`).

## Automated Test & Build Results

| Check | Command | Result |
|---|---|---|
| Artifact generation & self-verify | `npm run build:artifacts` | PASS — all store and peer manifests signed and Ed25519 self-verified |
| Standalone runtime bundle | `npm run build:runtime` | PASS — `public/runtime.js` `114,557 B` raw (`32,191 B` gzip), 0 bare imports, 0 dynamic `import()` |
| Production app build | `npm run build` | PASS — `index.html` `2.02 kB`, CSS `28.94 kB` (`6.41 kB` gzip), JS `426.14 kB` (`126.40 kB` gzip) |
| Strict TypeScript | `npm run typecheck` | PASS — 0 errors (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| Unit, crypto, runtime, guardrails, auditor, generator & React E2E | `npm test` | PASS — 6/6 files, 29/29 tests in `3.58s` |
| Python CodedTool & MCP parity | `npm run test:server` | PASS — 5/5 tests in `0.007s` |
| Live served `dist/` proof | `node scripts/verify-dist.mjs` | PASS — 18/18 CORS endpoints verified, 3 private Ed25519 scalars scanned absent across `public/` + `dist/` |
| Open Agentic Web conformance CLI | `node scripts/oaw-check.mjs --dist` | PASS — Stage 1 `PASS`, `12/12` (`100%`) |

## Blast-Radius Safety Proofs (`scripts/verify-dist.mjs`, `oaw-check.mjs` & tests)

1. **Invariant A — AP2 Checkout Approval Gate:** Missing, forged (`$0.01`), wrong-session-key, concurrent `Promise.all` replayed, post-settlement replayed, invalid-timestamp, and missing-`human_presence` mandates are all rejected deterministically.
2. **Invariant B — `sly_data` Privacy Firewall & Prompt-Injection Defense:** Peer invocations require explicit consent + Ed25519 verification + key pinning and strip `["paymentToken", "otariApiKey", "shippingAddress"]`; trace logs redact secrets to `[REDACTED_SLY_DATA]`; adversarial prompts (`PG-001`–`PG-005`) short-circuit before agent delegation, cart mutation, or LLM calls with `0` tokens.
3. **Invariant C — Private Signing Key Exclusion:** All 3 active Ed25519 private scalars (`d`) are absent from `public/` and `dist/` (and `generateAgenticStoreKit` self-checks zero private scalar `d` across every generated JSON/UCP output).
4. **Standards Conformance (`12/12`):** Verified live against OAW MVP Profile 0.3, A2A v1.0 (`supportedInterfaces[].protocolBinding`, `protocolVersion`, `defaultInputModes`, `defaultOutputModes`), UCP `2026-08-25` (name-keyed array registries with `transport` and top-level `keys`), AI Catalog, ARD 1.0, AgentFacts (KYA), and CORS headers.

## Performance Benchmark (`scripts/benchmark.mjs` — `benchmark-checklist`)

Protocol: 1 full warmup run per side (discarded), then **9 alternating trials** (A, B, A, B, …) of 25 ops/trial (225 end-to-end ops per side) on localhost loopback HTTP against built `dist/`.

| Workload | Median | Range (min–max) | Errors | Work Completed | Limiter |
|---|---:|---:|---:|---:|---|
| Side A: Deterministic commerce + AP2 keygen/sign/verify/finalize | `3.748 ms` | `2.932–4.333 ms` | `0` | `225/225` orders (`0` LLM tokens) | ECDSA P-256 Web Crypto keygen + sign + double verify + SHA-256 JCS on 1 CPU core |
| Side B: Manifest bootstrap (4 HTTP fetches) + 2× Ed25519 JWS verify | `3.499 ms` | `2.967–5.105 ms` | `0` | `450/450` verified manifests | Loopback HTTP fetch + 2× Ed25519 verify + JCS canonicalization |

Checklist notes:
- **Limiter:** single-core Web Crypto (Side A) and loopback HTTP + Ed25519 verify (Side B), loadavg `3.03`.
- **Tuning:** production Vite/Rolldown builds (`public/runtime.js` and `dist/`).
- **Physical limits:** sub-5 ms per op fits single-core Web Crypto and loopback HTTP bounds.
- **Errors:** `0` across all 450 measured trials.
- **Work verified:** every Side A trial asserted `done.ok && turn.trace.tokens === 0`; every Side B trial verified both manifest and links Ed25519 signatures.
- **End-to-end relevance:** deterministic shopping tasks finish in `< 4 ms` locally with `0` tokens instead of multi-second LLM calls.
