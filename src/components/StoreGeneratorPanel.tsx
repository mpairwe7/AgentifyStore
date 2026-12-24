import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Plus, ShieldCheck, Trash2, Wand2 } from 'lucide-react';
import {
  generateAgenticStoreKit,
  type GeneratedStoreKit,
  type GeneratorProductInput,
} from '../runtime/generator';
import { downloadJsonFile } from '../utils/download';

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
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextRowIdRef = useRef(3);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const currentSnapshot = serializeInputs(storeName, domain, description, maxDiscountPct, currency, products);
  const isStale = kit !== null && generatedSnapshot !== currentSnapshot;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    setCopied(false);
    setCopyError(null);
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
  const activeContent = kit?.files[activeFile] ?? '';

  const handleCopy = async () => {
    if (!activeContent) return;
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopied(true);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopied(false);
      setCopyError('Clipboard access denied. Select the file text and copy manually.');
    }
  };

  return (
    <section aria-label="Agentify Any Store generator" className="space-y-6">
      <div className="rounded-xl border border-line bg-surface p-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Agentify Any Store Generator</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Turn any e-commerce catalog into a signed Open Agentic Web (OAW 0.3), A2A v1.0, UCP 2026-08-25, and Neuro SAN starter kit entirely in your browser. Zero private keys leave this device.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[440px_minmax(0,1fr)]">
        <form onSubmit={(e) => void handleGenerate(e)} className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <div className="space-y-3">
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-ink">Store Name</span>
              <input
                type="text"
                value={storeName}
                maxLength={80}
                onChange={(e) => setStoreName(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-brand focus:outline-none"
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
                className="min-h-[44px] w-full rounded-lg border border-line bg-canvas px-3 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-ink">Store Description</span>
              <textarea
                rows={2}
                value={description}
                maxLength={400}
                onChange={(e) => setDescription(e.target.value)}
                required
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-ink">Currency</span>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'USD' | 'EUR' | 'GBP')}
                  className="min-h-[44px] w-full rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-brand focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-lg border border-line bg-canvas px-3 text-sm tabular-nums text-ink focus:border-brand focus:outline-none"
                />
              </label>
            </div>
          </div>

          <div className="border-t border-line pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">Catalog Items ({products.length})</span>
              <button
                type="button"
                onClick={addProductRow}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-line bg-canvas px-2.5 text-xs font-semibold text-ink hover:border-brand"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Item
              </button>
            </div>

            <div className="space-y-2.5">
              {products.map((item) => (
                <div key={item.id} className="space-y-2 rounded-lg border border-line bg-canvas/50 p-2.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_36px] gap-2 items-end">
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Name</span>
                      <input
                        type="text"
                        maxLength={80}
                        value={item.name}
                        onChange={(e) => updateProduct(item.id, { name: e.target.value })}
                        className="mt-0.5 min-h-[38px] w-full rounded-md border border-line bg-canvas px-2 text-xs text-ink"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={products.length <= 1}
                      onClick={() => setProducts((prev) => prev.filter((row) => row.id !== item.id))}
                      aria-label={`Remove ${item.name}`}
                      className="inline-flex h-[38px] w-[36px] items-center justify-center rounded-md border border-line text-ink-subtle hover:text-danger disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_84px_84px] gap-2">
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Category</span>
                      <input
                        type="text"
                        maxLength={40}
                        value={item.category}
                        onChange={(e) => updateProduct(item.id, { category: e.target.value })}
                        className="mt-0.5 min-h-[38px] w-full rounded-md border border-line bg-canvas px-2 text-xs text-ink"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Price ¢</span>
                      <input
                        type="number"
                        min={1}
                        value={item.priceCents}
                        onChange={(e) => updateProduct(item.id, { priceCents: Number(e.target.value) })}
                        className="mt-0.5 min-h-[38px] w-full rounded-md border border-line bg-canvas px-2 text-xs tabular-nums text-ink"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="text-ink-subtle">Floor ¢</span>
                      <input
                        type="number"
                        min={1}
                        value={item.minFloorCents}
                        onChange={(e) => updateProduct(item.id, { minFloorCents: Number(e.target.value) })}
                        className="mt-0.5 min-h-[38px] w-full rounded-md border border-line bg-canvas px-2 text-xs tabular-nums text-ink"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={generating}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            <Wand2 className="h-4 w-4" aria-hidden="true" />
            {generating ? 'Compiling & Signing Ed25519 Kit…' : 'Generate & Ed25519-Sign Kit'}
          </button>
        </form>

        <div className="flex min-w-0 flex-col rounded-xl border border-line bg-surface overflow-hidden">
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
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${isStale ? 'text-negotiate' : 'text-brand-hover'}`}>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  {isStale ? 'Inputs changed — regenerate to update signatures' : 'Ed25519 Self-Verified'} · {kit.compiledAgentCount} agents, {kit.compiledToolCount} tools · kid: {kit.kid}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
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
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download Bundle
                  </button>
                </div>
              </div>
              {copyError && (
                <p role="alert" className="border-b border-danger-border bg-danger-soft px-4 py-2 text-xs text-danger">
                  {copyError}
                </p>
              )}

              <div className="flex flex-wrap gap-1 border-b border-line bg-canvas px-2 py-2" role="tablist" aria-label="Generated kit files">
                {fileEntries.map(([path]) => (
                  <button
                    key={path}
                    type="button"
                    role="tab"
                    aria-selected={activeFile === path}
                    onClick={() => setActiveFile(path)}
                    className={`min-h-[34px] rounded-md px-2.5 font-mono text-xs font-medium transition-colors ${
                      activeFile === path
                        ? 'border border-line bg-surface text-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {path}
                  </button>
                ))}
              </div>

              <pre className="max-h-[420px] flex-1 overflow-auto bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
                {activeContent}
              </pre>

              <div className="border-t border-line bg-canvas p-4 space-y-1.5">
                <p className="text-xs font-semibold text-ink">Drop-In HTML Embed Snippet</p>
                <pre className="overflow-x-auto rounded-lg bg-ink p-3 font-mono text-[11px] text-emerald-300">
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
