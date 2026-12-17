import type { Product } from '@/data/products';
import productsIndexData from '@/data/productsIndex.json';
import { isConstrainedNetwork } from '@/utils/media';

export type ProductSummary = Pick<
  Product,
  'id' | 'slug' | 'sku' | 'name' | 'brand' | 'category' | 'shortDescription' | 'image' | 'detailRoute' | 'isVerified' | 'seoH1'
>;

export const productsIndex: ProductSummary[] = productsIndexData as ProductSummary[];

const detailModules = import.meta.glob<{ default: Product }>('../data/products/details/*.json');
const resolvedCache = new Map<string, Product>();

export function getCachedProductDetail(slug?: string): Product | undefined {
  if (!slug) return undefined;
  return resolvedCache.get(slug);
}

export async function loadProductDetail(slug?: string): Promise<Product | null> {
  if (!slug) return null;
  const cached = resolvedCache.get(slug);
  if (cached) return cached;

  const key = `../data/products/details/${slug}.json`;
  const importer = detailModules[key];
  if (!importer) return null;

  const mod = await importer();
  const detail = mod?.default ?? (mod as unknown as Product);
  if (detail) {
    resolvedCache.set(slug, detail);
    return detail;
  }
  return null;
}

export function prefetchProductDetail(slug?: string): void {
  if (!slug || typeof window === 'undefined' || isConstrainedNetwork()) return;
  if (resolvedCache.has(slug)) return;
  loadProductDetail(slug).catch(() => {});
}
