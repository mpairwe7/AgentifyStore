import rawCatalog from '../../shared/catalog.json' with { type: 'json' };
import {
  isProductId,
  isSku,
  type ArtworkVariant,
  type Product,
  type ProductCategory,
  type PublicProduct,
} from './types.js';

const VALID_CATEGORIES = new Set<ProductCategory>([
  'compute',
  'audio',
  'input',
  'security',
  'power',
  'accessories',
]);

const VALID_VARIANTS = new Set<ArtworkVariant>([
  'compute-cube',
  'pocket-node',
  'beam-mic',
  'studio-dac',
  'eink-console',
  'mech-board',
  'fido-key',
  'privacy-cam',
  'power-dock',
  'mini-ups',
  'cable-loom',
  'acoustic-panel',
]);

function validateCategory(value: string): ProductCategory {
  if (!VALID_CATEGORIES.has(value as ProductCategory)) {
    throw new Error(`Unknown product category '${value}'`);
  }
  return value as ProductCategory;
}

function validateArtworkVariant(value: string): ArtworkVariant {
  if (!VALID_VARIANTS.has(value as ArtworkVariant)) {
    throw new Error(`Unknown artwork variant '${value}'`);
  }
  return value as ArtworkVariant;
}

function loadCatalog(): readonly Product[] {
  return rawCatalog.products.map((entry) => {
    if (!isProductId(entry.id)) {
      throw new Error(`Invalid catalog product id '${entry.id}'`);
    }
    if (!isSku(entry.sku)) {
      throw new Error(`Invalid catalog sku '${entry.sku}'`);
    }
    if (
      !Number.isInteger(entry.priceCents) ||
      !Number.isInteger(entry.minFloorCents) ||
      entry.minFloorCents <= 0 ||
      entry.minFloorCents > entry.priceCents
    ) {
      throw new Error(`Invalid integer-cent pricing on '${entry.id}'`);
    }
    if (!Number.isInteger(entry.stock) || entry.stock < 0) {
      throw new Error(`Invalid stock count on '${entry.id}'`);
    }
    const specs: Record<string, string> = {};
    for (const [k, v] of Object.entries(entry.specs)) {
      if (typeof v === 'string') {
        specs[k] = v;
      }
    }
    return {
      id: entry.id,
      sku: entry.sku,
      name: entry.name,
      category: validateCategory(entry.category),
      tagline: entry.tagline,
      description: entry.description,
      priceCents: entry.priceCents,
      minFloorCents: entry.minFloorCents,
      stock: entry.stock,
      weightGrams: entry.weightGrams,
      bundleTags: entry.bundleTags,
      specs,
      artworkVariant: validateArtworkVariant(entry.artworkVariant),
    };
  });
}

export const CATALOG: readonly Product[] = loadCatalog();

export function toPublicProduct(product: Product): PublicProduct {
  const { minFloorCents: _redacted, ...pub } = product;
  return pub;
}

export const PUBLIC_CATALOG: readonly PublicProduct[] = CATALOG.map(toPublicProduct);

export const CATEGORY_LABELS: Readonly<Record<ProductCategory | 'all', string>> = {
  all: 'All Gear',
  compute: 'Compute',
  audio: 'Audio',
  input: 'Input',
  security: 'Security',
  power: 'Power',
  accessories: 'Studio',
};

export function getProductById(id: string): Product | undefined {
  return CATALOG.find((item) => item.id === id);
}

export interface CatalogFilter {
  readonly query?: string;
  readonly category?: ProductCategory | 'all';
  readonly maxPriceCents?: number;
  readonly bundleTag?: string;
  readonly sort?: 'featured' | 'price_asc' | 'price_desc' | 'name';
}

export function searchCatalog(filter: CatalogFilter = {}): readonly PublicProduct[] {
  const q = filter.query?.trim().toLowerCase() ?? '';
  const tokens = q.length > 0 ? q.split(/\s+/) : [];

  const filtered = CATALOG.filter((product) => {
    if (filter.category && filter.category !== 'all' && product.category !== filter.category) {
      return false;
    }
    if (filter.maxPriceCents !== undefined && product.priceCents > filter.maxPriceCents) {
      return false;
    }
    if (filter.bundleTag && !product.bundleTags.includes(filter.bundleTag)) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = [
        product.name,
        product.sku,
        product.tagline,
        product.description,
        product.category,
        ...product.bundleTags,
        ...Object.keys(product.specs),
        ...Object.values(product.specs),
      ]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  switch (filter.sort ?? 'featured') {
    case 'price_asc':
      sorted.sort((a, b) => a.priceCents - b.priceCents);
      break;
    case 'price_desc':
      sorted.sort((a, b) => b.priceCents - a.priceCents);
      break;
    case 'name':
      sorted.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'featured':
      break;
  }

  return sorted.map(toPublicProduct);
}

export function compareProducts(productIds: readonly string[]): readonly PublicProduct[] {
  const uniqueIds = [...new Set(productIds)].slice(0, 4);
  const results: PublicProduct[] = [];
  for (const id of uniqueIds) {
    const found = getProductById(id);
    if (found) results.push(toPublicProduct(found));
  }
  return results;
}
