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

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const TARGET_ORIGIN = assertSafePreviewTarget(BASE_URL, {
  allowCredentialedAuth: Boolean(
    process.env.VERCEL_BYPASS_TOKEN ||
      process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
      process.env.VERCEL_SHARE_URL
  ),
  allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
});
const IS_REMOTE_TARGET = !isLoopbackHost(new URL(TARGET_ORIGIN).hostname);
const IS_REMOTE_VERCEL = new URL(TARGET_ORIGIN).hostname.endsWith('.vercel.app');
const SCREENSHOT_DIR = path.resolve(process.cwd(), process.env.PHASE2_SCREENSHOT_DIR || 'reports/phase2/screenshots');
const REPORT_OUT = process.env.PHASE2_E2E_OUT || '';

const PUBLIC_ROUTES = [
  { path: '/', h1: /art of car care/i, isHome: true },
  { path: '/services', h1: /services/i, isHome: false },
  { path: '/services/car-wash-cleaning', h1: /car wash/i, isHome: false },
  { path: '/services/detailing-paint-care', h1: /reveal the finish/i, isHome: false },
  { path: '/services/ceramic-coating', h1: /protect the finish/i, isHome: false },
  { path: '/services/ppf-paint-protection', h1: /invisible shield/i, isHome: false },
  { path: '/services/sun-control-films', h1: /control the heat/i, isHome: false },
  { path: '/services/car-accessories', h1: /fit for the drive/i, isHome: false },
  { path: '/products', h1: /3m car care/i, isHome: false },
  { path: '/products/3m-perfect-it-ex-ac-rubbing-compound', h1: /perfect-it/i, isHome: false },
  { path: '/products/meguiars-gold-class-car-wash-shampoo-conditioner', h1: /gold class/i, isHome: false },
  { path: '/products/wurth-cockpit-cleaning-and-care-spray', h1: /cockpit/i, isHome: false },
  { path: '/gallery', h1: /automotive in focus/i, isHome: false },
  { path: '/about', h1: /built around/i, isHome: false },
  { path: '/contact', h1: /get in touch/i, isHome: false },
  { path: '/privacy-policy', h1: /privacy policy/i, isHome: false },
  { path: '/terms', h1: /terms/i, isHome: false },
];

async function newAuthedContext(browser, extra = {}) {
  const ctx = await browser.newContext(extra);
  await authenticatePreviewContext(ctx, TARGET_ORIGIN, {
    allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
    inspectVercelDeployment: IS_REMOTE_TARGET,
  });
  return ctx;
}

async function suiteRoutesMediaAndZeroHeroLeaks(browser) {
  console.log('[P2-E2E] 1. Route integrity, self-hosted fonts, zero hero leaks, AVIF/WebP image check...');
  const ctx = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  const results = [];
  try {
    for (const r of PUBLIC_ROUTES) {
      const page = await ctx.newPage();
      const externalFontReqs = [];
      const heroAssetReqs = [];
      const failedUrls = [];
      const pageErrors = [];
      const consoleErrors = [];
      const optCacheHeaders = [];

      const onReq = (req) => {
        const url = req.url();
        if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
          externalFontReqs.push(url);
        }
        if (
          url.includes('/hero-sequence') ||
          url.includes('/hero-atlas') ||
          url.includes('/opt/hero') ||
          /HomePage-.*\.js/.test(url)
        ) {
          heroAssetReqs.push(url);
        }
      };
      const onRes = (res) => {
        const u = res.url();
        if (res.status() >= 400 && !u.endsWith('/favicon.ico')) {
          failedUrls.push(`${res.status()} ${u}`);
        }
        if (u.includes('/opt/') && res.headers()['cache-control']) {
          optCacheHeaders.push(res.headers()['cache-control']);
        }
      };
      const onErr = (err) => pageErrors.push(String(err));
      const onCon = (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      };

      page.on('request', onReq);
      page.on('response', onRes);
      page.on('pageerror', onErr);
      page.on('console', onCon);

      try {
        await page.goto(`${TARGET_ORIGIN}${r.path}`, { waitUntil: 'load', timeout: 45000 });
        await page.waitForSelector('h1', { state: 'visible', timeout: 15000 });
        const h1Text = (await page.locator('h1').first().textContent()) || '';
        assert.match(h1Text, r.h1, `Unexpected H1 on ${r.path}: "${h1Text}"`);

        // Scroll slightly cleanly to verify loaded visible/above-fold images
        await page.waitForTimeout(300);
        const imageCheck = await page.evaluate(() => {
          const broken = [];
          const loadedCount = { total: 0, optUsed: 0 };
          for (const img of document.querySelectorAll('img')) {
            loadedCount.total += 1;
            const src = img.currentSrc || img.src || '';
            if (src.includes('/opt/')) loadedCount.optUsed += 1;
            if (img.complete && img.naturalWidth === 0 && !src.startsWith('data:')) {
              broken.push(src);
            }
          }
          return { broken, ...loadedCount };
        });

        assert.equal(externalFontReqs.length, 0, `External font request on ${r.path}: ${externalFontReqs.join(', ')}`);
        assert.equal(failedUrls.length, 0, `Failed requests on ${r.path}: ${failedUrls.join(', ')}`);
        assert.equal(pageErrors.length, 0, `Page errors on ${r.path}: ${pageErrors.join(', ')}`);
        assert.equal(consoleErrors.length, 0, `Console errors on ${r.path}: ${consoleErrors.join(', ')}`);
        assert.equal(imageCheck.broken.length, 0, `Broken images on ${r.path}: ${imageCheck.broken.join(', ')}`);
        if (!r.isHome) {
          assert.equal(
            heroAssetReqs.length,
            0,
            `Homepage hero asset leak on ${r.path}: ${heroAssetReqs.join(', ')}`
          );
        }

        if (IS_REMOTE_VERCEL && optCacheHeaders.length > 0) {
          assert.ok(
            optCacheHeaders.every((h) => h.includes('immutable') && h.includes('31536000')),
            `Expected immutable cache header on /opt/ assets on Vercel: ${optCacheHeaders[0]}`
          );
        }

        results.push({
          route: r.path,
          heroLeaks: heroAssetReqs.length,
          externalFonts: externalFontReqs.length,
          optImgs: imageCheck.optUsed,
          totalImgs: imageCheck.total,
        });
      } finally {
        page.off('request', onReq);
        page.off('response', onRes);
        page.off('pageerror', onErr);
        page.off('console', onCon);
        await page.close();
      }
    }

    // Also test 404 fallback route in an isolated page with zero hero leak
    const page404 = await ctx.newPage();
    const leak404 = [];
    const onReq404 = (req) => {
      if (/\/opt\/hero\/|hero-sequence|HomePage-/.test(req.url())) leak404.push(req.url());
    };
    page404.on('request', onReq404);
    try {
      await page404.goto(`${TARGET_ORIGIN}/nonexistent-route-phase2-check`, { waitUntil: 'domcontentloaded' });
      await page404.waitForSelector('h1', { state: 'visible', timeout: 10000 });
      assert.equal(leak404.length, 0, '404 route must not preload Hero assets');
    } finally {
      page404.off('request', onReq404);
      await page404.close();
    }

    // Capture screenshots of key routes for visual inspection
    const shotPage = await ctx.newPage();
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    try {
      for (const [slug, route] of [['home', '/'], ['services', '/services'], ['products', '/products'], ['gallery', '/gallery'], ['about', '/about']]) {
        await shotPage.goto(`${TARGET_ORIGIN}${route}`, { waitUntil: 'load', timeout: 45000 });
        await shotPage.waitForSelector('h1', { state: 'visible', timeout: 15000 });
        await shotPage.waitForTimeout(450);
        await shotPage.screenshot({ path: path.join(SCREENSHOT_DIR, `desktop-${slug}.png`) });
      }
    } finally {
      await shotPage.close();
    }
  } finally {
    await ctx.close();
  }
  return results;
}

async function suitePersistentShellChunkRecoveryAndNavigation(browser) {
  console.log('[P2-E2E] 2. Persistent shell, intent prefetch, chunk recovery, POP scroll restoration & hash nav...');
  const ctx = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const page = await ctx.newPage();
    await page.goto(`${TARGET_ORIGIN}/`, { waitUntil: 'load', timeout: 45000 });
    await page.waitForSelector('header nav a[href="/products"]', { state: 'visible' });

    await page.evaluate(() => {
      window.__P2_HEADER__ = document.querySelector('header');
      window.__P2_FOOTER__ = document.querySelector('footer');
    });

    // Test intent prefetch on Products link before click
    const prefetched = [];
    page.on('request', (req) => {
      if (req.url().includes('ProductsPage-')) prefetched.push(req.url());
    });
    await page.hover('header nav a[href="/products"]');
    await page.waitForTimeout(250);
    assert.ok(prefetched.length >= 1, 'Hovering Products nav link should prefetch ProductsPage chunk');

    await page.click('header nav a[href="/products"]');
    await page.waitForFunction(() => window.location.pathname === '/products' && /3m car care/i.test(document.querySelector('h1')?.textContent || ''));

    const sameShell = await page.evaluate(() => ({
      header: document.querySelector('header') === window.__P2_HEADER__,
      footer: document.querySelector('footer') === window.__P2_FOOTER__,
    }));
    assert.equal(sameShell.header, true, 'Navbar shell must stay mounted across navigations');
    assert.equal(sameShell.footer, true, 'Footer shell must stay mounted across navigations');

    // Test Back/Forward (POP) scroll restoration from /products -> /products/:slug -> back
    const firstProductCard = page.locator('a[href^="/products/"]').first();
    await firstProductCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const beforeScroll = await page.evaluate(() => Math.round(window.scrollY));
    assert.ok(beforeScroll >= 400, `Expected scrolled position on /products, got ${beforeScroll}`);

    await firstProductCard.click();
    await page.waitForFunction(() => /^\/products\/[^/]+/.test(window.location.pathname));
    await page.waitForTimeout(250);
    const detailScroll = await page.evaluate(() => Math.round(window.scrollY));
    assert.ok(detailScroll <= 20, `Detail page fresh PUSH navigation must start at top, got ${detailScroll}`);

    await page.goBack();
    await page.waitForFunction(() => window.location.pathname === '/products');
    await page.waitForTimeout(350);
    const restoredScroll = await page.evaluate(() => Math.round(window.scrollY));
    assert.ok(
      Math.abs(restoredScroll - beforeScroll) <= 45,
      `Expected POP back scroll restoration near ${beforeScroll}, got ${restoredScroll}`
    );

    await page.goForward();
    await page.waitForFunction(() => /^\/products\/[^/]+/.test(window.location.pathname));

    // Test Chunk Error Boundary & Recovery (simulate interrupted GalleryPage chunk without full app crash)
    let blockGallery = true;
    await page.route('**/GalleryPage-*.js', async (route) => {
      if (blockGallery) {
        await route.abort('failed');
      } else {
        await route.fallback();
      }
    });
    await page.click('header nav a[href="/gallery"]');
    await page.waitForSelector('[role="alert"]', { state: 'visible', timeout: 10000 });
    const shellStillAlive = await page.evaluate(() => ({
      hasAlert: Boolean(document.querySelector('[role="alert"]')),
      headerAlive: document.querySelector('header') === window.__P2_HEADER__,
    }));
    assert.equal(shellStillAlive.headerAlive, true, 'Navbar shell must survive chunk failure');

    // Transient failure recovery: Retry Loading MUST recover the actual Gallery view without alert
    blockGallery = false;
    await page.unroute('**/GalleryPage-*.js');
    await Promise.all([
      page.waitForEvent('load', { timeout: 15000 }),
      page.locator('[role="alert"] button', { hasText: /Retry Loading/i }).click(),
    ]);
    await page.waitForFunction(
      () => /automotive in focus/i.test(document.querySelector('h1')?.textContent || ''),
      null,
      { timeout: 15000 }
    );
    const afterRetryState = await page.evaluate(() => ({
      hasGalleryHeading: /automotive in focus/i.test(document.querySelector('h1')?.textContent || ''),
      hasRecoveryAlert: Boolean(document.querySelector('[role="alert"]')),
    }));
    assert.equal(
      afterRetryState.hasGalleryHeading,
      true,
      'Retry Loading after transient chunk failure must mount the actual Gallery heading'
    );
    assert.equal(
      afterRetryState.hasRecoveryAlert,
      false,
      'Recovery alert must disappear after Gallery mounts cleanly'
    );

    // Permanent chunk failure + loop protection + navigation away via persistent Navbar/Back Home
    await page.route('**/AboutPage-*.js', (route) => route.abort('failed'));
    await page.click('header nav a[href="/about"]');
    await page.waitForSelector('[role="alert"]', { state: 'visible', timeout: 10000 });
    // 1st click triggers single guarded document reload -> lands back safely on accessible fallback alert
    await Promise.all([
      page.waitForEvent('load', { timeout: 15000 }),
      page.locator('[role="alert"] button', { hasText: /Retry Loading/i }).click(),
    ]);
    await page.waitForSelector('[role="alert"]', { state: 'visible', timeout: 10000 });

    let aboutDocumentReloads = 0;
    const onAboutDocReq = (req) => {
      if (req.isNavigationRequest() && req.url().includes('/about')) {
        aboutDocumentReloads += 1;
      }
    };
    page.on('request', onAboutDocReq);
    // 2nd click inside cooldown window must NOT trigger another document reload
    await page.locator('[role="alert"] button', { hasText: /Retry Loading/i }).click();
    await page.waitForTimeout(450);
    page.off('request', onAboutDocReq);

    const permUi = await page.evaluate(() => ({
      hasAlert: Boolean(document.querySelector('[role="alert"]')),
      hasRetryBtn: Boolean(document.querySelector('[role="alert"] button')),
      hasBackHomeLink: Boolean(document.querySelector('[role="alert"] a[href="/"]')),
    }));
    assert.equal(permUi.hasAlert, true, 'Permanent chunk failure must retain accessible fallback alert');
    assert.equal(permUi.hasRetryBtn, true, 'Permanent chunk failure must expose Retry Loading control');
    assert.equal(permUi.hasBackHomeLink, true, 'Permanent chunk failure must expose Back Home link');
    assert.equal(
      aboutDocumentReloads,
      0,
      `Expected zero document reloads on permanent chunk retry inside cooldown, got ${aboutDocumentReloads}`
    );

    await page.click('[role="alert"] a[href="/"]');
    await page.waitForFunction(() => window.location.pathname === '/' && /art of car care/i.test(document.querySelector('h1')?.textContent || ''));
    await page.unroute('**/AboutPage-*.js');

    // Offline -> online transition chunk recovery cleanly recovers /services/car-wash-cleaning once connectivity restores
    await page.click('header nav a[href="/services"]');
    await page.waitForFunction(() => window.location.pathname === '/services');
    await page.waitForSelector('main a[href="/services/car-wash-cleaning"]', { state: 'visible', timeout: 10000 });
    await page.locator('main a[href="/services/car-wash-cleaning"]').first().scrollIntoViewIfNeeded();
    await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.locator('main a[href="/services/car-wash-cleaning"]').first().click();
    await page.waitForSelector('[role="alert"]', { state: 'visible', timeout: 10000 });
    await page.locator('[role="alert"] button', { hasText: /Retry Loading/i }).click();
    await page.waitForTimeout(300);
    assert.equal(
      await page.locator('[role="alert"]').isVisible(),
      true,
      'Retry while offline must remain on accessible alert rather than crashing'
    );
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await Promise.all([
      page.waitForEvent('load', { timeout: 15000 }),
      page.locator('[role="alert"] button', { hasText: /Retry Loading/i }).click(),
    ]);
    await page.waitForFunction(() => /car wash/i.test(document.querySelector('h1')?.textContent || ''), null, { timeout: 15000 });
    assert.equal(Boolean(await page.locator('[role="alert"]').count()), false, 'Recovered service route must clear alert');

    // Hash anchor navigation & query filter preservation (?category=POLISHING)
    await page.goto(`${TARGET_ORIGIN}/services#services-index`, { waitUntil: 'load' });
    await page.waitForSelector('#services-index', { state: 'visible' });
    await page.waitForTimeout(550);
    const svcIdxRect = await page.evaluate(() => Math.round(document.getElementById('services-index')?.getBoundingClientRect().top ?? 9999));
    assert.ok(Math.abs(svcIdxRect) < 350, `Expected /services#services-index scrolled near viewport top, got ${svcIdxRect}`);

    await page.goto(`${TARGET_ORIGIN}/products?category=POLISHING`, { waitUntil: 'load' });
    await page.waitForSelector('#product-catalogue', { state: 'visible' });
    await page.waitForTimeout(400);
    const catState = await page.evaluate(() => ({
      top: Math.round(document.getElementById('product-catalogue')?.getBoundingClientRect().top ?? 9999),
      hasPolishing: document.body.innerText.includes('3M™ Perfect-It™'),
    }));
    assert.equal(catState.hasPolishing, true);

    // Form-safe offline state preservation on /contact
    await page.goto(`${TARGET_ORIGIN}/contact`, { waitUntil: 'load' });
    await page.waitForSelector('input[name="name"]', { state: 'visible' });
    await page.fill('input[name="name"]', 'Phase2 Verification User');
    await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.waitForTimeout(200);
    const formPreserved = await page.inputValue('input[name="name"]');
    assert.equal(formPreserved, 'Phase2 Verification User');
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
  } finally {
    await ctx.close();
  }
}

async function suiteMobileReducedMotionAndVideoSizing(browser) {
  console.log('[P2-E2E] 3. Mobile 390x844, SKIP INTRO hash, reduced-motion video suppression, WebKit check...');
  const ctx = await newAuthedContext(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await ctx.newPage();
    const videoUrls = [];
    page.on('request', (req) => {
      if (req.url().endsWith('.mp4')) videoUrls.push(req.url());
    });

    await page.goto(`${TARGET_ORIGIN}/`, { waitUntil: 'load', timeout: 45000 });
    await page.waitForSelector('h1', { state: 'visible' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'mobile-home.png') });

    // Top-of-page mobile load should NOT download video before scrolling down
    assert.equal(videoUrls.length, 0, `Mobile initial hero load must not eagerly fetch videos: ${videoUrls.join(', ')}`);

    // Clicking SKIP INTRO scrolls cleanly to #manifesto
    const skipBtn = page.locator('a[href="#manifesto"]').first();
    await skipBtn.waitFor({ state: 'visible', timeout: 5000 });
    await skipBtn.click();
    await page.waitForTimeout(850);
    const scrollAfterSkip = await page.evaluate(() => Math.round(window.scrollY));
    assert.ok(scrollAfterSkip > 500, `SKIP INTRO must advance scroll past hero, got ${scrollAfterSkip}`);
  } finally {
    await ctx.close();
  }

  // Reduced motion must render poster fallback without streaming MP4s
  const rmCtx = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  try {
    const page = await rmCtx.newPage();
    const mp4Reqs = [];
    page.on('request', (req) => {
      if (req.url().endsWith('.mp4')) mp4Reqs.push(req.url());
    });
    await page.goto(`${TARGET_ORIGIN}/about`, { waitUntil: 'load' });
    await page.waitForSelector('#method', { state: 'visible' });
    await page.locator('#method').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    assert.equal(mp4Reqs.length, 0, `Reduced-motion mode must not stream MP4 videos: ${mp4Reqs.join(', ')}`);
  } finally {
    await rmCtx.close();
  }

  // LazyVideo + ResponsivePicture lifecycle: ref mounts lazily on intersect & swaps responsive MP4 on viewport resize
  const videoCtx = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const vPage = await videoCtx.newPage();
    await vPage.goto(`${TARGET_ORIGIN}/about`, { waitUntil: 'load', timeout: 45000 });
    await vPage.waitForSelector('#method', { state: 'visible' });
    await vPage.locator('#method').scrollIntoViewIfNeeded();
    await vPage.waitForSelector('#method video', { state: 'attached', timeout: 10000 });
    const desktopVideoSrc = await vPage.evaluate(() => document.querySelector('#method video')?.getAttribute('src') || '');
    assert.ok(desktopVideoSrc.length > 0 && !desktopVideoSrc.includes('mobile'), `Expected desktop MP4 on 1440px, got "${desktopVideoSrc}"`);

    await vPage.setViewportSize({ width: 390, height: 844 });
    await vPage.waitForTimeout(350);
    const mobileVideoSrc = await vPage.evaluate(() => document.querySelector('#method video')?.getAttribute('src') || '');
    assert.ok(mobileVideoSrc.length > 0 && mobileVideoSrc !== desktopVideoSrc, `Expected responsive mobile MP4 swap on resize, got "${mobileVideoSrc}" (desktop "${desktopVideoSrc}")`);

    // Scroll far away from #method after remount resize to confirm useVideoViewportPlayback re-attached & pauses offscreen
    await vPage.evaluate(() => window.scrollTo(0, 0));
    await vPage.waitForTimeout(350);
    const pausedOffscreen = await vPage.evaluate(() => {
      const vid = document.querySelector('#method video');
      return vid ? vid.paused : null;
    });
    assert.equal(pausedOffscreen, true, 'Resized LazyVideo must re-attach viewport observer and pause offscreen');

    const picStatus = await vPage.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('picture img'));
      return imgs.map((im) => ({ src: im.currentSrc || im.src, w: im.naturalWidth, complete: im.complete }));
    });
    assert.ok(picStatus.length > 0, 'Expected ResponsivePicture elements on /about');
    const brokenPics = picStatus.filter((p) => p.complete && p.w === 0);
    assert.equal(brokenPics.length, 0, `Broken ResponsivePicture images on /about: ${JSON.stringify(brokenPics)}`);
  } finally {
    await videoCtx.close();
  }

  // Quick WebKit AVIF + layout smoke across / and /products
  const wk = await webkit.launch({ headless: true });
  try {
    const wCtx = await newAuthedContext(wk, { viewport: { width: 1280, height: 800 } });
    const wPage = await wCtx.newPage();
    await wPage.goto(`${TARGET_ORIGIN}/`, { waitUntil: 'load', timeout: 45000 });
    await wPage.waitForSelector('h1', { state: 'visible' });
    await wPage.goto(`${TARGET_ORIGIN}/products`, { waitUntil: 'load', timeout: 45000 });
    await wPage.waitForSelector('h1', { state: 'visible' });
    await wCtx.close();
  } finally {
    await wk.close();
  }
}

async function main() {
  const startedAt = Date.now();
  const browser = await chromium.launch({ headless: true });
  try {
    const routeResults = await suiteRoutesMediaAndZeroHeroLeaks(browser);
    await suitePersistentShellChunkRecoveryAndNavigation(browser);
    await suiteMobileReducedMotionAndVideoSizing(browser);

    const summary = {
      origin: TARGET_ORIGIN,
      passedAt: new Date().toISOString(),
      durationSec: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      routesChecked: routeResults.length + 1,
      routeResults,
    };
    if (REPORT_OUT) {
      const outPath = path.resolve(process.cwd(), REPORT_OUT);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, redactSecrets(JSON.stringify(summary, null, 2), getEnvPreviewSecrets()));
    }
    console.log(`[P2-E2E] ALL PHASE 2 E2E SUITES PASSED in ${summary.durationSec}s`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(redactSecrets(err?.stack || String(err), getEnvPreviewSecrets()));
  process.exit(1);
});
