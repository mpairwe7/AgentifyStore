import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, posix, relative, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = resolve(ROOT, 'dist');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter((candidate) => typeof candidate === 'string' && candidate.length > 0);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.hocon': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.map',
  '.hocon',
  '.txt',
  '.xml',
  '.svg',
]);

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'sha256-QzUHUy6O5MlyzCEeq8xcDiCjRV0EQZ1FOuQYp1JgXuU='; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

function parseArgs(argv) {
  let useDist = false;
  let targetUrl = '';
  let minScore = 0;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dist') {
      useDist = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--url') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('--url requires a URL argument');
      }
      targetUrl = next;
      i += 1;
    } else if (arg.startsWith('--url=')) {
      targetUrl = arg.slice('--url='.length);
      if (!targetUrl) throw new Error('--url requires a non-empty URL');
    } else if (arg === '--min-score') {
      const raw = argv[i + 1];
      if (raw === undefined || raw.trim() === '') {
        throw new Error('--min-score must be a number between 0 and 100');
      }
      const next = Number(raw);
      if (!Number.isFinite(next) || next < 0 || next > 100) {
        throw new Error('--min-score must be a number between 0 and 100');
      }
      minScore = next;
      i += 1;
    } else if (arg.startsWith('--min-score=')) {
      const raw = arg.slice('--min-score='.length);
      if (raw.trim() === '') {
        throw new Error('--min-score must be a number between 0 and 100');
      }
      const next = Number(raw);
      if (!Number.isFinite(next) || next < 0 || next > 100) {
        throw new Error('--min-score must be a number between 0 and 100');
      }
      minScore = next;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (useDist === Boolean(targetUrl)) {
    throw new Error('Specify either --dist or --url <url>, not both');
  }
  if (targetUrl) {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('--url must use http:// or https://');
    }
  }

  return { useDist, targetUrl, minScore, json };
}

function findChromePath() {
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('Chrome/Chromium binary not found; set CHROME_PATH or install google-chrome');
}

function acceptsGzipEncoding(headerValue) {
  if (typeof headerValue !== 'string' || headerValue.trim() === '') return false;
  for (const part of headerValue.split(',')) {
    const [encodingRaw, ...params] = part.trim().split(';');
    const encoding = encodingRaw?.trim().toLowerCase();
    if (encoding !== 'gzip' && encoding !== '*') continue;
    let q = 1;
    for (const param of params) {
      const [k, v] = param.trim().split('=');
      if (k?.trim().toLowerCase() === 'q' && v !== undefined) {
        const parsed = Number(v.trim());
        q = Number.isFinite(parsed) ? parsed : 0;
      }
    }
    if (encoding === 'gzip') return q > 0;
  }
  return false;
}

function applyCorsHeaders(headers, canonicalPath) {
  if (
    canonicalPath === '/agent-manifest.json' ||
    canonicalPath === '/links.json' ||
    canonicalPath === '/runtime.js' ||
    canonicalPath.startsWith('/.well-known/')
  ) {
    headers['Access-Control-Allow-Origin'] = '*';
    if (canonicalPath !== '/.well-known/ucp' && canonicalPath !== '/.well-known/ai-catalog.json') {
      headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    }
    return;
  }
  if (
    (canonicalPath.startsWith('/networks/') && (canonicalPath.endsWith('.hocon') || canonicalPath.endsWith('.json'))) ||
    (canonicalPath.startsWith('/peers/') && canonicalPath.endsWith('.json'))
  ) {
    headers['Access-Control-Allow-Origin'] = '*';
  }
}

function resolveDistFile(pathname) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(pathname.split('?')[0] ?? '/');
  } catch {
    return { invalid: true };
  }
  if (cleanPath.includes('\0')) {
    return { invalid: true };
  }
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.slice(1);
  const candidate = resolve(DIST_DIR, rel);
  const distReal = realpathSync(DIST_DIR);

  const tryFile = (filePath) => {
    if (!existsSync(filePath)) return null;
    const real = realpathSync(filePath);
    if (real !== distReal && !real.startsWith(distReal + sep)) return null;
    if (!statSync(real).isFile()) return null;
    const canonicalPath = '/' + relative(distReal, real).replaceAll(sep, '/');
    return { file: real, pathname: canonicalPath };
  };

  const direct = tryFile(candidate);
  if (direct) return direct;

  const baseName = posix.basename(cleanPath);
  const isReserved =
    cleanPath === '/api' ||
    cleanPath.startsWith('/api/') ||
    cleanPath.startsWith('/.well-known/') ||
    cleanPath.startsWith('/networks/') ||
    cleanPath.startsWith('/peers/') ||
    cleanPath.startsWith('/assets/');
  if (!baseName.includes('.') && !isReserved) {
    const fallback = tryFile(resolve(DIST_DIR, 'index.html'));
    if (fallback) return fallback;
  }
  return null;
}

function startDistServer() {
  return new Promise((resolveServer, rejectServer) => {
    const server = createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        const resolved = resolveDistFile(reqUrl.pathname);
        if (resolved?.invalid) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Bad request');
          return;
        }
        if (!resolved) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        const rawBody = readFileSync(resolved.file);
        const ext = extname(resolved.file);
        const contentType =
          resolved.pathname === '/.well-known/ucp'
            ? 'application/json; charset=utf-8'
            : resolved.pathname === '/.well-known/ai-catalog.json'
              ? 'application/ai-catalog+json; charset=utf-8'
              : MIME_TYPES[ext] ?? 'application/octet-stream';

        const headers = {
          ...SECURITY_HEADERS,
          'Content-Type': contentType,
        };
        applyCorsHeaders(headers, resolved.pathname);
        if (resolved.pathname.startsWith('/assets/')) {
          headers['Cache-Control'] = 'public, max-age=31536000, immutable';
        } else {
          headers['Cache-Control'] = 'public, max-age=0, must-revalidate';
        }

        const isHead = req.method === 'HEAD';
        const isCompressible = COMPRESSIBLE_EXTENSIONS.has(ext) && rawBody.length >= 256;
        if (isCompressible) {
          headers['Vary'] = 'Accept-Encoding';
        }
        if (isCompressible && acceptsGzipEncoding(req.headers['accept-encoding'])) {
          const compressed = gzipSync(rawBody);
          headers['Content-Encoding'] = 'gzip';
          headers['Content-Length'] = String(compressed.length);
          res.writeHead(200, headers);
          res.end(isHead ? undefined : compressed);
          return;
        }
        headers['Content-Length'] = String(rawBody.length);
        res.writeHead(200, headers);
        res.end(isHead ? undefined : rawBody);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(error instanceof Error ? error.message : 'Server error');
      }
    });

    server.on('error', rejectServer);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        rejectServer(new Error('Unexpected server address'));
        return;
      }
      resolveServer({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

function summarizeReport(mode, lhr) {
  const categories = {};
  for (const key of ['performance', 'accessibility', 'best-practices', 'seo']) {
    const score = lhr.categories[key]?.score;
    categories[key] = typeof score === 'number' ? Math.round(score * 100) : null;
  }

  const pickMetric = (id) => ({
    numericValue:
      typeof lhr.audits[id]?.numericValue === 'number'
        ? Math.round(lhr.audits[id].numericValue * 100) / 100
        : null,
    displayValue: lhr.audits[id]?.displayValue ?? null,
    score: lhr.audits[id]?.score ?? null,
  });

  const metrics = {
    fcp: pickMetric('first-contentful-paint'),
    lcp: pickMetric('largest-contentful-paint'),
    tbt: pickMetric('total-blocking-time'),
    cls: pickMetric('cumulative-layout-shift'),
    si: pickMetric('speed-index'),
  };

  const failingAudits = Object.values(lhr.audits)
    .filter((audit) => audit.score !== null && audit.score < 1 && audit.scoreDisplayMode !== 'informative')
    .map((audit) => ({
      id: audit.id,
      title: audit.title,
      score: Math.round(audit.score * 100) / 100,
      displayValue: audit.displayValue ?? null,
    }))
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id));

  const consoleErrors = lhr.audits['errors-in-console']?.details?.items ?? [];

  return {
    mode,
    finalUrl: lhr.finalDisplayedUrl ?? lhr.finalUrl,
    categories,
    metrics,
    consoleErrorCount: consoleErrors.length,
    failingAudits,
  };
}

function formatTextReport(summaries, minScore) {
  const lines = [];
  for (const report of summaries) {
    lines.push(`\nLighthouse (${report.mode}) — ${report.finalUrl}`);
    lines.push(
      `  Scores: Performance ${report.categories.performance} | Accessibility ${report.categories.accessibility} | Best Practices ${report.categories['best-practices']} | SEO ${report.categories.seo}`,
    );
    lines.push(
      `  CWV: FCP ${report.metrics.fcp.displayValue ?? 'n/a'} | LCP ${report.metrics.lcp.displayValue ?? 'n/a'} | TBT ${report.metrics.tbt.displayValue ?? 'n/a'} | CLS ${report.metrics.cls.displayValue ?? 'n/a'} | SI ${report.metrics.si.displayValue ?? 'n/a'}`,
    );
    lines.push(`  Console errors: ${report.consoleErrorCount}`);
    if (report.failingAudits.length === 0) {
      lines.push('  Non-passing audits: none');
    } else {
      lines.push(`  Non-passing audits (${report.failingAudits.length}):`);
      for (const audit of report.failingAudits) {
        const extra = audit.displayValue ? ` (${audit.displayValue})` : '';
        lines.push(`    - [${audit.score}] ${audit.id}: ${audit.title}${extra}`);
      }
    }
  }
  if (minScore > 0) {
    lines.push(`\nThreshold check: minimum category score >= ${minScore}`);
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.useDist && !existsSync(DIST_DIR)) {
    throw new Error(`Missing build directory: ${DIST_DIR} (run npm run build first)`);
  }
  const chromePath = findChromePath();
  let serverInfo = null;
  let chrome = null;

  try {
    if (opts.useDist) {
      serverInfo = await startDistServer();
    }
    const url = opts.useDist ? serverInfo.url : opts.targetUrl;

    chrome = await launch({
      chromePath,
      chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });

    const commonFlags = {
      port: chrome.port,
      logLevel: 'error',
      output: 'json',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    };

    const mobileResult = await lighthouse(url, commonFlags);
    if (!mobileResult?.lhr) throw new Error('Lighthouse mobile run produced no report');

    const desktopResult = await lighthouse(url, commonFlags, desktopConfig);
    if (!desktopResult?.lhr) throw new Error('Lighthouse desktop run produced no report');

    const summaries = [
      summarizeReport('mobile', mobileResult.lhr),
      summarizeReport('desktop', desktopResult.lhr),
    ];

    const passedThreshold = summaries.every((summary) =>
      Object.values(summary.categories).every((score) => typeof score === 'number' && score >= opts.minScore),
    );

    if (opts.json) {
      process.stdout.write(JSON.stringify({ url, minScore: opts.minScore, passedThreshold, summaries }, null, 2) + '\n');
    } else {
      process.stdout.write(formatTextReport(summaries, opts.minScore));
    }

    if (!passedThreshold) {
      process.exitCode = 1;
    }
  } finally {
    if (chrome) {
      try {
        await chrome.kill();
      } catch (error) {
        process.stderr.write(`Chrome cleanup warning: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
    if (serverInfo) {
      try {
        serverInfo.server.closeAllConnections?.();
        await new Promise((resolveClose) => serverInfo.server.close(() => resolveClose()));
      } catch (error) {
        process.stderr.write(`Server cleanup warning: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
  }
}

main().catch((error) => {
  process.stderr.write(`lighthouse-audit error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
});
