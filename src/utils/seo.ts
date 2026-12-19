import { useEffect } from 'react';
import {
  getRouteSeoMeta,
  type ProductSeoInput,
  type RouteSeoMeta,
  safeJsonLdStringify,
} from './seoSchemas';

const LEGACY_SCHEMA_SELECTOR = [
  'script[data-tmr-route-schema]',
  '#about-jsonld-schema',
  '#contact-local-business-schema',
  '#home-local-business-schema',
  '#gallery-schema-script',
  '#products-jsonld',
  '#product-detail-schema',
  '#breadcrumb-schema',
].join(', ');

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string): void {
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function stripContext(node: Record<string, unknown>): Record<string, unknown> {
  if (!('@context' in node)) return node;
  const copy = { ...node };
  delete copy['@context'];
  return copy;
}

export function applyRouteSeo(options: {
  path: string;
  product?: ProductSeoInput;
  productsList?: ProductSeoInput[];
  extraSchemas?: Record<string, unknown>[];
  metaOverrides?: Partial<
    Pick<
      RouteSeoMeta,
      'title' | 'description' | 'ogTitle' | 'ogDescription' | 'ogImage' | 'ogImageAlt'
    >
  >;
}): void {
  const base = getRouteSeoMeta(options.path, options.product, options.productsList);
  const title = options.metaOverrides?.title ?? base.title;
  const description = options.metaOverrides?.description ?? base.description;
  const ogTitle = options.metaOverrides?.ogTitle ?? base.ogTitle;
  const ogDescription = options.metaOverrides?.ogDescription ?? base.ogDescription;
  const ogImage = options.metaOverrides?.ogImage ?? base.ogImage;
  const ogImageAlt = options.metaOverrides?.ogImageAlt ?? base.ogImageAlt;

  document.title = title;

  upsertMetaTag('name', 'description', description);
  upsertMetaTag('name', 'robots', base.robots);

  const existingCanonicals = document.head.querySelectorAll('link[rel="canonical"]');
  if (base.canonicalUrl === null) {
    existingCanonicals.forEach((node) => node.remove());
  } else {
    let canonical = existingCanonicals[0] as HTMLLinkElement | undefined;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', base.canonicalUrl);
    for (let i = 1; i < existingCanonicals.length; i += 1) {
      existingCanonicals[i].remove();
    }
  }

  upsertMetaTag('property', 'og:type', base.ogType);
  upsertMetaTag('property', 'og:url', base.ogUrl);
  upsertMetaTag('property', 'og:site_name', base.ogSiteName);
  upsertMetaTag('property', 'og:title', ogTitle);
  upsertMetaTag('property', 'og:description', ogDescription);
  upsertMetaTag('property', 'og:image', ogImage);
  upsertMetaTag('property', 'og:image:alt', ogImageAlt);

  upsertMetaTag('name', 'twitter:card', base.twitterCard);
  upsertMetaTag('name', 'twitter:title', ogTitle);
  upsertMetaTag('name', 'twitter:description', ogDescription);
  upsertMetaTag('name', 'twitter:image', ogImage);

  const baseMap = [...base.schemaGraph];
  for (const rawExtra of options.extraSchemas || []) {
    const extra = stripContext(rawExtra);
    const extraId = typeof extra['@id'] === 'string' ? extra['@id'] : null;
    const matchIdx = extraId ? baseMap.findIndex((n) => n['@id'] === extraId) : -1;
    if (matchIdx >= 0) {
      baseMap[matchIdx] = extra;
    } else {
      baseMap.push(extra);
    }
  }
  const combinedGraph = baseMap;

  document.head.querySelectorAll(LEGACY_SCHEMA_SELECTOR).forEach((el) => {
    if (el.id !== 'tmr-route-schema') {
      el.remove();
    }
  });

  const existingManaged = document.getElementById('tmr-route-schema');
  if (combinedGraph.length === 0) {
    if (existingManaged) existingManaged.remove();
    return;
  }

  let scriptEl = existingManaged as HTMLScriptElement | null;
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = 'tmr-route-schema';
    scriptEl.type = 'application/ld+json';
    scriptEl.setAttribute('data-tmr-route-schema', 'true');
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = safeJsonLdStringify({
    '@context': 'https://schema.org',
    '@graph': combinedGraph,
  });
}

export function useRouteSeo(options: {
  path: string;
  product?: ProductSeoInput;
  productsList?: ProductSeoInput[];
  extraSchemas?: Record<string, unknown>[];
}): void {
  const productKey = options.product ? `${options.product.slug}:${options.product.name}` : '';
  const extraKey = options.extraSchemas ? safeJsonLdStringify(options.extraSchemas) : '';

  useEffect(() => {
    applyRouteSeo(options);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.path, productKey, extraKey]);
}
