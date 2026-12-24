import logoManifestData from '@/data/logoManifest.json';

export interface MediaVariant {
  url: string;
  w: number;
}

export interface ImageManifestEntry {
  width: number;
  height: number;
  fallback: string;
  avif: MediaVariant[];
  webp: MediaVariant[];
}

export interface VideoManifestEntry {
  desktop: string;
  mobile: string;
  posterAvif: string;
  posterWebp: string;
  posterWidth?: number;
  posterHeight?: number;
}

export interface CompactMediaManifest {
  images?: Record<string, ImageManifestEntry>;
  videos?: Record<string, VideoManifestEntry>;
}

const imageRegistry: Record<string, ImageManifestEntry> = Object.create(null);
const videoRegistry: Record<string, VideoManifestEntry> = Object.create(null);

export function registerMediaManifest(manifest: CompactMediaManifest): void {
  if (manifest.images) {
    for (const [k, v] of Object.entries(manifest.images)) {
      imageRegistry[k] = v;
    }
  }
  if (manifest.videos) {
    for (const [k, v] of Object.entries(manifest.videos)) {
      videoRegistry[k] = v;
    }
  }
}

registerMediaManifest(logoManifestData as CompactMediaManifest);

export function getImageManifestEntry(src?: string): ImageManifestEntry | null {
  if (!src || !Object.prototype.hasOwnProperty.call(imageRegistry, src)) return null;
  return imageRegistry[src] ?? null;
}

export function getVideoManifestEntry(src?: string): VideoManifestEntry | null {
  if (!src || !Object.prototype.hasOwnProperty.call(videoRegistry, src)) return null;
  return videoRegistry[src] ?? null;
}

/**
 * Selects the closest WebP variant >= targetWidth (or largest variant) for non-<picture> consumers
 * such as WebGL canvas textures or CSS background fallbacks.
 */
export function getOptimizedImageUrl(src: string, targetWidth = 1200): string {
  const entry = getImageManifestEntry(src);
  if (!entry || !entry.webp?.length) return src;
  for (const variant of entry.webp) {
    if (variant.w >= targetWidth) return variant.url;
  }
  return entry.fallback || entry.webp[entry.webp.length - 1].url;
}

export function buildVariantSrcSet(variants?: MediaVariant[]): string {
  if (!variants || variants.length === 0) return '';
  return variants.map((v) => `${v.url} ${v.w}w`).join(', ');
}

/**
 * Returns true only when the user explicitly enabled Data Saver mode.
 * Used to avoid blocking ordinary mobile/mid-tier motion experiences (V09).
 */
export function isSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(conn?.saveData);
}

export function isConstrainedNetwork(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  }).connection;
  if (!conn) return false;
  return Boolean(conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g');
}
