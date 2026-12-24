import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = resolve(ROOT, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.hocon': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function startStaticServer() {
  const realDist = realpathSync(DIST_DIR);
  return new Promise((resolveServer, rejectServer) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const rel = reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.slice(1);
      const target = resolve(realDist, rel);
      if (target !== realDist && !target.startsWith(realDist + sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      try {
        const realTarget = realpathSync(target);
        if (realTarget !== realDist && !realTarget.startsWith(realDist + sep)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (!statSync(realTarget).isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const body = readFileSync(realTarget);
        const contentType =
          reqUrl.pathname === '/.well-known/ucp'
            ? 'application/json; charset=utf-8'
            : reqUrl.pathname === '/.well-known/ai-catalog.json'
              ? 'application/ai-catalog+json; charset=utf-8'
              : MIME_TYPES[extname(realTarget)] ?? 'application/octet-stream';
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
    server.on('error', rejectServer);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        rejectServer(new Error('Invalid server address'));
        return;
      }
      resolveServer({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function parseArgs(argv) {
  let useDist = false;
  let targetUrl = '';
  let jsonOutput = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dist') {
      useDist = true;
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--url') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('--url requires a non-flag URL argument');
      }
      targetUrl = next;
      i += 1;
    } else if (arg.startsWith('--url=')) {
      const val = arg.slice('--url='.length);
      if (!val) throw new Error('--url= requires a URL value');
      targetUrl = val;
    } else {
      throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }
  if (useDist && targetUrl) {
    throw new Error('Specify either --dist or --url, not both');
  }
  if (!useDist && !targetUrl) {
    throw new Error('Usage: node scripts/oaw-check.mjs (--dist | --url https://site.example) [--json]');
  }
  return { useDist, targetUrl, jsonOutput };
}

function printTable(report) {
  process.stdout.write(
    `Open Agentic Web (OAW 0.3) Conformance Audit — ${report.origin}\n` +
      `Stage 1: ${report.stageOnePass ? 'PASS' : 'FAIL'} · Score: ${report.passedCount}/${report.totalCount} (${report.scorePct}%)\n\n`,
  );
  for (const check of report.checks) {
    const badge = check.status === 'pass' ? 'PASS' : check.status === 'info' ? 'INFO' : 'FAIL';
    const stageTag = check.stageOneRequired ? ' [Stage 1]' : '';
    process.stdout.write(`  [${badge}] ${check.label}${stageTag}\n         ${check.detail}\n`);
  }
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
    return;
  }

  let runtimeMod;
  try {
    runtimeMod = await import(pathToFileURL(resolve(DIST_DIR, 'runtime.js')).href);
  } catch {
    process.stderr.write('dist/runtime.js is missing. Run `npm run build` first.\n');
    process.exitCode = 2;
    return;
  }

  let server = null;
  let origin = opts.targetUrl;

  if (opts.useDist) {
    const started = await startStaticServer();
    server = started.server;
    origin = started.origin;
  }

  try {
    const report = await runtimeMod.auditAgenticSite(origin, undefined, { allowLocalhost: opts.useDist });
    if (opts.jsonOutput) {
      process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    } else {
      printTable(report);
    }
    if (!report.stageOnePass || report.passedCount !== report.totalCount) {
      process.exitCode = 1;
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (opts.jsonOutput) {
      process.stdout.write(JSON.stringify({ error: msg }, null, 2) + '\n');
    } else {
      process.stderr.write(`Conformance audit error: ${msg}\n`);
    }
    process.exitCode = 2;
  } finally {
    server?.closeAllConnections?.();
    server?.close();
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
