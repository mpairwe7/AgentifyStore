import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRef, useState } from 'react';
import { App } from '../src/App';
import { CartDrawer } from '../src/components/CartDrawer';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { ProductArtwork } from '../src/components/ProductArtwork';
import { ProtocolInspectorPanel } from '../src/components/ProtocolInspectorPanel';
import { StoreGeneratorPanel } from '../src/components/StoreGeneratorPanel';
import { ThemeToggle } from '../src/components/ThemeToggle';
import { ToastRegion, type ToastItem } from '../src/components/ToastRegion';
import { useDialogFocus } from '../src/hooks/useDialogFocus';
import { AgentifyRuntime } from '../src/runtime/orchestrator';
import type { ShippingQuote } from '../src/domain/types';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = resolve(ROOT, 'public');

interface DtcgDocument {
  primitive: { color: Record<string, { $value: string }> };
  semantic: Record<'light' | 'dark', Record<string, { $value: string }>>;
}

function loadDtcg(): DtcgDocument {
  return JSON.parse(readFileSync(resolve(ROOT, 'src/design-system/tokens.dtcg.json'), 'utf-8')) as DtcgDocument;
}

function resolveColorValue(raw: string, dtcg: DtcgDocument): string {
  const match = /^\{primitive\.color\.([^}]+)\}$/.exec(raw);
  if (!match) return raw;
  const key = match[1];
  return (key ? dtcg.primitive.color[key]?.$value : undefined) ?? raw;
}

function extractCssColorVars(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of block.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/gi)) {
    const key = match[1];
    const value = match[2];
    if (key && value) out[key] = value.trim().toLowerCase();
  }
  return out;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function createStaticFetchMock() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input).replace(/^https?:\/\/[^/]+/, '');
    const normalized = url.startsWith('/') ? url.slice(1) : url;
    try {
      const content = readFileSync(resolve(PUBLIC_DIR, normalized), 'utf-8');
      return new Response(content, {
        status: 200,
        headers: {
          'Content-Type': normalized.endsWith('.hocon') ? 'text/plain' : 'application/json',
        },
      });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

describe('W3C DTCG 2025.10 tokens, CSS parity & WCAG 2.2 AA contrast', () => {
  it('meets WCAG 2.2 AA contrast across all light and dark token pairs including hover states', () => {
    const dtcg = loadDtcg();
    const pairs: readonly [string, string, number][] = [
      ['ink', 'canvas', 4.5],
      ['ink', 'surface', 4.5],
      ['ink', 'surface-muted', 4.5],
      ['ink-muted', 'canvas', 4.5],
      ['ink-muted', 'surface', 4.5],
      ['ink-muted', 'surface-muted', 4.5],
      ['ink-subtle', 'canvas', 4.5],
      ['ink-subtle', 'surface', 4.5],
      ['ink-subtle', 'surface-muted', 4.5],
      ['brand-on', 'brand', 4.5],
      ['brand-on', 'brand-hover', 4.5],
      ['brand-ink', 'brand-soft', 4.5],
      ['brand-ink', 'brand-soft-hover', 4.5],
      ['brand-ink', 'surface', 4.5],
      ['negotiate-on', 'negotiate', 4.5],
      ['negotiate-on', 'negotiate-hover', 4.5],
      ['negotiate-ink', 'negotiate-soft', 4.5],
      ['negotiate-ink', 'negotiate-soft-hover', 4.5],
      ['negotiate-ink', 'surface', 4.5],
      ['danger-on', 'danger', 4.5],
      ['danger-ink', 'danger-soft', 4.5],
      ['danger-ink', 'danger-soft-hover', 4.5],
      ['danger-ink', 'surface', 4.5],
      ['control-border', 'canvas', 3.0],
      ['control-border', 'surface', 3.0],
      ['code-ink', 'code-bg', 4.5],
      ['code-accent', 'code-bg', 4.5],
      ['code-warn', 'code-bg', 4.5],
    ];

    for (const mode of ['light', 'dark'] as const) {
      const tokens = dtcg.semantic[mode];
      for (const [fg, bg, min] of pairs) {
        const fgHex = resolveColorValue(tokens[fg]?.$value ?? '', dtcg);
        const bgHex = resolveColorValue(tokens[bg]?.$value ?? '', dtcg);
        expect(fgHex, `${mode}.${fg}`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(bgHex, `${mode}.${bg}`).toMatch(/^#[0-9a-f]{6}$/i);
        const ratio = contrastRatio(fgHex, bgHex);
        expect(ratio, `${mode} ${fg} on ${bg} (${ratio.toFixed(2)}:1)`).toBeGreaterThanOrEqual(min);
      }
    }
  });

  it('keeps src/index.css @theme and both dark blocks in exact parity with tokens.dtcg.json', () => {
    const dtcg = loadDtcg();
    const css = readFileSync(resolve(ROOT, 'src/index.css'), 'utf-8');
    const themeBlock = /@theme\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    const mediaDarkBlock = /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([\s\S]*?)\n  \}\n\}/.exec(css)?.[1] ?? '';
    const attrDarkBlock = /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';

    const cssLight = extractCssColorVars(themeBlock);
    const cssDarkMedia = extractCssColorVars(mediaDarkBlock);
    const cssDarkAttr = extractCssColorVars(attrDarkBlock);

    expect(cssDarkMedia).toEqual(cssDarkAttr);

    for (const [name, entry] of Object.entries(dtcg.semantic.light)) {
      const expected = resolveColorValue(entry.$value, dtcg).toLowerCase();
      expect(cssLight[name], `light --color-${name}`).toBe(expected);
    }
    for (const [name, entry] of Object.entries(dtcg.semantic.dark)) {
      const expected = resolveColorValue(entry.$value, dtcg).toLowerCase();
      const lightFallback = resolveColorValue(dtcg.semantic.light[name]?.$value ?? '', dtcg).toLowerCase();
      const actual = cssDarkAttr[name] ?? lightFallback;
      expect(actual, `dark --color-${name}`).toBe(expected);
    }
  });

  it('keeps inline theme script SHA-256 hash matched across index.html, vercel.json, and lighthouse-audit.mjs', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf-8');
    const inlineScript = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    expect(inlineScript.length).toBeGreaterThan(0);
    const digest = `'sha256-${createHash('sha256').update(inlineScript, 'utf-8').digest('base64')}'`;

    const vercelConfig = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf-8')) as {
      headers: { headers: { key: string; value: string }[] }[];
    };
    const vercelCsp = vercelConfig.headers
      .flatMap((rule) => rule.headers)
      .find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    expect(vercelCsp).toContain(digest);
    expect(vercelCsp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(vercelCsp).not.toContain('upgrade-insecure-requests');

    const lhScript = readFileSync(resolve(ROOT, 'scripts/lighthouse-audit.mjs'), 'utf-8');
    expect(lhScript).toContain(digest);
    expect(lhScript).toContain(vercelCsp);
    expect(lhScript).not.toContain('upgrade-insecure-requests');
  });

  it('contains zero raw hex literals, focus:outline-none, or dark-breaking classes in UI source', () => {
    const componentsDir = resolve(ROOT, 'src/components');
    const hooksDir = resolve(ROOT, 'src/hooks');
    const files = [
      resolve(ROOT, 'src/App.tsx'),
      ...readdirSync(componentsDir)
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => resolve(componentsDir, f)),
      ...readdirSync(hooksDir)
        .filter((f) => f.endsWith('.ts'))
        .map((f) => resolve(hooksDir, f)),
    ];

    for (const file of files) {
      const text = readFileSync(file, 'utf-8');
      expect(text, `raw hex in ${file}`).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
      expect(text, `focus:outline-none in ${file}`).not.toContain('focus:outline-none');
      expect(text, `text-emerald-950 in ${file}`).not.toContain('text-emerald-950');
      expect(text, `text-red-950 in ${file}`).not.toContain('text-red-950');
      expect(text, `text-red-900 in ${file}`).not.toContain('text-red-900');
      expect(text, `bg-white/80 in ${file}`).not.toContain('bg-white/80');
    }
  });
});

describe('Adaptive theming, APG patterns, dialog inert lock & resilience', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.localStorage.clear();
    delete document.documentElement.dataset['theme'];
    document.body.style.overflow = '';
    vi.restoreAllMocks();
  });

  it('renders skip link, main landmark, ThemeToggle persistence, and Add to Cart toast', async () => {
    globalThis.fetch = createStaticFetchMock() as unknown as typeof fetch;
    const user = userEvent.setup();
    render(<App />);

    const skipLink = screen.getByRole('link', { name: /Skip to main content/i });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(document.getElementById('main-content')?.tagName).toBe('MAIN');

    const darkButtons = screen.getAllByRole('radio', { name: /Dark theme/i });
    await user.click(darkButtons[0]!);
    await waitFor(() => {
      expect(document.documentElement.dataset['theme']).toBe('dark');
      expect(window.localStorage.getItem('agentifystore:theme')).toBe('dark');
    });

    const addButtons = screen.getAllByRole('button', { name: /^Add to Cart$/i });
    await user.click(addButtons[0]!);
    expect(await screen.findByText(/Added .+ to cart/i)).toBeInTheDocument();
  });

  it('supports APG ArrowRight/ArrowLeft roving keys in ThemeToggle', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ThemeToggle preference="system" onChange={onChange} />);

    const systemRadio = screen.getByRole('radio', { name: /System theme/i });
    const darkRadio = screen.getByRole('radio', { name: /Dark theme/i });
    const lightRadio = screen.getByRole('radio', { name: /Light theme/i });

    expect(systemRadio).toHaveAttribute('tabIndex', '0');
    expect(darkRadio).toHaveAttribute('tabIndex', '-1');

    systemRadio.focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith('dark');
    expect(darkRadio).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith('light');
    expect(lightRadio).toHaveFocus();
  });

  it('recovers cleanly via ErrorBoundary Try Again button', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function FlakyChild() {
      if (shouldThrow) throw new Error('Simulated panel crash');
      return <p>Panel recovered</p>;
    }

    render(
      <ErrorBoundary label="Test Panel">
        <FlakyChild />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Simulated panel crash');
    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: /Try Again/i }));
    expect(screen.getByText('Panel recovered')).toBeInTheDocument();
  });

  it('exposes APG radiogroup keyboard nav for shipping quotes in CartDrawer', async () => {
    const user = userEvent.setup();
    const onSelectShipping = vi.fn();
    const runtime = new AgentifyRuntime();
    runtime.addToCart('prod_edge_node_x4', 1);
    const totals = runtime.getCartTotals();
    const quotes: ShippingQuote[] = [
      { id: 'std', provider: 'Store', label: 'Standard', etaDays: 5, priceCents: 0, carbonGrams: 120, source: 'default_store' },
      { id: 'air', provider: 'SwiftShip', label: 'Express Air', etaDays: 2, priceCents: 1800, carbonGrams: 800, source: 'peer_swiftship' },
    ];

    render(
      <CartDrawer
        open
        onClose={() => {}}
        totals={totals}
        shippingQuotes={quotes}
        selectedShipping={quotes[0]!}
        negotiationHistory={[]}
        onSelectShipping={onSelectShipping}
        onSetQuantity={() => {}}
        onRemoveItem={() => {}}
        onNegotiate={() => {}}
        onProceedToApproval={() => {}}
      />,
    );

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');

    radios[0]!.focus();
    await user.keyboard('{ArrowDown}');
    expect(onSelectShipping).toHaveBeenCalledWith('air');
    expect(radios[1]).toHaveFocus();
  });

  it('supports W3C APG tablist navigation in ProtocolInspectorPanel and StoreGeneratorPanel', async () => {
    globalThis.fetch = createStaticFetchMock() as unknown as typeof fetch;
    const user = userEvent.setup();
    const { unmount } = render(<ProtocolInspectorPanel webMcpStatus={null} />);

    const firstTab = screen.getByRole('tab', { name: /OAW Manifest/i });
    const secondTab = screen.getByRole('tab', { name: /links\.json/i });
    const lastTab = screen.getByRole('tab', { name: /AgentFacts/i });

    firstTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(secondTab).toHaveAttribute('aria-selected', 'true');
    expect(secondTab).toHaveFocus();

    await user.keyboard('{End}');
    expect(lastTab).toHaveAttribute('aria-selected', 'true');
    expect(lastTab).toHaveFocus();

    await user.keyboard('{Home}');
    expect(firstTab).toHaveAttribute('aria-selected', 'true');
    expect(firstTab).toHaveFocus();
    unmount();

    render(<StoreGeneratorPanel />);
    await user.click(screen.getByRole('button', { name: /Generate & Ed25519-Sign Kit/i }));
    const genTabs = await screen.findAllByRole('tab');
    expect(genTabs.length).toBeGreaterThanOrEqual(4);
    expect(genTabs[0]!.id).not.toMatch(/[/.]/);
    genTabs[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(genTabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(genTabs[1]).toHaveFocus();
  });

  it('keeps #app-shell inert and Escape suppressed when closeDisabled toggles', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    function DialogHarness() {
      const [open, setOpen] = useState(false);
      const [locked, setLocked] = useState(false);
      const ref = useRef<HTMLDivElement | null>(null);
      useDialogFocus(open, ref, () => {
        onClose();
        setOpen(false);
      }, { closeDisabled: locked });
      return (
        <div>
          <div id="app-shell">
            <button type="button" onClick={() => setOpen(true)}>
              Open Dialog
            </button>
          </div>
          {open && (
            <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Test dialog">
              <button type="button" onClick={() => setLocked(true)}>
                Start Signing
              </button>
              <button type="button" onClick={() => setOpen(false)}>
                Close Dialog
              </button>
            </div>
          )}
        </div>
      );
    }

    render(<DialogHarness />);
    const shell = document.getElementById('app-shell');
    expect(shell).not.toHaveAttribute('inert');

    await user.click(screen.getByRole('button', { name: 'Open Dialog' }));
    expect(document.body.style.overflow).toBe('hidden');
    expect(shell).toHaveAttribute('inert');

    await user.click(screen.getByRole('button', { name: 'Start Signing' }));
    expect(document.body.style.overflow).toBe('hidden');
    expect(shell).toHaveAttribute('inert');

    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Close Dialog' }));
    expect(document.body.style.overflow).toBe('');
    expect(shell).not.toHaveAttribute('inert');
  });

  it('keeps ToastRegion live container mounted when idle and renders updates cleanly', () => {
    const initial: ToastItem | null = null;
    const { rerender } = render(<ToastRegion toast={initial} onDismiss={() => {}} />);
    const status = screen.getByRole('status');
    expect(status).toBeInTheDocument();

    rerender(<ToastRegion toast={{ id: 1, text: 'Added item' }} onDismiss={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent('Added item');
  });

  it('generates unique SVG pattern IDs across concurrent ProductArtwork instances', () => {
    const { container } = render(
      <>
        <ProductArtwork variant="compute-cube" />
        <ProductArtwork variant="compute-cube" />
      </>,
    );
    const ids = [...container.querySelectorAll('pattern')].map((el) => el.getAttribute('id'));
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('restores original light meta theme-color when switching dark -> system', async () => {
    const lightMeta = document.createElement('meta');
    lightMeta.setAttribute('name', 'theme-color');
    lightMeta.setAttribute('data-theme-color', 'light');
    lightMeta.setAttribute('data-default', '#f8fafc');
    lightMeta.setAttribute('content', '#0b1120');
    document.head.appendChild(lightMeta);

    window.localStorage.setItem('agentifystore:theme', 'dark');
    globalThis.fetch = createStaticFetchMock() as unknown as typeof fetch;
    const user = userEvent.setup();
    try {
      render(<App />);
      await waitFor(() => {
        expect(document.documentElement.dataset['theme']).toBe('dark');
        expect(lightMeta.getAttribute('content')).toBe('#0b1120');
      });

      const systemRadios = screen.getAllByRole('radio', { name: /System theme/i });
      await user.click(systemRadios[0]!);
      await waitFor(() => {
        expect(document.documentElement.dataset['theme']).toBeUndefined();
        expect(lightMeta.getAttribute('content')).toBe('#f8fafc');
      });
    } finally {
      window.localStorage.removeItem('agentifystore:theme');
      lightMeta.remove();
    }
  });
});
