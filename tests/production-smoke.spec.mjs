import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const axeScriptPath = require.resolve('axe-core/axe.min.js');
const axeSource = fs.readFileSync(axeScriptPath, 'utf8');
const productsIndex = require('../src/data/productsIndex.json');

const PROD_ORIGIN = 'https://tmraicarcare.com';

if (
  process.env.VERCEL_BYPASS_TOKEN ||
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
  process.env.VERCEL_SHARE_URL
) {
  throw new Error('Preview bypass/share credentials must never be set during read-only production verification.');
}

async function verifyHttpAndSecurityHeaders() {
  const routes200 = [
    '/',
    '/services',
    '/services/car-wash-cleaning',
    '/services/detailing-paint-care',
    '/services/ceramic-coating',
    '/services/ppf-paint-protection',
    '/services/sun-control-films',
    '/services/car-accessories',
    '/products',
    `/products/${productsIndex[0].slug}`,
    `/products/${productsIndex[62].slug}`,
    '/gallery',
    '/about',
    '/contact',
    '/privacy-policy',
    '/terms',
  ];

  for (const r of routes200) {
    const res = await fetch(`${PROD_ORIGIN}${r}`, { redirect: 'manual' });
    assert.equal(res.status, 200, `Live production ${r} returned HTTP ${res.status}`);
    const html = await res.text();
    const expectedCanonical = r === '/' ? `${PROD_ORIGIN}/` : `${PROD_ORIGIN}${r}`;
    assert.ok(html.includes(`<link rel="canonical" href="${expectedCanonical}"`), `Missing canonical on live ${r}`);
    assert.equal(/\btmrcarcare\.com\b/i.test(html), false, `Found forbidden legacy hostname on ${r}`);

    if (r === '/') {
      assert.ok(res.headers.get('content-security-policy'), 'Missing CSP header on /');
      assert.ok(res.headers.get('strict-transport-security'), 'Missing HSTS header on /');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(res.headers.get('referrer-policy'), 'Missing Referrer-Policy header on /');
      assert.ok(res.headers.get('permissions-policy'), 'Missing Permissions-Policy header on /');
    }
  }

  // Real HTTP 404 verification on production
  for (const r404 of ['/nonexistent-prod-smoke-404', '/products/nonexistent-product-slug-404']) {
    const res = await fetch(`${PROD_ORIGIN}${r404}`, { redirect: 'manual' });
    assert.equal(res.status, 404, `Expected HTTP 404 on ${r404}, got ${res.status}`);
    const html = await res.text();
    assert.match(html, /<meta\s+name=["']robots["']\s+content=["']noindex,\s*follow["']/i);
  }

  // Safe non-delivering Contact API checks (0 emails sent)
  const getApiRes = await fetch(`${PROD_ORIGIN}/api/contact`, { method: 'GET' });
  assert.equal(getApiRes.status, 405, `GET /api/contact should return 405, got ${getApiRes.status}`);

  const invalidPostRes = await fetch(`${PROD_ORIGIN}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'X' }),
  });
  assert.equal(invalidPostRes.status, 400, `Invalid empty POST /api/contact should return 400, got ${invalidPostRes.status}`);

  const missingApiRes = await fetch(`${PROD_ORIGIN}/api/does-not-exist-404`, { method: 'GET' });
  assert.equal(missingApiRes.status, 404, `Unknown /api/* should return 404, got ${missingApiRes.status}`);
}

async function verifyLiveBrowserHealth() {
  const browser = await chromium.launch({ headless: true });
  const a11yResults = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    for (const r of ['/', '/services', '/services/ceramic-coating', '/products', '/gallery', '/about', '/contact']) {
      await page.goto(`${PROD_ORIGIN}${r}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(450);
      await page.evaluate(axeSource);
      const axeOut = await page.evaluate(() =>
        window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })
      );
      a11yResults.push({ route: r, violations: axeOut.violations.length });
      assert.equal(axeOut.violations.length, 0, `Live production ${r} had ${axeOut.violations.length} axe violations`);
    }

    assert.equal(consoleErrors.length, 0, `Production console errors: ${consoleErrors.join('; ')}`);
    assert.equal(pageErrors.length, 0, `Production page errors: ${pageErrors.join('; ')}`);
    await ctx.close();
  } finally {
    await browser.close();
  }
  return a11yResults;
}

async function main() {
  const reportOut = process.env.PROD_SMOKE_OUT || '';
  await verifyHttpAndSecurityHeaders();
  const a11y = await verifyLiveBrowserHealth();
  const report = {
    origin: PROD_ORIGIN,
    capturedAt: new Date().toISOString(),
    httpAndSecurityPassed: true,
    a11yChecks: a11y,
  };
  if (reportOut) {
    const abs = path.resolve(process.cwd(), reportOut);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(report, null, 2));
  }
  console.log('[PROD SMOKE] Live production smoke & accessibility verified:', JSON.stringify(report));
}

main().catch((err) => {
  console.error('[PROD SMOKE FAILED]', err?.stack || err);
  process.exit(1);
});
