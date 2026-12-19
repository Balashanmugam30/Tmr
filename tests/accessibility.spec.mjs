import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import {
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  isLoopbackHost,
  redactSecrets,
} from './lib/previewAuth.mjs';

const require = createRequire(import.meta.url);
const axeScriptPath = require.resolve('axe-core/axe.min.js');
const axeSource = fs.readFileSync(axeScriptPath, 'utf8');

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4177').replace(/\/$/, '');
const IS_PROD_AUDIT = process.env.PRODUCTION_AUDIT === '1';

if (IS_PROD_AUDIT) {
  const host = new URL(BASE_URL).hostname;
  if (host !== 'tmraicarcare.com' && host !== 'www.tmraicarcare.com') {
    throw new Error(`PRODUCTION_AUDIT=1 requires tmraicarcare.com host, got ${host}`);
  }
  if (
    process.env.VERCEL_BYPASS_TOKEN ||
    process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
    process.env.VERCEL_SHARE_URL
  ) {
    throw new Error('Preview bypass credentials MUST NOT be present during production audits.');
  }
}

const ORIGIN = IS_PROD_AUDIT
  ? BASE_URL
  : assertSafePreviewTarget(BASE_URL, {
      allowCredentialedAuth: Boolean(
        process.env.VERCEL_BYPASS_TOKEN ||
          process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
          process.env.VERCEL_SHARE_URL
      ),
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
    });

const ROUTES = [
  '/',
  '/services',
  '/services/car-wash-cleaning',
  '/services/detailing-paint-care',
  '/services/ceramic-coating',
  '/services/ppf-paint-protection',
  '/services/sun-control-films',
  '/services/car-accessories',
  '/products',
  '/products/3m-perfect-it-ex-ac-rubbing-compound',
  '/gallery',
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms',
  '/nonexistent-page-404',
];

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function runAxeOnPage(page, label) {
  // Evaluate via CDP Runtime.evaluate so strict script-src CSP stays active on preview/production
  await page.evaluate(axeSource);
  const results = await page.evaluate(async (tags) => {
    // Wait for animations/fonts briefly before audit
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    return window.axe.run(document, {
      runOnly: { type: 'tag', values: tags },
    });
  }, AXE_TAGS);

  const violations = (results.violations || []).map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 5).map((n) => ({
      target: n.target,
      failureSummary: n.failureSummary,
    })),
  }));

  if (violations.length > 0) {
    console.error(`[A11Y VIOLATION] ${label}:`, JSON.stringify(violations, null, 2));
  }
  return { label, violationCount: violations.length, violations };
}

async function main() {
  const reportOut = process.env.A11Y_REPORT_OUT || '';
  const browser = await chromium.launch({ headless: true });
  const checks = [];

  try {
    for (const vpSpec of [
      { name: 'desktop', viewport: { width: 1440, height: 900 } },
      { name: 'mobile', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    ]) {
      const ctx = await browser.newContext(vpSpec);
      if (!IS_PROD_AUDIT) {
        await authenticatePreviewContext(ctx, ORIGIN, {
          allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
          inspectVercelDeployment: !isLoopbackHost(new URL(ORIGIN).hostname),
        });
      }

      try {
        for (const route of ROUTES) {
          const page = await ctx.newPage();
          await page.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await page.waitForSelector('header', { state: 'attached', timeout: 8000 });
          if (route === '/') {
            // Trigger deferred below-fold mount so full homepage WCAG surface is scanned
            await page.mouse.move(10, 10);
            await page.waitForSelector('#manifesto', { state: 'attached', timeout: 6000 });
            await page.waitForTimeout(250);
          } else {
            await page.waitForTimeout(350);
          }
          checks.push(await runAxeOnPage(page, `${vpSpec.name}:${route}`));
          await page.close();
        }

        // Interactive states
        if (vpSpec.name === 'mobile') {
          const drawerPage = await ctx.newPage();
          await drawerPage.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' });
          await drawerPage.waitForTimeout(400);
          await drawerPage.getByRole('button', { name: 'Toggle Navigation Menu' }).click();
          await drawerPage.waitForTimeout(250);
          checks.push(await runAxeOnPage(drawerPage, 'mobile:open-drawer'));
          await drawerPage.keyboard.press('Escape');
          await drawerPage.waitForTimeout(150);
          const isOpen = await drawerPage.evaluate(
            () => document.getElementById('tmr-mobile-navigation-drawer')?.hasAttribute('open') ?? false
          );
          assert.equal(isOpen, false, 'Escape key must close mobile drawer');
          await drawerPage.close();
        } else {
          // Keyboard Skip-link test on desktop
          const skipPage = await ctx.newPage();
          await skipPage.goto(`${ORIGIN}/services`, { waitUntil: 'domcontentloaded' });
          await skipPage.waitForSelector('a[href="#main-content"]', { state: 'attached', timeout: 8000 });
          await skipPage.keyboard.press('Tab');
          const focusedHref = await skipPage.evaluate(() => document.activeElement?.getAttribute('href'));
          assert.equal(focusedHref, '#main-content', 'First Tab must focus Skip to main content link');

          // Gallery Lightbox interactive accessibility scan
          const lbPage = await ctx.newPage();
          await lbPage.goto(`${ORIGIN}/gallery`, { waitUntil: 'domcontentloaded' });
          await lbPage.waitForTimeout(350);
          await lbPage.locator('[aria-label^="View full image:"]').first().click();
          await lbPage.waitForTimeout(250);
          checks.push(await runAxeOnPage(lbPage, 'desktop:gallery-lightbox'));
          await lbPage.keyboard.press('Escape');
          await lbPage.waitForTimeout(150);
          await lbPage.close();

          // Contact page Error state (offline / mocked 502) without sending real emails
          const contactPage = await ctx.newPage();
          await contactPage.route('**/api/contact', async (routeReq) => {
            await routeReq.fulfill({
              status: 502,
              contentType: 'application/json',
              body: JSON.stringify({ error: 'Mocked error state check' }),
            });
          });
          await contactPage.goto(`${ORIGIN}/contact`, { waitUntil: 'domcontentloaded' });
          await contactPage.fill('#contact-name', 'Test User');
          await contactPage.fill('#contact-phone', '+91 98765 43210');
          await contactPage.fill('#contact-vehicle', 'Honda City');
          await contactPage.getByRole('button', { name: /SUBMIT ENQUIRY/i }).click();
          await contactPage.locator('[role="alert"]').waitFor({ state: 'visible', timeout: 5000 });
          checks.push(await runAxeOnPage(contactPage, 'desktop:contact-error-state'));
          await contactPage.close();
          await skipPage.close();
        }
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }

  const totalViolations = checks.reduce((sum, item) => sum + item.violationCount, 0);
  if (reportOut) {
    const outAbs = path.resolve(process.cwd(), reportOut);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(
      outAbs,
      redactSecrets(
        JSON.stringify(
          {
            origin: ORIGIN,
            totalChecks: checks.length,
            totalViolations,
            checks,
          },
          null,
          2
        ),
        getEnvPreviewSecrets()
      )
    );
  }
  console.log(`[A11Y] Completed ${checks.length} axe-core WCAG 2.2 AA scans. Total violations: ${totalViolations}`);
  assert.equal(totalViolations, 0, `Expected 0 WCAG 2.2 AA violations, found ${totalViolations}`);
}

main().catch((err) => {
  console.error('[A11Y FAILED]', redactSecrets(err?.stack || err, getEnvPreviewSecrets()));
  process.exit(1);
});
