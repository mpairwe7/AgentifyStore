import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = resolve(ROOT, 'dist');
const PUBLIC_DIR = resolve(ROOT, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.hocon': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function startStaticServer() {
  return new Promise((resolveServer) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const rel = reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.slice(1);
      const target = resolve(DIST_DIR, rel);
      if (target !== DIST_DIR && !target.startsWith(DIST_DIR + sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      try {
        const body = readFileSync(target);
        const ext = extname(target);
        const contentType =
          reqUrl.pathname === '/.well-known/ucp'
            ? 'application/json; charset=utf-8'
            : reqUrl.pathname === '/.well-known/ai-catalog.json'
              ? 'application/ai-catalog+json; charset=utf-8'
              : MIME_TYPES[ext] ?? 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': contentType,
          'Access-Control-Allow-Origin': '*',
        });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected server address');
      resolveServer({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function walkFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function assertNoPrivateKeyScalar(node, sourceLabel) {
  if (Array.isArray(node)) {
    for (const item of node) assertNoPrivateKeyScalar(item, sourceLabel);
    return;
  }
  if (typeof node === 'object' && node !== null) {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'd' && typeof v === 'string' && v.length >= 32) {
        throw new Error(`SECURITY FAILURE: private JWK scalar 'd' leaked in ${sourceLabel}`);
      }
      assertNoPrivateKeyScalar(v, sourceLabel);
    }
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(`VERIFY FAILED: ${msg}`);
}

function loadKnownPrivateScalars() {
  const scalars = [];
  let hasActiveStoreKey = false;
  if (process.env.AGENTIFY_SIGNING_JWK) {
    const parsed = JSON.parse(process.env.AGENTIFY_SIGNING_JWK);
    if (typeof parsed?.d === 'string' && parsed.d.length >= 32) {
      scalars.push(parsed.d);
      hasActiveStoreKey = true;
    }
  } else {
    try {
      const store = JSON.parse(readFileSync(resolve(ROOT, 'scripts/demo-signing-key.jwk.json'), 'utf-8'));
      if (typeof store?.jwk?.d === 'string' && store.jwk.d.length >= 32) {
        scalars.push(store.jwk.d);
        hasActiveStoreKey = true;
      }
    } catch {
      // Handled explicitly below.
    }
  }
  try {
    const peers = JSON.parse(readFileSync(resolve(ROOT, 'scripts/demo-peer-keys.jwk.json'), 'utf-8'));
    for (const key of ['swiftship_logistics', 'veritrust_reviews']) {
      if (typeof peers?.[key]?.d === 'string' && peers[key].d.length >= 32) scalars.push(peers[key].d);
    }
  } catch {
    // Peer demo file may be absent in custom key environments.
  }
  if (!hasActiveStoreKey) {
    throw new Error('VERIFY FAILED: active store signing key scalar unavailable for leak scan (set AGENTIFY_SIGNING_JWK or run npm run build:artifacts)');
  }
  return scalars;
}

function loadEnvLocal() {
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

async function main() {
  const runtimePath = resolve(DIST_DIR, 'runtime.js');
  const runtimeSource = readFileSync(runtimePath, 'utf-8');
  assert(!/^\s*import\s+[^'"]*from\s+['"][^./]/m.test(runtimeSource), 'dist/runtime.js must have zero bare imports');
  assert(!/^\s*import\s+['"][^./]/m.test(runtimeSource), 'dist/runtime.js must have zero side-effect bare imports');
  assert(!/\bimport\s*\(/.test(runtimeSource), 'dist/runtime.js must have zero dynamic imports');
  assert(runtimeSource.length < 120 * 1024, `dist/runtime.js exceeds 120 kB raw (${runtimeSource.length} bytes)`);

  loadEnvLocal();
  const knownPrivateScalars = loadKnownPrivateScalars();
  const forbiddenMarkers = ['DEMO ONLY — non-production'];

  for (const dir of [PUBLIC_DIR, DIST_DIR]) {
    for (const file of walkFiles(dir)) {
      const text = readFileSync(file, 'utf-8');
      for (const marker of forbiddenMarkers) {
        assert(!text.includes(marker), `Demo key marker leaked in ${file}`);
      }
      for (const scalar of knownPrivateScalars) {
        assert(!text.includes(scalar), `Private key scalar leaked in ${file}`);
      }
      if (file.endsWith('.json') || file.endsWith(`${sep}.well-known${sep}ucp`)) {
        assertNoPrivateKeyScalar(JSON.parse(text), file);
      }
    }
  }

  const runtimeModule = await import(pathToFileURL(runtimePath).href);
  const { server, origin } = await startStaticServer();

  try {
    const requiredPaths = [
      '/agent-manifest.json',
      '/.well-known/agent-manifest.json',
      '/links.json',
      '/runtime.js',
      '/networks/agentify_store.hocon',
      '/networks/agentify_store.network.json',
      '/.well-known/jwks.json',
      '/.well-known/agent-card.json',
      '/.well-known/ucp',
      '/.well-known/ai-catalog.json',
      '/.well-known/ard.json',
      '/.well-known/agentfacts.json',
      '/peers/swiftship-logistics/agent-manifest.json',
      '/peers/swiftship-logistics/jwks.json',
      '/peers/swiftship-logistics/data.json',
      '/peers/veritrust-reviews/agent-manifest.json',
      '/peers/veritrust-reviews/jwks.json',
      '/peers/veritrust-reviews/data.json',
    ];

    const responses = new Map();
    for (const path of requiredPaths) {
      const res = await fetch(`${origin}${path}`);
      assert(res.ok, `GET ${path} returned HTTP ${res.status}`);
      assert(res.headers.get('access-control-allow-origin') === '*', `Missing CORS header on ${path}`);
      responses.set(path, await res.text());
    }

    assert(
      responses.get('/agent-manifest.json') === responses.get('/.well-known/agent-manifest.json'),
      'Root and .well-known agent-manifest.json must be byte-identical',
    );

    const storeJwks = JSON.parse(responses.get('/.well-known/jwks.json'));
    for (const path of [
      '/agent-manifest.json',
      '/.well-known/agent-manifest.json',
      '/links.json',
      '/.well-known/agent-card.json',
      '/.well-known/ucp',
      '/.well-known/ai-catalog.json',
      '/.well-known/ard.json',
      '/.well-known/agentfacts.json',
    ]) {
      const doc = JSON.parse(responses.get(path));
      const check = await runtimeModule.verifySignedManifest(doc, storeJwks);
      assert(check.ok, `Ed25519 verification failed for ${path}: ${check.reason ?? ''}`);
      const tampered = await runtimeModule.verifySignedManifest({ ...doc, __tampered: 1 }, storeJwks);
      assert(!tampered.ok, `Tampered ${path} unexpectedly passed verification`);
    }

    const runtime = runtimeModule.createAgentifyRuntime({ originBase: origin });
    runtime.slyData.set('otariApiKey', 'otari-mk-live-check-secret');
    runtime.slyData.set('paymentToken', 'tok_live_check_secret');

    const loaded = await runtime.loadFromOrigin(origin);
    assert(loaded.manifestVerification.ok && loaded.linksVerification.ok, 'Runtime loadFromOrigin signature check failed');

    const turn1 = await runtime.runPrompt('Assemble a creator desk kit under $650 and negotiate 12% off');
    assert(turn1.mode === 'deterministic_fastpath' && turn1.trace.tokens === 0, 'Expected zero-token deterministic fast-path');
    assert(runtime.getCartTotals().itemCount >= 2, 'Expected kit items added to cart');

    await runtime.runPrompt('search otari-mk-live-check-secret');
    assert(
      !runtime.getTraces()[0].query.includes('otari-mk-live-check-secret'),
      'sly_data secret leaked into public trace query',
    );

    const approval = await runtime.prepareCheckoutApproval();
    const unapproved = await runtime.approveAndFinalizeCheckout(approval.quote, null);
    assert(!unapproved.ok && unapproved.code === 'MISSING_MANDATE', 'Checkout without AP2 mandate must fail');

    const forgedQuote = { ...approval.quote, totalCents: 1 };
    const forgedMandates = await runtimeModule.createUserApprovalMandates(forgedQuote, 'Forged Card');
    const forgedAttempt = await runtime.approveAndFinalizeCheckout(forgedQuote, forgedMandates);
    assert(!forgedAttempt.ok && forgedAttempt.code === 'QUOTE_HASH_MISMATCH', 'Forged quote must be rejected');

    const mandates = await runtimeModule.createUserApprovalMandates(approval.quote, 'VerifyDist Demo Card');
    const [raceA, raceB] = await Promise.all([
      runtime.approveAndFinalizeCheckout(approval.quote, mandates),
      runtime.approveAndFinalizeCheckout(approval.quote, mandates),
    ]);
    assert([raceA.ok, raceB.ok].filter(Boolean).length === 1, 'Concurrent AP2 replay must allow exactly one order');
    const winner = raceA.ok ? raceA : raceB;

    const replayAttempt = await runtime.approveAndFinalizeCheckout(approval.quote, mandates);
    assert(!replayAttempt.ok, 'Replayed AP2 mandate after cart reset must fail');
    const replayCheck = await runtimeModule.verifyApprovalMandates(
      approval.quote,
      mandates,
      new Set(runtime.getUsedNonces()),
    );
    assert(!replayCheck.ok && replayCheck.code === 'REPLAYED_NONCE', 'Replayed AP2 mandate nonce must fail verifyApprovalMandates');

    let peerBlocked = false;
    try {
      await runtime.fetchPeerShippingQuotes();
    } catch {
      peerBlocked = true;
    }
    assert(peerBlocked, 'Unconsented peer call must be blocked');

    await runtime.peers.grantConsent('swiftship_logistics');
    const quotes = await runtime.fetchPeerShippingQuotes();
    const report = runtime.peers.getLastFirewallReport();
    assert(quotes.length === 4, `Expected default + 3 SwiftShip quotes, got ${quotes.length}`);
    assert(!JSON.stringify(report.allowedPayload).includes('otari-mk-live-check-secret'), 'sly_data Otari key leaked to peer payload');
    assert(!JSON.stringify(report.allowedPayload).includes('tok_live_check_secret'), 'sly_data paymentToken leaked to peer payload');

    process.stdout.write(
      JSON.stringify(
        {
          status: 'PASS',
          endpointsVerified: requiredPaths.length,
          runtimeBytesRaw: runtimeSource.length,
          privateScalarsChecked: knownPrivateScalars.length,
          orderId: winner.receipt.orderId,
          quoteHash: approval.quote.quoteHash,
          peerQuotesReturned: quotes.length,
          slyDataRedactedKeys: report.redactedKeys,
          concurrentReplayBlocked: true,
          forgedQuoteBlocked: true,
          traceSecretRedacted: true,
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    server.close();
  }
}

void main();
