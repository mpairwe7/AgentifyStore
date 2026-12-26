import { useId, useRef, useState } from 'react';
import { Check, Copy, Download, Plus, ShieldCheck, Trash2, Wand2 } from 'lucide-react';
import { useClipboardCopy } from '../hooks/useClipboardCopy';
import { useRovingKeys } from '../hooks/useRovingKeys';
import {
  generateAgenticStoreKit,
  type GeneratedStoreKit,
  type GeneratorProductInput,
} from '../runtime/generator';
import { downloadJsonFile } from '../utils/download';
import { sanitizeDomId } from '../utils/ui';

interface EditableProductRow extends GeneratorProductInput {
  readonly id: string;
}

const INITIAL_PRODUCTS: readonly EditableProductRow[] = [
  { id: 'row-1', name: 'Pour-Over Ceramic Dripper', category: 'brewing', priceCents: 4800, minFloorCents: 4100 },
  { id: 'row-2', name: 'Precision Gooseneck Kettle', category: 'brewing', priceCents: 12900, minFloorCents: 11000 },
];

function serializeInputs(
  storeName: string,
  domain: string,
  description: string,
  maxDiscountPct: number,
  currency: 'USD' | 'EUR' | 'GBP',
  products: readonly EditableProductRow[],
): string {
  return JSON.stringify({
    storeName,
    domain,
    description,
    maxDiscountPct,
    currency,
    products: products.map(({ name, category, priceCents, minFloorCents }) => ({
      name,
      category,
      priceCents,
      minFloorCents,
    })),
  });
}

export function StoreGeneratorPanel() {
  const [storeName, setStoreName] = useState('RoastLab Gear');
  const [domain, setDomain] = useState('https://roastlab.example');
  const [description, setDescription] = useState(
    'Specialty coffee brewing hardware storefront with floor-safe bundle negotiation and AP2 checkout approval.',
  );
  const [maxDiscountPct, setMaxDiscountPct] = useState(15);
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP'>('USD');
  const [products, setProducts] = useState<EditableProductRow[]>([...INITIAL_PRODUCTS]);
  const [kit, setKit] = useState<GeneratedStoreKit | null>(null);
  const [generatedSnapshot, setGeneratedSnapshot] = useState<string | null>(null);
  const [activeFile, setActiveFile] = useState('agent-manifest.json');
  const { copied, copyError, copy: copyFile, reset: resetCopy } = useClipboardCopy();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextRowIdRef = useRef(3);
  const panelPrefix = useId();

  const currentSnapshot = serializeInputs(storeName, domain, description, maxDiscountPct, currency, products);
  const isStale = kit !== null && generatedSnapshot !== currentSnapshot;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    resetCopy();
    try {
      const payloadProducts: GeneratorProductInput[] = products.map(({ name, category, priceCents, minFloorCents }) => ({
        name,
        category,
        priceCents,
        minFloorCents,
      }));
      const result = await generateAgenticStoreKit({
        storeName,
        domain,
        description,
        maxDiscountPct,
        currency,
        products: payloadProducts,
      });
      setKit(result);
      setGeneratedSnapshot(currentSnapshot);
      setActiveFile('agent-manifest.json');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const updateProduct = (id: string, patch: Partial<GeneratorProductInput>) => {
    setProducts((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const addProductRow = () => {
    const id = `row-${nextRowIdRef.current}`;
    nextRowIdRef.current += 1;
    setProducts((prev) => [
      ...prev,
      { id, name: 'New Item', category: 'general', priceCents: 5000, minFloorCents: 4250 },
    ]);
  };

  const fileEntries = kit ? Object.entries(kit.files) : [];
  const filePaths = fileEntries.map(([path]) => path);
  const activeContent = kit?.files[activeFile] ?? '';
  const activeTabDomId = `${panelPrefix}-tab-${sanitizeDomId(activeFile)}`;
  const activePanelDomId = `${panelPrefix}-panel`;
  const { registerRef: registerFileTabRef, handleKeyDown: handleFileTabKeyDown } = useRovingKeys(
    filePaths,
    setActiveFile,
  );

  return (
    <section aria-label="Agentify Any Store generator" className="space-y-6">
      <div className="rounded-xl border border-line bg-surface p-5 shadow-xs">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Agentify Any Store Generator</h1>
        <p className="mt-1 max-w-[68ch] text-sm text-ink-muted">
          Turn any e-commerce catalog into a signed Open Agentic Web (OAW 0.3), A2A v1.0, UCP 2026-08-25, and Neuro SAN starter kit entirely in your browser. Zero private keys leave this device.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[440px_minmax(0,1fr)]">
        <form onSubmit={(e) => void handleGenerate(e)} className="space-y-4 rounded-xl border border-line bg-surface p-5 shadow-xs">
          <div className="space-y-3">
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-ink">Store Name</span>
              <input
                type="text"
                value={storeName}
                maxLength={80}
                onChange={(e) => setStoreName(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 text-sm text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-ink">Public HTTPS Origin</span>
              <input
                type="text"
                value={domain}
                maxLength={253}
                onChange={(e) => setDomain(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 font-mono text-xs text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-ink">Store Description</span>
              <textarea
                rows={3}
                value={description}
                maxLength={400}
                onChange={(e) => setDescription(e.target.value)}
                required
                className="w-full rounded-lg border border-control-border bg-canvas px-3 py-2 text-sm leading-relaxed text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-ink">Currency</span>
                <select
                  value={currency}
                  onChange={(e) => {
                    const value = e.target.value;
                    setCurrency(value === 'EUR' || value === 'GBP' ? value : 'USD');
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 text-sm text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                </select>
              </label>

              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-ink">Max Discount %</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={maxDiscountPct}
                  onChange={(e) => setMaxDiscountPct(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-lg border border-control-border bg-canvas px-3 text-sm tabular-nums text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                />
              </label>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-line pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Catalog Items ({products.length})</span>
              <button
                type="button"
                onClick={addProductRow}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-control-border bg-canvas px-3 text-xs font-semibold text-ink hover:border-brand"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Item
              </button>
            </div>

            <div className="space-y-2.5">
              {products.map((item) => (
                <div key={item.id} className="space-y-2 rounded-lg border border-line bg-canvas/50 p-2.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_44px] items-end gap-2">
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Name</span>
                      <input
                        type="text"
                        maxLength={80}
                        value={item.name}
                        onChange={(e) => updateProduct(item.id, { name: e.target.value })}
                        className="mt-0.5 min-h-[44px] w-full rounded-md border border-control-border bg-surface px-2.5 text-xs text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={products.length <= 1}
                      onClick={() => setProducts((prev) => prev.filter((row) => row.id !== item.id))}
                      aria-label={`Remove ${item.name}`}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-control-border bg-surface text-ink-subtle hover:border-danger hover:text-danger-ink disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_88px_88px]">
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Category</span>
                      <input
                        type="text"
                        maxLength={40}
                        value={item.category}
                        onChange={(e) => updateProduct(item.id, { category: e.target.value })}
                        className="mt-0.5 min-h-[44px] w-full rounded-md border border-control-border bg-surface px-2.5 text-xs text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Price ¢</span>
                      <input
                        type="number"
                        min={1}
                        value={item.priceCents}
                        onChange={(e) => updateProduct(item.id, { priceCents: Number(e.target.value) })}
                        className="mt-0.5 min-h-[44px] w-full rounded-md border border-control-border bg-surface px-2.5 text-xs tabular-nums text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Floor ¢</span>
                      <input
                        type="number"
                        min={1}
                        value={item.minFloorCents}
                        onChange={(e) => updateProduct(item.id, { minFloorCents: Number(e.target.value) })}
                        className="mt-0.5 min-h-[44px] w-full rounded-md border border-control-border bg-surface px-2.5 text-xs tabular-nums text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={generating}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover disabled:opacity-60"
          >
            <Wand2 className="h-4 w-4" aria-hidden="true" />
            {generating ? 'Compiling & Signing Ed25519 Kit…' : 'Generate & Ed25519-Sign Kit'}
          </button>
        </form>

        <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
          {!kit ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <Wand2 className="h-8 w-8 text-ink-subtle" aria-hidden="true" />
              <p className="mt-3 text-base font-semibold text-ink">Ready to generate your agentic kit</p>
              <p className="mt-1 max-w-md text-sm text-ink-muted">
                Produces a validated Neuro SAN HOCON network plus Ed25519-signed OAW 0.3, A2A v1.0, and UCP 2026-08-25 manifests with public-only JWKS.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-canvas px-4 py-3">
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${isStale ? 'text-negotiate-ink' : 'text-brand-ink'}`}>
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isStale ? 'Inputs changed — regenerate to update signatures' : 'Ed25519 Self-Verified'} · {kit.compiledAgentCount} agents, {kit.compiledToolCount} tools · kid: {kit.kid}
                  </span>
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyFile(activeContent)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-control-border bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-brand" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy File'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadJsonFile('agentic-store-kit.json', {
                        kid: kit.kid,
                        embedSnippet: kit.embedSnippet,
                        files: kit.files,
                      })
                    }
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-brand px-3 text-xs font-semibold text-brand-on transition-colors hover:bg-brand-hover"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download Bundle
                  </button>
                </div>
              </div>
              {copyError && (
                <p role="alert" className="border-b border-danger-border bg-danger-soft px-4 py-2 text-xs text-danger-ink">
                  {copyError}
                </p>
              )}

              <div
                className="flex flex-nowrap gap-1 overflow-x-auto border-b border-line bg-canvas p-2"
                role="tablist"
                aria-label="Generated kit files"
              >
                {fileEntries.map(([path], idx) => {
                  const active = activeFile === path;
                  return (
                    <button
                      key={path}
                      id={`${panelPrefix}-tab-${sanitizeDomId(path)}`}
                      ref={registerFileTabRef(path)}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={activePanelDomId}
                      tabIndex={active ? 0 : -1}
                      onClick={() => setActiveFile(path)}
                      onKeyDown={(e) => handleFileTabKeyDown(e, idx)}
                      className={`min-h-[44px] shrink-0 rounded-md px-3 font-mono text-xs font-medium transition-colors duration-[var(--duration-fast)] ${
                        active
                          ? 'border border-control-border bg-surface text-ink'
                          : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      {path}
                    </button>
                  );
                })}
              </div>

              <div
                id={activePanelDomId}
                role="tabpanel"
                aria-labelledby={activeTabDomId}
                className="flex flex-1 flex-col"
              >
                <pre
                  tabIndex={0}
                  role="region"
                  aria-label={`Generated file ${activeFile}`}
                  className="max-h-[420px] flex-1 overflow-auto bg-code-bg p-4 font-mono text-xs leading-relaxed text-code-ink"
                >
                  {activeContent}
                </pre>
              </div>

              <div className="space-y-1.5 border-t border-line bg-canvas p-4">
                <p className="text-xs font-semibold text-ink">Drop-In HTML Embed Snippet</p>
                <pre
                  tabIndex={0}
                  role="region"
                  aria-label="HTML embed snippet"
                  className="overflow-x-auto rounded-lg bg-code-bg p-3 font-mono text-[11px] text-code-accent"
                >
                  {kit.embedSnippet}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
