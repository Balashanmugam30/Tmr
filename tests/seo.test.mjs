import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { request as pwRequest } from 'playwright';
import {
  assertSafePreviewTarget,
  getEnvPreviewSecrets,
  isLoopbackHost,
  redactSecrets,
  resolveOriginScopedPreviewCookies,
} from './lib/previewAuth.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = process.cwd();
const seoCatalog = require('../src/data/seoCatalog.json');
const productsIndex = require('../src/data/productsIndex.json');

const CANONICAL_HOST = 'https://tmraicarcare.com';
const FORBIDDEN_HOST_RE = /\btmrcarcare\.com\b/i;

function extractMetaAttr(html, keyAttr, keyVal, targetAttr = 'content') {
  const tagRe = new RegExp(`<meta\\b[^>]*${keyAttr}=["']${keyVal}["'][^>]*>`, 'i');
  const m = html.match(tagRe);
  if (!m) return null;
  const tag = m[0];
  const valMatch =
    tag.match(new RegExp(`\\b${targetAttr}="([^"]*)"`, 'i')) ||
    tag.match(new RegExp(`\\b${targetAttr}='([^']*)'`, 'i'));
  return valMatch ? valMatch[1] : null;
}

function extractCanonical(html) {
  const m = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i);
  if (!m) return null;
  const hrefMatch = m[0].match(/\bhref="([^"]*)"/i) || m[0].match(/\bhref='([^']*)'/i);
  return hrefMatch ? hrefMatch[1] : null;
}

function extractHeadTag(html, regex, groupIdx = 1) {
  const m = html.match(regex);
  return m ? m[groupIdx] : null;
}

function extractAllJsonLd(html) {
  const blocks = [];
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[1].trim();
    if (!raw) continue;
    blocks.push(JSON.parse(raw));
  }
  return blocks;
}

function runStaticDistSeoChecks() {
  const robotsTxt = fs.readFileSync(path.join(REPO_ROOT, 'public/robots.txt'), 'utf8');
  assert.match(robotsTxt, /User-agent:\s*\*/i);
  assert.match(robotsTxt, /Allow:\s*\//i);
  assert.match(robotsTxt, /Sitemap:\s*https:\/\/tmraicarcare\.com\/sitemap\.xml/i);
  assert.equal(FORBIDDEN_HOST_RE.test(robotsTxt), false, 'robots.txt must not reference tmrcarcare.com');

  const sitemapXml = fs.readFileSync(path.join(REPO_ROOT, 'public/sitemap.xml'), 'utf8');
  assert.equal(FORBIDDEN_HOST_RE.test(sitemapXml), false, 'sitemap.xml must not reference tmrcarcare.com');
  const locs = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs.length, 77, `Expected 77 canonical URLs in sitemap.xml, found ${locs.length}`);
  assert.equal(new Set(locs).size, 77, 'sitemap.xml contains duplicate URLs');
  for (const loc of locs) {
    assert.ok(loc.startsWith(`${CANONICAL_HOST}/`), `Invalid canonical host in sitemap: ${loc}`);
  }
  for (const prod of productsIndex) {
    assert.ok(
      locs.includes(`${CANONICAL_HOST}/products/${prod.slug}`),
      `Missing product route in sitemap.xml: ${prod.slug}`
    );
  }

  const distDir = path.join(REPO_ROOT, 'dist');
  assert.ok(fs.existsSync(distDir), 'dist/ directory must exist (run npm run build first)');

  const expectedStaticRoutes = [
    { rel: 'index.html', route: '/', expectedTypes: ['AutoRepair', 'WebSite'] },
    { rel: 'services.html', route: '/services', expectedTypes: ['AutoRepair', 'BreadcrumbList'] },
    { rel: 'services/car-wash-cleaning.html', route: '/services/car-wash-cleaning', expectedTypes: ['Service', 'BreadcrumbList'] },
    { rel: 'services/detailing-paint-care.html', route: '/services/detailing-paint-care', expectedTypes: ['Service', 'BreadcrumbList'] },
    { rel: 'services/ceramic-coating.html', route: '/services/ceramic-coating', expectedTypes: ['Service', 'BreadcrumbList'] },
    { rel: 'services/ppf-paint-protection.html', route: '/services/ppf-paint-protection', expectedTypes: ['Service', 'BreadcrumbList'] },
    { rel: 'services/sun-control-films.html', route: '/services/sun-control-films', expectedTypes: ['Service', 'BreadcrumbList'] },
    { rel: 'services/car-accessories.html', route: '/services/car-accessories', expectedTypes: ['Service', 'BreadcrumbList'] },
    { rel: 'products.html', route: '/products', expectedTypes: ['ItemList', 'BreadcrumbList'] },
    { rel: 'gallery.html', route: '/gallery', expectedTypes: ['ImageGallery', 'BreadcrumbList'] },
    { rel: 'about.html', route: '/about', expectedTypes: ['AutoRepair', 'BreadcrumbList'] },
    { rel: 'contact.html', route: '/contact', expectedTypes: ['ContactPage', 'BreadcrumbList'] },
    { rel: 'privacy-policy.html', route: '/privacy-policy', expectedTypes: ['WebPage', 'BreadcrumbList'] },
    { rel: 'terms.html', route: '/terms', expectedTypes: ['WebPage', 'BreadcrumbList'] },
  ];

  const titlesSeen = new Set();
  for (const spec of expectedStaticRoutes) {
    const html = fs.readFileSync(path.join(distDir, spec.rel), 'utf8');
    assert.equal(FORBIDDEN_HOST_RE.test(html), false, `${spec.rel} must not contain tmrcarcare.com`);
    const title = extractHeadTag(html, /<title>([^<]+)<\/title>/i);
    assert.ok(title && title.length >= 15, `${spec.rel} missing valid <title>`);
    assert.equal(titlesSeen.has(title), false, `Duplicate title "${title}" on ${spec.rel}`);
    titlesSeen.add(title);

    const desc = extractMetaAttr(html, 'name', 'description');
    assert.ok(desc && desc.length >= 40, `${spec.rel} missing meta description`);

    const robots = extractMetaAttr(html, 'name', 'robots');
    assert.match(robots || '', /^index,\s*follow/i, `${spec.rel} must allow index, follow`);

    const expectedCanonical = spec.route === '/' ? `${CANONICAL_HOST}/` : `${CANONICAL_HOST}${spec.route}`;
    const canonical = extractCanonical(html);
    assert.equal(canonical, expectedCanonical, `${spec.rel} canonical mismatch: got ${canonical}`);

    const ogUrl = extractMetaAttr(html, 'property', 'og:url');
    assert.equal(ogUrl, expectedCanonical, `${spec.rel} og:url mismatch`);
    const ogImg = extractMetaAttr(html, 'property', 'og:image');
    assert.ok(ogImg && ogImg.startsWith(`${CANONICAL_HOST}/`), `${spec.rel} og:image must use canonical HTTPS`);
    const twCard = extractMetaAttr(html, 'name', 'twitter:card');
    assert.equal(twCard, 'summary_large_image');

    const jsonLdBlocks = extractAllJsonLd(html);
    assert.equal(jsonLdBlocks.length, 1, `${spec.rel} must contain exactly 1 consolidated JSON-LD block`);
    const graphNodes = jsonLdBlocks[0]['@graph'] || [];
    const serialized = JSON.stringify(graphNodes);
    assert.equal(/AutomotiveBusiness|logo-dark\.png|priceRange":"\$\$"/i.test(serialized), false, `${spec.rel} has legacy inconsistent schema fields`);
    for (const expectedType of spec.expectedTypes) {
      assert.ok(
        serialized.includes(expectedType),
        `${spec.rel} JSON-LD missing expected type ${expectedType}`
      );
    }
  }

  // Verify all 63 product static HTML documents
  for (const prod of productsIndex) {
    const html = fs.readFileSync(path.join(distDir, 'products', `${prod.slug}.html`), 'utf8');
    const canonical = extractCanonical(html);
    assert.equal(canonical, `${CANONICAL_HOST}/products/${prod.slug}`);
    const ldBlocks = extractAllJsonLd(html);
    assert.equal(ldBlocks.length, 1);
    const jsonText = JSON.stringify(ldBlocks[0]);
    assert.match(jsonText, /"@type":"Product"/);
    assert.match(jsonText, /"@type":"BreadcrumbList"/);
    assert.ok(jsonText.includes(prod.sku), `Missing SKU ${prod.sku} in JSON-LD for ${prod.slug}`);
  }

  // Verify dist/404.html
  const html404 = fs.readFileSync(path.join(distDir, '404.html'), 'utf8');
  assert.match(
    extractMetaAttr(html404, 'name', 'robots') || '',
    /^noindex,\s*follow$/i
  );
  assert.equal(/<link\s+rel=["']canonical["']/i.test(html404), false, 'dist/404.html must omit canonical');
  assert.equal(extractAllJsonLd(html404).length, 0, 'dist/404.html must omit JSON-LD business/page schemas');
  console.log('[SEO Test] Static dist/ + sitemap + robots checks passed across 77 canonical routes + 404.html.');
}

async function runLiveHttpSeoChecks(baseUrl) {
  const isProdAudit = process.env.PRODUCTION_AUDIT === '1';
  const bypassToken = process.env.VERCEL_BYPASS_TOKEN || process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';
  const shareUrl = process.env.VERCEL_SHARE_URL || '';
  if (isProdAudit) {
    const parsedProd = new URL(baseUrl);
    if (parsedProd.hostname !== 'tmraicarcare.com' && parsedProd.hostname !== 'www.tmraicarcare.com') {
      throw new Error(`PRODUCTION_AUDIT=1 requires tmraicarcare.com host, got ${parsedProd.hostname}`);
    }
    if (bypassToken || shareUrl) {
      throw new Error('Preview bypass credentials MUST NOT be present during production audits.');
    }
  }

  let isLoopback = false;
  if (!isProdAudit) {
    try {
      isLoopback = isLoopbackHost(new URL(baseUrl).hostname);
    } catch {
      isLoopback = false;
    }
  }

  const usePreviewAuth = !isProdAudit && !isLoopback && Boolean(bypassToken || shareUrl);
  const origin = isProdAudit
    ? baseUrl.replace(/\/+$/, '')
    : assertSafePreviewTarget(baseUrl, {
        allowCredentialedAuth: usePreviewAuth,
        allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      });

  const extraHeaders = {};
  if (usePreviewAuth) {
    const { cookies } = await resolveOriginScopedPreviewCookies(pwRequest, origin, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
    });
    if (cookies.length > 0) {
      extraHeaders.Cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    }
    if (bypassToken) {
      extraHeaders['x-vercel-protection-bypass'] = bypassToken;
    }
  }

  const fetchRoute = async (route, init = {}) => {
    const res = await fetch(`${origin}${route}`, {
      redirect: 'manual',
      headers: extraHeaders,
      ...init,
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text };
  };

  // robots.txt & sitemap.xml
  const robotsRes = await fetchRoute('/robots.txt');
  assert.equal(robotsRes.status, 200);
  assert.match(robotsRes.text, /Sitemap:\s*https:\/\/tmraicarcare\.com\/sitemap\.xml/i);

  const sitemapRes = await fetchRoute('/sitemap.xml');
  assert.equal(sitemapRes.status, 200);
  assert.match(sitemapRes.headers.get('content-type') || '', /xml/i);
  assert.equal(FORBIDDEN_HOST_RE.test(sitemapRes.text), false);

  // Representative valid routes return 200 with accurate static canonical & robots
  const validRoutes = [
    ...Object.keys(seoCatalog.routes).filter((r) => r !== '/404'),
    `/products/${productsIndex[0].slug}`,
    `/products/${productsIndex[30].slug}`,
    `/products/${productsIndex[62].slug}`,
  ];
  for (const r of validRoutes) {
    const res = await fetchRoute(r);
    assert.equal(res.status, 200, `Expected HTTP 200 for ${r}, got ${res.status}`);
    const expectedCanonical = r === '/' ? `${CANONICAL_HOST}/` : `${CANONICAL_HOST}${r}`;
    const canonical = extractCanonical(res.text);
    assert.equal(canonical, expectedCanonical, `Live HTML canonical mismatch on ${r}: ${canonical}`);
    const robots = extractMetaAttr(res.text, 'name', 'robots');
    assert.match(robots || '', /^index,\s*follow/i, `Expected indexable robots meta on ${r}`);
  }

  // Unknown routes MUST return real HTTP 404 with noindex, follow and no canonical
  for (const badRoute of [
    '/definitely-nonexistent-page-404',
    '/services/nonexistent-service-404',
    '/products/not-a-real-sku-404',
  ]) {
    const res = await fetchRoute(badRoute);
    assert.equal(res.status, 404, `Expected real HTTP 404 for ${badRoute}, got ${res.status}`);
    const robots = extractMetaAttr(res.text, 'name', 'robots');
    assert.match(robots || '', /noindex,\s*follow/i, `Missing noindex on ${badRoute}`);
    assert.equal(/<link\s+rel=["']canonical["']/i.test(res.text), false, `${badRoute} must omit canonical`);
  }

  // Unknown API route returns HTTP 404
  const api404 = await fetchRoute('/api/nonexistent-endpoint');
  assert.equal(api404.status, 404, `Expected 404 on /api/nonexistent-endpoint, got ${api404.status}`);

  // Trailing slash cleanup redirects cleanly to extensionless URL
  const slashRes = await fetchRoute('/services/');
  assert.ok([301, 308].includes(slashRes.status), `Expected 301/308 redirect for /services/, got ${slashRes.status}`);
  assert.match(slashRes.headers.get('location') || '', /\/services$/);

  console.log(`[SEO Test] Live HTTP 200/404/308 & metadata verification passed against ${origin}.`);
}

async function main() {
  runStaticDistSeoChecks();
  const baseUrl = process.env.BASE_URL || '';
  if (baseUrl) {
    await runLiveHttpSeoChecks(baseUrl);
  }
}

main().catch((err) => {
  console.error('[SEO Test FAILED]', redactSecrets(err?.stack || err, getEnvPreviewSecrets()));
  process.exit(1);
});
