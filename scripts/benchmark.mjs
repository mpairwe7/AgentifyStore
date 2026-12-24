import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { cpus, loadavg } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = resolve(ROOT, 'dist');
const RUNS_PER_SIDE = 9;
const OPS_PER_TRIAL = 25;

const MIME_TYPES = {
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.hocon': 'text/plain; charset=utf-8',
};

function startServer() {
  return new Promise((resolveServer) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const target = resolve(DIST_DIR, reqUrl.pathname.slice(1));
      if (target !== DIST_DIR && !target.startsWith(DIST_DIR + sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      try {
        const body = readFileSync(target);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[extname(target)] ?? 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Invalid address');
      resolveServer({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return {
    medianMs: Number(median.toFixed(3)),
    minMs: Number(sorted[0].toFixed(3)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(3)),
    runs: values.map((v) => Number(v.toFixed(3))),
  };
}

function measureBundleSizes() {
  const runtimeRaw = readFileSync(resolve(DIST_DIR, 'runtime.js'));
  const assetsDir = resolve(DIST_DIR, 'assets');
  const assets = readdirSync(assetsDir).map((name) => {
    const raw = readFileSync(resolve(assetsDir, name));
    return {
      file: `assets/${name}`,
      rawBytes: raw.length,
      gzipBytes: gzipSync(raw).length,
    };
  });
  return {
    runtime: {
      file: 'runtime.js',
      rawBytes: runtimeRaw.length,
      gzipBytes: gzipSync(runtimeRaw).length,
    },
    assets,
  };
}

async function main() {
  const runtimeMod = await import(pathToFileURL(resolve(DIST_DIR, 'runtime.js')).href);
  const { server, origin } = await startServer();

  try {
    const sideA = [];
    const sideB = [];
    let errorsA = 0;
    let errorsB = 0;
    let workA = 0;
    let workB = 0;

    const warmA = runtimeMod.createAgentifyRuntime({ originBase: origin });
    await warmA.runPrompt('Assemble a creator desk kit under $650 and negotiate 12% off');
    const warmPending = await warmA.prepareCheckoutApproval();
    const warmMandates = await runtimeMod.createUserApprovalMandates(warmPending.quote, 'Warmup Card');
    await warmA.approveAndFinalizeCheckout(warmPending.quote, warmMandates);

    const warmB = runtimeMod.createAgentifyRuntime({ originBase: origin });
    await warmB.loadFromOrigin(origin);

    for (let run = 0; run < RUNS_PER_SIDE; run += 1) {
      const startA = performance.now();
      for (let i = 0; i < OPS_PER_TRIAL; i += 1) {
        const rt = runtimeMod.createAgentifyRuntime({ originBase: origin });
        const turn = await rt.runPrompt('Assemble a creator desk kit under $650 and negotiate 12% off');
        const pending = await rt.prepareCheckoutApproval();
        const mandates = await runtimeMod.createUserApprovalMandates(pending.quote, 'Bench Card');
        const done = await rt.approveAndFinalizeCheckout(pending.quote, mandates);
        if (!done.ok || turn.trace.tokens !== 0) errorsA += 1;
        else workA += rt.getOrders().length;
      }
      sideA.push((performance.now() - startA) / OPS_PER_TRIAL);

      const startB = performance.now();
      for (let i = 0; i < OPS_PER_TRIAL; i += 1) {
        const rt = runtimeMod.createAgentifyRuntime({ originBase: origin });
        const loaded = await rt.loadFromOrigin(origin);
        if (!loaded.manifestVerification.ok || !loaded.linksVerification.ok) errorsB += 1;
        else workB += 2;
      }
      sideB.push((performance.now() - startB) / OPS_PER_TRIAL);
    }

    const report = {
      machine: {
        cores: cpus().length,
        loadAvg1m: Number(loadavg()[0].toFixed(2)),
        nodeVersion: process.version,
      },
      protocol: {
        runsPerSide: RUNS_PER_SIDE,
        opsPerTrial: OPS_PER_TRIAL,
        order: 'alternating A, B after full 1x warmup of both sides',
      },
      bundleSizes: measureBundleSizes(),
      results: {
        sideA_deterministicCommercePlusAp2: {
          ...stats(sideA),
          errors: errorsA,
          completedWorkCount: workA,
          expectedWorkCount: RUNS_PER_SIDE * OPS_PER_TRIAL,
          limiter: 'ECDSA P-256 Web Crypto keygen + sign + double verify + SHA-256 JCS hashing on single CPU core',
        },
        sideB_manifestBootstrapPlusEd25519: {
          ...stats(sideB),
          errors: errorsB,
          completedWorkCount: workB,
          expectedWorkCount: RUNS_PER_SIDE * OPS_PER_TRIAL * 2,
          limiter: 'Loopback HTTP fetch (4 artifacts) + 2x Ed25519 JWS verify + JCS canonicalization',
        },
      },
    };

    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } finally {
    server.close();
  }
}

void main();
