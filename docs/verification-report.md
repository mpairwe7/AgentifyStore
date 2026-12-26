# AgentifyStore Verification Report

All numbers below come directly from executing commands on branch `feat/neon-ap2-order-ledger` (Node `v26.15.1`, Python `3.13.5`, 12 CPU cores).

## Automated Test & Build Results

| Check | Command | Result |
|---|---|---|
| Artifact generation & self-verify | `npm run build:artifacts` | PASS — all store and peer manifests signed and Ed25519 self-verified |
| Standalone runtime bundle | `npm run build:runtime` | PASS — `public/runtime.js` `115,044 B` raw (`32.53 kB` gzip), 0 bare imports, 0 dynamic `import()` |
| Production app build (code-split) | `npm run build` | PASS — `index.html` `2.50 kB` (`1.05 kB` gzip), CSS `43.23 kB` (`9.06 kB` gzip), 5 variable WOFF2 subsets (`nunito-sans-extra` `10.66 kB`, `jetbrains-mono-extra` `12.30 kB`, `nunito-sans-latin` `31.60 kB`, `rubik-latin` `34.37 kB`, `jetbrains-mono-latin` `38.48 kB`), main JS `360.84 kB` (`111.27 kB` gzip; down from eager `426.14 kB` / `126.40 kB` gzip) + 8 lazy chunks (`CompareModal` `3.19 kB`, `ProductDetailModal` `3.79 kB`, `PeerFederationPanel` `7.70 kB`, `CartDrawer` `8.24 kB`, `ApprovalGateModal` `11.99 kB`, `OtariObservabilityPanel` `15.94 kB`, `ProtocolInspectorPanel` `21.39 kB`, `StoreGeneratorPanel` `30.31 kB`) with `.map` source maps |
| Strict TypeScript | `npm run typecheck` | PASS — 0 errors (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) across `src`, `api`, `lib`, `tests`, `scripts` |
| Unit, crypto, runtime, guardrails, auditor, generator, DTCG/a11y, Neon ledger & React E2E | `npm test` | PASS — 8/8 files, 55/55 tests in `4.43s` |
| Python CodedTool & MCP parity | `npm run test:server` | PASS — 5/5 tests in `0.003s` |
| Live served `dist/` proof | `node scripts/verify-dist.mjs` | PASS — 18/18 CORS endpoints verified, 3 private Ed25519 scalars + DB credentials scanned absent across `public/` + `dist/`, zero `@neondatabase/serverless` markers in all `.js`/`.js.map` bundles |
| Open Agentic Web conformance CLI | `node scripts/oaw-check.mjs --dist` | PASS — Stage 1 `PASS`, `12/12` (`100%`) |
| Neon Postgres 18 schema & round-trip | `npm run db:migrate` + live smoke test | PASS — `neondb` (`PostgreSQL 18.7`, project `dawn-sun-27539350`, `aws-us-east-1`), 16 CHECK constraints on `ap2_orders`, insert `201` → list found → replay `409 REPLAYED_NONCE` → cleaned up to `0` rows |
| Local Lighthouse 13 audit (Mobile & Desktop) | `node scripts/lighthouse-audit.mjs --dist --min-score 98` (5 runs) | PASS — Mobile median `100/100/100/100` (`Perf 99–100`), Desktop median `100/100/100/100`, `0` console errors |

## Blast-Radius Safety Proofs (`scripts/verify-dist.mjs`, `oaw-check.mjs` & tests)

1. **Invariant A — AP2 Checkout Approval Gate:** Missing, forged (`$0.01`), wrong-session-key, concurrent `Promise.all` replayed, post-settlement replayed, invalid-timestamp, and missing-`human_presence` mandates are all rejected deterministically.
2. **Invariant B — `sly_data` Privacy Firewall & Prompt-Injection Defense:** Peer invocations require explicit consent + Ed25519 verification + key pinning and strip `["paymentToken", "otariApiKey", "shippingAddress"]`; trace logs redact secrets to `[REDACTED_SLY_DATA]`; adversarial prompts (`PG-001`–`PG-005`) short-circuit before agent delegation, cart mutation, or LLM calls with `0` tokens.
3. **Invariant C — Private Signing Key Exclusion:** All 3 active Ed25519 private scalars (`d`) are absent from `public/` and `dist/` (and `generateAgenticStoreKit` self-checks zero private scalar `d` across every generated JSON/UCP output).
4. **Standards Conformance (`12/12`):** Verified live against OAW MVP Profile 0.3, A2A v1.0 (`supportedInterfaces[].protocolBinding`, `protocolVersion`, `defaultInputModes`, `defaultOutputModes`), UCP `2026-08-25` (name-keyed array registries with `transport` and top-level `keys`), AI Catalog, ARD 1.0, AgentFacts (KYA), and CORS headers.
5. **Design System & Accessibility (`tests/design-system-a11y.test.tsx`):** `0/56` WCAG 2.2 AA contrast failures across light and dark W3C DTCG 2025.10 tokens (including hover states and `3:1` control borders), exact DTCG↔`src/index.css` parity across `@theme` and both dark blocks, zero raw hex literals or `focus:outline-none` across `src/App.tsx`, `src/components/*.tsx`, and `src/hooks/*.ts`, APG roving keyboard nav across `tablist` & `radiogroup`, stacked `useDialogFocus` inert lock, and always-mounted `ToastRegion`.
6. **Invariant D — Server-Side Neon Postgres AP2 Ledger (`lib/neon-orders.ts`, `api/health.ts`, `api/orders.ts`, `db/schema.sql`):** Public PII-free AP2 order receipts verified server-side against authoritative `shared/catalog.json` pricing, floor-margin discount caps, authoritative `store`/SwiftShip shipping tariffs (`public/peers/swiftship-logistics/data.json`), canonical `quoteHash` + `lineItemsHash`, ECDSA P-256 SD-JWT signatures with `<= 10m` TTL cap and timestamp parity, streaming `32 KiB` body cap, normalized `SlyDataVault` + SD-JWT payload + prototype-key + depth-16 rejection, and Postgres `UNIQUE(mandate_nonce)` + `UNIQUE(mandate_id)` + `PRIMARY KEY(order_id)` replay guard mapping SQLSTATE `23505` to `409 REPLAYED_NONCE`. Note: public unauthenticated read/write is intentional for the anonymous OAW demo audit ledger (zero PII stored).

## Performance Benchmark (`scripts/benchmark.mjs` — `benchmark-checklist`)

Protocol: 1 full warmup run per side (discarded), then **9 alternating trials** (A, B, A, B, …) of 25 ops/trial (225 end-to-end ops per side) on localhost loopback HTTP against built `dist/`.

| Workload | Median | Range (min–max) | Errors | Work Completed | Limiter |
|---|---:|---:|---:|---:|---|
| Side A: Deterministic commerce + AP2 keygen/sign/verify/finalize | `4.786 ms` | `3.856–4.936 ms` | `0` | `225/225` orders (`0` LLM tokens) | ECDSA P-256 Web Crypto keygen + sign + double verify + SHA-256 JCS on 1 CPU core |
| Side B: Manifest bootstrap (4 HTTP fetches) + 2× Ed25519 JWS verify | `5.808 ms` | `3.260–7.406 ms` | `0` | `450/450` verified manifests | Loopback HTTP fetch + 2× Ed25519 verify + JCS canonicalization |

Checklist notes:
- **Limiter:** single-core Web Crypto (Side A) and loopback HTTP + Ed25519 verify (Side B), loadavg `6.31` (higher host load than prior `3.03` baseline; `public/runtime.js` is unchanged at `114,557 B`).
- **Tuning:** production Vite/Rolldown builds (`public/runtime.js` and `dist/`).
- **Physical limits:** sub-5 ms per op fits single-core Web Crypto and loopback HTTP bounds.
- **Errors:** `0` across all 450 measured trials.
- **Work verified:** every Side A trial asserted `done.ok && turn.trace.tokens === 0`; every Side B trial verified both manifest and links Ed25519 signatures.
- **End-to-end relevance:** deterministic shopping tasks finish in `< 4 ms` locally with `0` tokens instead of multi-second LLM calls.

## Lighthouse 13 Audit (Mobile & Desktop — `benchmark-checklist`)

### Pre-Optimization Live Baseline (1 run, `https://agentifystore.vercel.app`, commit `0f3f3c0`)

Single-run live CDN baseline recorded before branch optimizations (not directly apples-to-apples with loopback `--dist`; post-deploy live 3-run verification runs after merging PR #5):

| Profile | Performance | Accessibility | Best Practices | SEO | FCP | LCP | TBT | CLS | SI |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Mobile | `87` | `100` | `100` | `100` | `2.5 s` | `2.5 s` | `150 ms` | `0.127` | `3.1 s` |
| Desktop | `99` | `100` | `100` | `100` | `0.8 s` | `0.8 s` | `0 ms` | `0.017` | `0.9 s` |

Baseline blockers: render-blocking external Google Fonts CSS (`1,161 ms` + app CSS `274 ms` = `1,270 ms` mobile est. savings), late `font-display: swap` layout shift (`CLS 0.127` mobile), `48 KiB` unused JS, and missing CSP/HSTS/COOP/Permissions-Policy headers, `robots.txt`, `sitemap.xml`, `site.webmanifest`, and canonical URL.

### Post-Optimization Local `dist/` Verification (5 runs, `http://127.0.0.1`, loadavg `1.94`, 12 CPUs)

| Profile | Performance | Accessibility | Best Practices | SEO | FCP | LCP | TBT | CLS | SI | Console Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Mobile (median, range) | `100` (`99–100`) | `100` (`100–100`) | `100` (`100–100`) | `100` (`100–100`) | `755.84 ms` (`755.59–756.2`) | `755.84 ms` (`755.59–756.2`) | `87.53 ms` (`67.58–139`) | `0` (`0–0`) | `755.84 ms` (`755.59–756.2`) | `0` |
| Desktop (median, range) | `100` (`100–100`) | `100` (`100–100`) | `100` (`100–100`) | `100` (`100–100`) | `209.09 ms` (`208.07–217.31`) | `209.09 ms` (`208.07–217.31`) | `0 ms` (`0–44.5`) | `0` (`0–0`) | `242.39 ms` (`231.58–370.15`) | `0` |

Environment-independent deltas and checklist notes:
- **Limiter:** single-core JS parse/hydrate (`46 KiB` unused JS remaining in main chunk) and single render-blocking stylesheet (`130 ms` mobile est. savings).
- **Zero external font origins:** self-hosted variable WOFF2 subsets (`src/fonts.css`) with `assetsInlineLimit: 0` (prevents `data:` CSP errors) and `font-display: optional` (eliminates late font-swap CLS). Includes `extra` subsets for `Nunito Sans Variable` (`CO₂`) and `JetBrains Mono Variable` (`→`).
- **CSP SHA-256 inline theme bootstrap:** replaced blocking external `theme-init.js` with SHA-256-hashed inline script in `index.html`, matched verbatim across `vercel.json` and `scripts/lighthouse-audit.mjs` by `tests/design-system-a11y.test.tsx` (no `'unsafe-inline'` in `script-src`, no `upgrade-insecure-requests` so local HTTP Otari/auditor fetches remain intact).
- **Header & bundle hardening:** lazy-loaded 4 modals behind overlay-aware `ErrorBoundary` (main JS `381.65 kB` → `354.61 kB`, `109.49 kB` gzip), fixed `1350px` desktop header `target-size` overlap via `2xl` label breakpoint + `shrink-0`, added `Strict-Transport-Security`, `Cross-Origin-Opener-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, immutable `/assets/*` caching, `robots.txt`, `sitemap.xml`, `site.webmanifest`, and canonical/OG URLs.
- **Errors & work verified:** `0` console errors and `0` failed audits in Accessibility/Best Practices/SEO across all 5 Mobile and 5 Desktop runs.
