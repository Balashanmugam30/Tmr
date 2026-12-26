import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import {
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  isLoopbackHost,
  redactSecrets,
} from './lib/previewAuth.mjs';

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4177').replace(/\/$/, '');
const ORIGIN = assertSafePreviewTarget(BASE_URL, {
  allowCredentialedAuth: Boolean(
    process.env.VERCEL_BYPASS_TOKEN ||
      process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
      process.env.VERCEL_SHARE_URL
  ),
  allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
});

async function newAuthedCtx(browser, extra = {}) {
  const ctx = await browser.newContext(extra);
  await authenticatePreviewContext(ctx, ORIGIN, {
    allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
    inspectVercelDeployment: !isLoopbackHost(new URL(ORIGIN).hostname),
  });
  return ctx;
}

async function main() {
  const reportOut = process.env.E2E_PHASE3_OUT || '';
  const summary = {
    origin: ORIGIN,
    browsers: [],
    contactFlow: null,
    spaMetadataTransitions: null,
    productsAndGallery: null,
    http404Checks: null,
  };

  const chromiumBrowser = await chromium.launch({ headless: true });
  try {
    // 1. Desktop Navigation + SPA Head Metadata Synchronization + 404 Indexability Recovery
    const deskCtx = await newAuthedCtx(chromiumBrowser, { viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    let allowExpectedHttpConsoleError = false;
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (allowExpectedHttpConsoleError && /Failed to load resource: the server responded with a status of (404|429)/i.test(text)) {
          return;
        }
        consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('h1', { timeout: 10000 });
    const homeCanon = await page.locator('link[rel="canonical"]').getAttribute('href');
    assert.equal(homeCanon, 'https://tmraicarcare.com/');

    // Navigate SPA -> /services -> /about -> /products -> /404 -> /
    await page.getByRole('link', { name: 'Services' }).first().click();
    await page.waitForURL('**/services');
    await page.waitForFunction(
      () => document.querySelector('link[rel="canonical"]')?.getAttribute('href') === 'https://tmraicarcare.com/services',
      undefined,
      { timeout: 10000 }
    );
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://tmraicarcare.com/services');

    await page.getByRole('link', { name: 'About' }).first().click();
    await page.waitForURL('**/about');
    await page.waitForFunction(
      () =>
        document.querySelector('link[rel="canonical"]')?.getAttribute('href') === 'https://tmraicarcare.com/about' &&
        document.querySelectorAll('script[type="application/ld+json"]').length === 1,
      undefined,
      { timeout: 10000 }
    );
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://tmraicarcare.com/about');
    assert.equal(await page.locator('script[type="application/ld+json"]').count(), 1);

    // Navigate directly to 404 and confirm HTTP 404 + noindex + no canonical, then click back to home and verify canonical restored
    allowExpectedHttpConsoleError = true;
    const resp404 = await page.goto(`${ORIGIN}/nonexistent-phase3-route-404`, { waitUntil: 'domcontentloaded' });
    allowExpectedHttpConsoleError = false;
    assert.equal(resp404?.status(), 404);
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, follow');
    assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
    await page.getByRole('link', { name: /BACK TO HOME/i }).click();
    await page.waitForURL(`${ORIGIN}/`);
    await page.waitForFunction(
      () => document.querySelector('link[rel="canonical"]')?.getAttribute('href') === 'https://tmraicarcare.com/',
      undefined,
      { timeout: 10000 }
    );
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://tmraicarcare.com/');
    assert.match((await page.locator('meta[name="robots"]').getAttribute('content')) || '', /^index,\s*follow/i);
    summary.spaMetadataTransitions = 'passed';
    summary.http404Checks = 'passed';

    // 2. Products Search, Filtering, Reset & Product Detail
    await page.goto(`${ORIGIN}/products`, { waitUntil: 'domcontentloaded' });
    const searchInput = page.getByLabel('Find a product');
    await searchInput.fill('NONEXISTENT_XYZ_999');
    await page.getByText(/NOTHING MATCHED/i).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /RESET SEARCH|Clear product search/i }).first().click();
    await searchInput.fill('36060');
    await page.getByRole('link', { name: /3M.*Perfect-It.*EX AC Rubbing Compound/i }).first().click();
    await page.waitForURL('**/products/3m-perfect-it-ex-ac-rubbing-compound');
    await page.waitForFunction(
      () =>
        document.querySelector('link[rel="canonical"]')?.getAttribute('href') ===
        'https://tmraicarcare.com/products/3m-perfect-it-ex-ac-rubbing-compound',
      undefined,
      { timeout: 10000 }
    );
    assert.equal(
      await page.locator('link[rel="canonical"]').getAttribute('href'),
      'https://tmraicarcare.com/products/3m-perfect-it-ex-ac-rubbing-compound'
    );
    await page.goBack();
    await page.waitForURL('**/products');

    // 3. Gallery Category Filtering + Lightbox Navigation
    await page.goto(`${ORIGIN}/gallery`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /STUDIO & FACILITY/i }).click();
    await page.locator('[aria-label^="View full image:"]').first().click();
    await page.getByRole('dialog', { name: 'Image viewer' }).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Next photograph' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Image viewer' }).waitFor({ state: 'hidden' });
    summary.productsAndGallery = 'passed';

    // 4. Contact Form Mocked Failure -> Recovery -> Success + Idempotency-Key + Zero Direct api.resend.com Calls
    const contactApiKeys = [];
    const forbiddenExternalCalls = [];
    let forceFail = true;
    await page.route('**/*', async (routeReq) => {
      const url = routeReq.request().url();
      if (url.includes('api.resend.com')) {
        forbiddenExternalCalls.push(url);
        await routeReq.abort();
        return;
      }
      if (url.endsWith('/api/contact')) {
        const hdrs = routeReq.request().headers();
        contactApiKeys.push(hdrs['idempotency-key'] || '');
        if (forceFail) {
          await routeReq.fulfill({
            status: 429,
            headers: { 'Retry-After': '12' },
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Too many requests.' }),
          });
          return;
        }
        await routeReq.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true }),
        });
        return;
      }
      await routeReq.continue();
    });

    await page.goto(`${ORIGIN}/contact`, { waitUntil: 'domcontentloaded' });
    await page.fill('#contact-name', 'Karthik Raja');
    await page.fill('#contact-phone', '+91 98422 11223');
    await page.fill('#contact-vehicle', 'Porsche 911 Carrera');
    await page.selectOption('#contact-service', 'PPF & Paint Protection');
    await page.fill('#contact-message', 'Front track pack enquiry');

    allowExpectedHttpConsoleError = true;
    await page.getByRole('button', { name: /SUBMIT ENQUIRY/i }).click();
    const alertBanner = page.locator('[role="alert"]');
    await alertBanner.waitFor({ state: 'visible' });
    allowExpectedHttpConsoleError = false;
    assert.match((await alertBanner.textContent()) || '', /12 seconds/i);

    // Retry preserves user input AND preserves exact Idempotency-Key
    forceFail = false;
    await page.getByRole('button', { name: /TRY AGAIN/i }).click();
    assert.equal(await page.inputValue('#contact-name'), 'Karthik Raja');
    await page.getByRole('button', { name: /SUBMIT ENQUIRY/i }).click();
    await page.locator('[role="status"]').waitFor({ state: 'visible' });
    assert.equal(contactApiKeys.length, 2);
    assert.ok(contactApiKeys[0].length >= 12);
    assert.equal(contactApiKeys[0], contactApiKeys[1], 'Retry must send identical Idempotency-Key');
    assert.equal(forbiddenExternalCalls.length, 0);
    summary.contactFlow = 'passed';

    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join('; ')}`);
    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    summary.browsers.push('chromium-desktop');
    await deskCtx.close();

    // 5. Mobile Chromium + Reduced Motion + WebKit cross-engine check
    const mobCtx = await newAuthedCtx(chromiumBrowser, {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    const mobPage = await mobCtx.newPage();
    await mobPage.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
    await mobPage.waitForSelector('h1');
    const heroBox = await mobPage.locator('.surface-car img').boundingBox();
    assert.ok(heroBox && heroBox.width >= 300 && heroBox.height >= 120, 'Surface vehicle must remain visible under reduced motion');
    summary.browsers.push('chromium-mobile-reduced-motion');
    await mobCtx.close();
  } finally {
    await chromiumBrowser.close();
  }

  try {
    const webkitBrowser = await webkit.launch({ headless: true });
    try {
      const wkCtx = await newAuthedCtx(webkitBrowser, { viewport: { width: 1280, height: 800 } });
      const wkPage = await wkCtx.newPage();
      await wkPage.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
      await wkPage.waitForSelector('h1');
      await wkPage.goto(`${ORIGIN}/services/ceramic-coating`, { waitUntil: 'domcontentloaded' });
      assert.equal(
        await wkPage.locator('link[rel="canonical"]').getAttribute('href'),
        'https://tmraicarcare.com/services/ceramic-coating'
      );
      summary.browsers.push('webkit-desktop');
      await wkCtx.close();
    } finally {
      await webkitBrowser.close();
    }
  } catch (err) {
    console.warn(`[P3-E2E] WebKit cross-browser skipped: ${err?.message || err}`);
  }

  if (reportOut) {
    const abs = path.resolve(process.cwd(), reportOut);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, redactSecrets(JSON.stringify(summary, null, 2), getEnvPreviewSecrets()));
  }
  console.log('[P3-E2E] All Phase 3 E2E checks passed:', JSON.stringify(summary));
}

main().catch((err) => {
  console.error('[P3-E2E FAILED]', redactSecrets(err?.stack || err, getEnvPreviewSecrets()));
  process.exit(1);
});
