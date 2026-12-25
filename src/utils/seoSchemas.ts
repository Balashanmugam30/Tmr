import { hasProductPhoto } from './productPhotos';
import seoCatalog from '../data/seoCatalog.json';

export const SITE_URL = seoCatalog.siteUrl;
export const SITE_NAME = seoCatalog.siteName;
export const DEFAULT_ROBOTS = seoCatalog.defaultRobots;
export const NOINDEX_ROBOTS = seoCatalog.noindexRobots;

export interface ProductSeoInput {
  id?: string;
  slug: string;
  name: string;
  sku: string;
  brand: string;
  shortDescription: string;
  image: string;
  detailRoute?: string;
  seoTitle?: string;
  seoDescription?: string;
}

export interface RouteSeoMeta {
  path: string;
  title: string;
  description: string;
  robots: string;
  canonicalUrl: string | null;
  ogType: string;
  ogUrl: string;
  ogSiteName: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  ogImageAlt: string;
  twitterCard: string;
  twitterTitle: string;
  twitterDescription: string;
  twitterImage: string;
  schemaGraph: Record<string, unknown>[];
}

export function normalizePathname(pathname: string): string {
  if (!pathname) return '/';
  const cleaned = pathname.split('?')[0].split('#')[0].replace(/\/+$/, '');
  return cleaned === '' ? '/' : cleaned;
}

export function toAbsoluteUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return `${SITE_URL}/`;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${SITE_URL}${normalized}`;
}

export function escapeHtmlAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtmlText(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildOrganizationSchema(options?: {
  url?: string;
  image?: string;
  includeFounder?: boolean;
  includeCatalog?: boolean;
}): Record<string, unknown> {
  const org = seoCatalog.organization;
  const serviceEntries = Object.entries(seoCatalog.routes)
    .filter(([route, cfg]) => route.startsWith('/services/') && 'serviceName' in cfg)
    .map(([route, cfg]) => {
      const serviceCfg = cfg as typeof cfg & { serviceName: string; serviceSummary?: string };
      return {
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: serviceCfg.serviceName,
          url: toAbsoluteUrl(route),
          description: serviceCfg.serviceSummary || serviceCfg.description,
        },
      };
    });

  const node: Record<string, unknown> = {
    '@type': ['AutoRepair', 'LocalBusiness'],
    '@id': `${SITE_URL}/#organization`,
    name: org.name,
    url: options?.url || `${SITE_URL}/`,
    logo: toAbsoluteUrl(seoCatalog.logoUrl),
    image: toAbsoluteUrl(options?.image || seoCatalog.defaultOgImage),
    description: org.description,
    telephone: org.telephone,
    email: org.email,
    priceRange: org.priceRange,
    address: {
      '@type': 'PostalAddress',
      ...org.address,
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: org.geo.latitude,
      longitude: org.geo.longitude,
    },
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: org.openingHours.dayOfWeek,
        opens: org.openingHours.opens,
        closes: org.openingHours.closes,
      },
    ],
    sameAs: org.sameAs,
    areaServed: org.areaServed.map((city) => ({ '@type': 'City', name: city })),
  };

  if (options?.includeFounder) {
    node.founder = {
      '@type': 'Person',
      name: org.founder,
    };
  }

  if (options?.includeCatalog) {
    node.hasOfferCatalog = {
      '@type': 'OfferCatalog',
      name: 'Automotive Detailing & Protection Services',
      itemListElement: serviceEntries,
    };
  }

  return node;
}

export function buildBreadcrumbList(
  items: Array<{ name: string; item: string }>,
  idUrl?: string
): Record<string, unknown> {
  const node: Record<string, unknown> = {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((entry, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: entry.name,
      item: toAbsoluteUrl(entry.item),
    })),
  };
  if (idUrl) {
    node['@id'] = idUrl;
  }
  return node;
}

export function buildRouteBaseSchemaGraph(
  pathname: string,
  productOverride?: ProductSeoInput,
  productsList: ProductSeoInput[] = []
): Record<string, unknown>[] {
  const normalized = normalizePathname(pathname);
  if (normalized === '/404') {
    return [];
  }

  if (normalized.startsWith('/products/') && productOverride) {
    const productUrl = toAbsoluteUrl(`/products/${productOverride.slug}`);
    return [
      {
        '@type': 'Product',
        name: productOverride.name,
        sku: productOverride.sku,
        brand: {
          '@type': 'Brand',
          name: productOverride.brand,
        },
        description: productOverride.shortDescription,
        ...(hasProductPhoto(productOverride.image) ? { image: toAbsoluteUrl(productOverride.image) } : {}),
        url: productUrl,
      },
      buildBreadcrumbList(
        [
          { name: 'Home', item: '/' },
          { name: 'Products', item: '/products' },
          { name: productOverride.name, item: `/products/${productOverride.slug}` },
        ],
        `${productUrl}#breadcrumb`
      ),
    ];
  }

  const routeMap = seoCatalog.routes as Record<string, Record<string, unknown>>;
  const cfg = routeMap[normalized];
  if (!cfg) {
    return [];
  }

  if (normalized === '/') {
    return [
      buildOrganizationSchema({ includeCatalog: true }),
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: SITE_NAME,
        publisher: {
          '@id': `${SITE_URL}/#organization`,
        },
        inLanguage: 'en-IN',
      },
    ];
  }

  if (normalized === '/services') {
    return [
      buildOrganizationSchema({ url: toAbsoluteUrl('/services'), includeCatalog: true }),
      buildBreadcrumbList(
        [
          { name: 'Home', item: '/' },
          { name: 'Services', item: '/services' },
        ],
        `${SITE_URL}/services/#breadcrumb`
      ),
    ];
  }

  if (normalized.startsWith('/services/')) {
    const serviceUrl = toAbsoluteUrl(normalized);
    const serviceName = String(cfg.serviceName || cfg.breadcrumbName || SITE_NAME);
    return [
      {
        '@type': 'Service',
        '@id': `${serviceUrl}#service`,
        name: serviceName,
        url: serviceUrl,
        description: String(cfg.description || ''),
        provider: {
          '@type': ['AutoRepair', 'LocalBusiness'],
          '@id': `${SITE_URL}/#organization`,
          name: seoCatalog.organization.name,
          telephone: seoCatalog.organization.telephone,
          address: {
            '@type': 'PostalAddress',
            ...seoCatalog.organization.address,
          },
        },
        areaServed: {
          '@type': 'City',
          name: 'Tiruppur',
        },
      },
      buildBreadcrumbList(
        [
          { name: 'Home', item: '/' },
          { name: 'Services', item: '/services' },
          { name: serviceName, item: normalized },
        ],
        `${serviceUrl}#breadcrumb`
      ),
    ];
  }

  if (normalized === '/products') {
    const graph: Record<string, unknown>[] = [];
    if (productsList.length > 0) {
      graph.push({
        '@type': 'ItemList',
        '@id': `${SITE_URL}/products/#itemlist`,
        name: '3M Car Care & Professional Detailing Products in Tiruppur',
        description: String(cfg.description || ''),
        url: toAbsoluteUrl('/products'),
        numberOfItems: productsList.length,
        itemListElement: productsList.map((prod, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          item: {
            '@type': 'Product',
            name: prod.name,
            sku: prod.sku,
            brand: {
              '@type': 'Brand',
              name: prod.brand,
            },
            description: prod.shortDescription,
            ...(hasProductPhoto(prod.image) ? { image: toAbsoluteUrl(prod.image) } : {}),
            url: toAbsoluteUrl(prod.detailRoute || `/products/${prod.slug}`),
          },
        })),
      });
    }
    graph.push(
      buildBreadcrumbList(
        [
          { name: 'Home', item: '/' },
          { name: 'Products', item: '/products' },
        ],
        `${SITE_URL}/products/#breadcrumb`
      )
    );
    return graph;
  }

  if (normalized === '/gallery') {
    return [
      buildBreadcrumbList(
        [
          { name: 'Home', item: '/' },
          { name: 'Gallery', item: '/gallery' },
        ],
        `${SITE_URL}/gallery/#breadcrumb`
      ),
      {
        '@type': 'ImageGallery',
        '@id': `${SITE_URL}/gallery/#imagegallery`,
        name: 'TMR AI Car Care Tiruppur Authentic Studio & Workshop Gallery',
        description: String(cfg.ogDescription || cfg.description || ''),
        url: toAbsoluteUrl('/gallery'),
        publisher: {
          '@id': `${SITE_URL}/#organization`,
        },
      },
    ];
  }

  if (normalized === '/about') {
    return [
      buildOrganizationSchema({
        url: toAbsoluteUrl('/about'),
        image: toAbsoluteUrl(String(cfg.ogImage || seoCatalog.defaultOgImage)),
        includeFounder: true,
      }),
      buildBreadcrumbList(
        [
          { name: 'Home', item: '/' },
          { name: 'About TMR AI Car Care', item: '/about' },
        ],
        `${SITE_URL}/about/#breadcrumb`
      ),
    ];
  }

  if (normalized === '/contact') {
    return [
      {
        '@type': 'ContactPage',
        '@id': `${SITE_URL}/contact/#contactpage`,
        name: 'Contact TMR AI Car Care Studio Tiruppur',
        url: toAbsoluteUrl('/contact'),
        mainEntity: buildOrganizationSchema({
          url: toAbsoluteUrl('/'),
          image: toAbsoluteUrl(String(cfg.ogImage || seoCatalog.defaultOgImage)),
        }),
      },
      buildBreadcrumbList(
        [
          { name: 'Home', item: '/' },
          { name: 'Contact', item: '/contact' },
        ],
        `${SITE_URL}/contact/#breadcrumb`
      ),
    ];
  }

  const pageUrl = toAbsoluteUrl(normalized);
  return [
    {
      '@type': 'WebPage',
      '@id': `${pageUrl}#webpage`,
      name: String(cfg.title || SITE_NAME),
      description: String(cfg.description || ''),
      url: pageUrl,
      isPartOf: {
        '@id': `${SITE_URL}/#website`,
      },
    },
    buildBreadcrumbList(
      [
        { name: 'Home', item: '/' },
        { name: String(cfg.breadcrumbName || cfg.title || ''), item: normalized },
      ],
      `${pageUrl}#breadcrumb`
    ),
  ];
}

export function getRouteSeoMeta(
  pathname: string,
  productOverride?: ProductSeoInput,
  productsList: ProductSeoInput[] = []
): RouteSeoMeta {
  const normalized = normalizePathname(pathname);

  if (normalized.startsWith('/products/')) {
    const slug = normalized.replace('/products/', '');
    const product =
      productOverride ||
      productsList.find((p) => p.slug === slug);

    if (!product) {
      return getRouteSeoMeta('/404');
    }

    const title =
      product.seoTitle || `${product.name} (${product.sku}) | TMR AI Car Care Tiruppur`;
    const description =
      product.seoDescription ||
      `${product.name} (${product.sku}) at TMR AI Car Care Tiruppur. ${product.shortDescription}`;
    const canonicalUrl = toAbsoluteUrl(`/products/${product.slug}`);
    const ogImage = toAbsoluteUrl(hasProductPhoto(product.image) ? product.image : seoCatalog.defaultOgImage);

    return {
      path: `/products/${product.slug}`,
      title,
      description,
      robots: DEFAULT_ROBOTS,
      canonicalUrl,
      ogType: 'website',
      ogUrl: canonicalUrl,
      ogSiteName: SITE_NAME,
      ogTitle: title,
      ogDescription: description,
      ogImage,
      ogImageAlt: hasProductPhoto(product.image)
        ? `${product.name} (${product.sku}) at TMR AI Car Care Tiruppur`
        : 'TMR AI Car Care Tiruppur',
      twitterCard: 'summary_large_image',
      twitterTitle: title,
      twitterDescription: description,
      twitterImage: ogImage,
      schemaGraph: buildRouteBaseSchemaGraph(`/products/${product.slug}`, product, productsList),
    };
  }

  const routeMap = seoCatalog.routes as Record<string, Record<string, unknown>>;
  const cfg = routeMap[normalized] || routeMap['/404'];
  const effectivePath = routeMap[normalized] ? normalized : '/404';
  const isNoindex = effectivePath === '/404' || Boolean(cfg.isNoindex);
  const canonicalUrl = isNoindex
    ? null
    : effectivePath === '/'
      ? `${SITE_URL}/`
      : toAbsoluteUrl(effectivePath);
  const ogUrl = canonicalUrl || `${SITE_URL}/404`;
  const title = String(cfg.title || SITE_NAME);
  const description = String(cfg.description || '');
  const ogTitle = String(cfg.ogTitle || title);
  const ogDescription = String(cfg.ogDescription || description);
  const ogImage = toAbsoluteUrl(String(cfg.ogImage || seoCatalog.defaultOgImage));
  const ogImageAlt = String(cfg.ogImageAlt || seoCatalog.defaultOgImageAlt);

  return {
    path: effectivePath,
    title,
    description,
    robots: String(cfg.robots || (isNoindex ? NOINDEX_ROBOTS : DEFAULT_ROBOTS)),
    canonicalUrl,
    ogType: 'website',
    ogUrl,
    ogSiteName: SITE_NAME,
    ogTitle,
    ogDescription,
    ogImage,
    ogImageAlt,
    twitterCard: 'summary_large_image',
    twitterTitle: ogTitle,
    twitterDescription: ogDescription,
    twitterImage: ogImage,
    schemaGraph: buildRouteBaseSchemaGraph(effectivePath, productOverride, productsList),
  };
}

export function renderHeadMetaHtml(meta: RouteSeoMeta): string {
  const lines = [
    `    <title>${escapeHtmlText(meta.title)}</title>`,
    `    <meta name="description" content="${escapeHtmlAttr(meta.description)}" />`,
    `    <meta name="robots" content="${escapeHtmlAttr(meta.robots)}" />`,
  ];
  if (meta.canonicalUrl) {
    lines.push(`    <link rel="canonical" href="${escapeHtmlAttr(meta.canonicalUrl)}" />`);
  }
  lines.push(
    ``,
    `    <!-- OPEN GRAPH / SOCIAL METADATA -->`,
    `    <meta property="og:type" content="${escapeHtmlAttr(meta.ogType)}" />`,
    `    <meta property="og:url" content="${escapeHtmlAttr(meta.ogUrl)}" />`,
    `    <meta property="og:site_name" content="${escapeHtmlAttr(meta.ogSiteName)}" />`,
    `    <meta property="og:title" content="${escapeHtmlAttr(meta.ogTitle)}" />`,
    `    <meta property="og:description" content="${escapeHtmlAttr(meta.ogDescription)}" />`,
    `    <meta property="og:image" content="${escapeHtmlAttr(meta.ogImage)}" />`,
    `    <meta property="og:image:alt" content="${escapeHtmlAttr(meta.ogImageAlt)}" />`,
    ``,
    `    <!-- TWITTER / X CARD METADATA -->`,
    `    <meta name="twitter:card" content="${escapeHtmlAttr(meta.twitterCard)}" />`,
    `    <meta name="twitter:title" content="${escapeHtmlAttr(meta.twitterTitle)}" />`,
    `    <meta name="twitter:description" content="${escapeHtmlAttr(meta.twitterDescription)}" />`,
    `    <meta name="twitter:image" content="${escapeHtmlAttr(meta.twitterImage)}" />`
  );
  return lines.join('\n');
}

export function renderHeadJsonLdHtml(graph: Record<string, unknown>[]): string {
  if (!graph || graph.length === 0) return '';
  const payload = {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
  return [
    `    <!-- STRUCTURED DATA (ROUTE-SPECIFIC JSON-LD GRAPH) -->`,
    `    <script id="tmr-route-schema" type="application/ld+json" data-tmr-route-schema="true">${safeJsonLdStringify(payload)}</script>`,
  ].join('\n');
}
