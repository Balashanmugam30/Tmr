import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import {
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  redactSecrets,
} from './lib/previewAuth.mjs';

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const TARGET_ORIGIN = assertSafePreviewTarget(BASE_URL, {
  allowCredentialedAuth: Boolean(
    process.env.VERCEL_BYPASS_TOKEN ||
      process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
      process.env.VERCEL_SHARE_URL
  ),
  allowCustomPreviewOrigin: Boolean(process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN),
});
const TARGET_HOST = new URL(TARGET_ORIGIN).hostname;
const IS_REMOTE_TARGET = !['127.0.0.1', 'localhost', '::1'].includes(TARGET_HOST);
const IS_REMOTE_VERCEL_PREVIEW = IS_REMOTE_TARGET && TARGET_HOST.endsWith('.vercel.app');
const REPORT_OUT = process.env.E2E_REPORT_OUT || '';

// Complete union of original 16 requested widths + supplementary intermediate widths (20 total)
const VIEWPORT_WIDTHS = [
  320, 360, 375, 390, 412, 414, 430, 480, 600, 640,
  768, 820, 834, 1024, 1280, 1366, 1440, 1536, 1920, 2560,
];

const GEOMETRY_SCENARIOS = [
  { name: 'mobile-se-320x568', width: 320, height: 568, touch: true },
  { name: 'mobile-360x640', width: 360, height: 640, touch: true },
  { name: 'mobile-375x667', width: 375, height: 667, touch: true },
  { name: 'mobile-390x844', width: 390, height: 844, touch: true },
  { name: 'mobile-414x896', width: 414, height: 896, touch: true },
  { name: 'mobile-landscape-844x390', width: 844, height: 390, touch: true },
  { name: 'tablet-portrait-768x1024', width: 768, height: 1024, touch: true },
  { name: 'tablet-landscape-1024x768', width: 1024, height: 768, touch: true },
  { name: 'desktop-short-1280x500', width: 1280, height: 500, touch: false },
  { name: 'laptop-short-1366x768', width: 1366, height: 768, touch: false },
  { name: 'desktop-1440x900', width: 1440, height: 900, touch: false },
];

const EXPECTED_ROUTE_HEADINGS = {
  '/': /art of car care/i,
  '/services': /services/i,
  '/services/car-wash-cleaning': /car wash/i,
  '/services/detailing-paint-care': /reveal the finish/i,
  '/services/ceramic-coating': /protect the finish/i,
  '/services/ppf-paint-protection': /invisible shield/i,
  '/services/sun-control-films': /control the heat/i,
  '/services/car-accessories': /fit for the drive/i,
  '/products': /3m car care/i,
  '/gallery': /automotive in focus/i,
  '/about': /built around/i,
  '/contact': /get in touch/i,
  '/privacy-policy': /privacy policy/i,
  '/terms': /terms/i,
};

function decodeJsonStringField(block, key) {
  const match = block.match(new RegExp(`"${key}":\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!match) return '';
  try {
    return JSON.parse(`"${match[1]}"`);
  } catch {
    return match[1];
  }
}

function extractProductCatalogMeta() {
  const prodSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/data/products.ts'), 'utf8');
  const blocks = prodSrc.split(/\r?\n  \{\r?\n    "id": "/).slice(1);
  return blocks
    .map((block) => {
      const route = decodeJsonStringField(block, 'detailRoute');
      const name = decodeJsonStringField(block, 'name');
      const seoH1 = decodeJsonStringField(block, 'seoH1');
      const sku = decodeJsonStringField(block, 'sku');
      return {
        route,
        name,
        expectedH1: seoH1 || name,
        sku,
      };
    })
    .filter((item) => Boolean(item.route));
}

function extractAppRouteTemplates() {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const rawPaths = [...appSrc.matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
  const sampleSlug = extractProductCatalogMeta()[0]?.route || '/products/3m-perfect-it-ex-ac-rubbing-compound';
  const routes = [];
  for (const p of rawPaths) {
    if (p === '*') continue;
    if (p === '/') routes.push('/');
    else if (p === 'products/:slug') routes.push(sampleSlug);
    else routes.push(p.startsWith('/') ? p : `/${p}`);
  }
  return [...new Set(routes)];
}

function urlFor(routePath) { return TARGET_ORIGIN + routePath; }

function shouldIgnoreConsoleError(text) {
  if (!IS_REMOTE_VERCEL_PREVIEW) return false;
  // Vercel platform injects vercel.live preview toolbar script which our strict production CSP intentionally blocks
  return (
    text.includes('https://vercel.live/_next-live/feedback/feedback.js') &&
    /content[- ]security[- ]policy|script-src/i.test(text)
  );
}

function attachStrictErrorListeners(page, store) {
  page.on('pageerror', (err) => store.pageErrors.push(`${page.url()}: ${String(err)}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!shouldIgnoreConsoleError(txt)) {
        store.consoleErrors.push(`${page.url()}: ${txt}`);
      }
    }
  });
  page.on('requestfailed', (req) => {
    const reqUrl = req.url();
    const errText = req.failure()?.errorText || '';
    if (!reqUrl.startsWith(TARGET_ORIGIN)) return;
    const isBenignAbort =
      errText === 'net::ERR_ABORTED' ||
      errText === 'NS_BINDING_ABORTED' ||
      errText === 'NS_ERROR_PARSED_DATA_CACHED' ||
      errText.toLowerCase().includes('cancelled') ||
      errText.toLowerCase().includes('aborted');
    if (
      isBenignAbort &&
      (reqUrl.includes('/hero-sequence') ||
        reqUrl.includes('/hero-atlas/') ||
        reqUrl.includes('/opt/hero/') ||
        /\.(mp4|webm)(\?|$)/i.test(reqUrl) ||
        req.resourceType() === 'media' ||
        req.resourceType() === 'image')
    ) {
      return;
    }
    if (store.allowNetworkFaults) return;
    store.failedRequiredRequests.push(`${req.method()} ${reqUrl} -> ${errText}`);
  });
  page.on('response', (res) => {
    if (store.allowNetworkFaults) return;
    const resUrl = res.url();
    if (!resUrl.startsWith(TARGET_ORIGIN)) return;
    if (res.status() >= 400) {
      store.failedRequiredRequests.push(`${res.status()} ${resUrl}`);
    }
  });
}

async function newAuthedContext(browser, extra = {}) {
  const context = await browser.newContext(extra);
  await authenticatePreviewContext(context, TARGET_ORIGIN, {
    allowCustomPreviewOrigin: Boolean(process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN),
    inspectVercelDeployment: IS_REMOTE_TARGET,
  });
  return context;
}

async function runDesktopHeroCarouselAndExitRaceSuite(browser) {
  console.log('[E2E] 1. Desktop Hero, Sticky Geometry, Carousel Keyboard, Stale Route Exit');
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errs = { pageErrors: [], consoleErrors: [], failedRequiredRequests: [], allowNetworkFaults: false };
  attachStrictErrorListeners(page, errs);

  await page.goto(urlFor('/'), { waitUntil: 'domcontentloaded' });
  await page.locator('.surface-car img').evaluate(img => img.decode());
  await page.locator('.surface a').click();
  await page.waitForURL('**/services');
  assert.equal(await page.locator('.surface').count(), 0);
  // ProductHeroCarousel keyboard navigation state-change check (P1-V07)
  await page.goto(urlFor('/products'), { waitUntil: 'domcontentloaded' });
  const carousel = page.locator('[aria-roledescription="carousel"]').first();
  await carousel.waitFor({ state: 'visible', timeout: 15000 });
  await carousel.scrollIntoViewIfNeeded();

  const initialSlideState = await page.evaluate(() => {
    const root = document.querySelector('[aria-roledescription="carousel"]');
    const counter = root?.querySelector('span.font-mono')?.textContent?.trim() || '';
    const pressedIdx = [...(root?.querySelectorAll('button[aria-pressed]') || [])].findIndex(
      (b) => b.getAttribute('aria-pressed') === 'true'
    );
    return { counter, pressedIdx };
  });
  assert.ok(initialSlideState.counter.startsWith('01 /'), `Expected initial slide 01, got ${initialSlideState.counter}`);
  assert.equal(initialSlideState.pressedIdx, 0, 'First carousel card must initially be aria-pressed="true"');

  const firstCard = carousel.locator('button[aria-pressed]').first();
  await firstCard.focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => {
    const root = document.querySelector('[aria-roledescription="carousel"]');
    return root?.querySelector('span.font-mono')?.textContent?.trim().startsWith('02 /');
  }, undefined, { timeout: 4000 });
  const afterArrowRight = await page.evaluate(() => {
    const root = document.querySelector('[aria-roledescription="carousel"]');
    return [...(root?.querySelectorAll('button[aria-pressed]') || [])].findIndex(
      (b) => b.getAttribute('aria-pressed') === 'true'
    );
  });
  assert.equal(afterArrowRight, 1, 'ArrowRight must update aria-pressed card to index 1');

  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => {
    const root = document.querySelector('[aria-roledescription="carousel"]');
    return root?.querySelector('span.font-mono')?.textContent?.trim().startsWith('01 /');
  }, undefined, { timeout: 4000 });

  await carousel.locator('[aria-label="Next featured product"]').click();
  await page.waitForFunction(() => {
    const root = document.querySelector('[aria-roledescription="carousel"]');
    return root?.querySelector('span.font-mono')?.textContent?.trim().startsWith('02 /');
  }, undefined, { timeout: 4000 });

  assert.equal(errs.pageErrors.length, 0, `pageErrors: ${errs.pageErrors.join('; ')}`);
  assert.equal(errs.consoleErrors.length, 0, `consoleErrors: ${errs.consoleErrors.join('; ')}`);
  assert.equal(errs.failedRequiredRequests.length, 0, `failed requests: ${errs.failedRequiredRequests.join('; ')}`);
  await context.close();
}

async function runMobileTouchDialogFocusAndOrientationSuite(browser) {
  console.log('[E2E] 2. Mobile Real Touch Scroll, Focus Restoration & Orientation Dialog Suite');
  const context = await newAuthedContext(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const errs = { pageErrors: [], consoleErrors: [], failedRequiredRequests: [], allowNetworkFaults: false };
  attachStrictErrorListeners(page, errs);

  await page.goto(urlFor('/'), { waitUntil: 'domcontentloaded' });
  await page.locator('.surface-car img').evaluate(img => img.decode());
  await page.mouse.wheel(0, 350);
  await page.waitForFunction(() => scrollY > 0);

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);

  const menuBtn = page.locator('button[aria-label="Toggle Navigation Menu"]').first();

  // Case A: Open -> verify focus moves into dialog -> Escape -> verify focus returns to menu toggle button!
  await menuBtn.click();
  await page.waitForFunction(() => Boolean(document.querySelector('dialog.tmr-mobile-drawer')?.open), undefined, { timeout: 4000 });
  const insideDialog = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.tmr-mobile-drawer');
    const bg = dlg ? getComputedStyle(dlg).backgroundColor : '';
    return {
      focusedInside: Boolean(dlg && dlg.contains(document.activeElement)),
      bg,
    };
  });
  assert.equal(insideDialog.focusedInside, true, 'Opening dialog must focus control inside dialog');
  assert.ok(
    insideDialog.bg.startsWith('rgba(5, 5, 5') || insideDialog.bg === 'rgb(5, 5, 5)',
    `Drawer background must remain studio dark (got ${insideDialog.bg})`
  );

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog.tmr-mobile-drawer')?.open, undefined, { timeout: 4000 });
  await page.waitForTimeout(100);
  const focusAfterEsc = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '');
  assert.equal(focusAfterEsc, 'Toggle Navigation Menu', `Focus must restore to Toggle Navigation Menu after Escape (got ${focusAfterEsc})`);

  // Case B: Open -> click Close button -> verify focus returns to menu toggle button!
  await menuBtn.click();
  await page.waitForFunction(() => Boolean(document.querySelector('dialog.tmr-mobile-drawer')?.open), undefined, { timeout: 4000 });
  await page.locator('button[aria-label="Close Navigation Menu"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog.tmr-mobile-drawer')?.open, undefined, { timeout: 4000 });
  await page.waitForTimeout(100);
  const focusAfterCloseBtn = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '');
  assert.equal(focusAfterCloseBtn, 'Toggle Navigation Menu', `Focus must restore after Close button click (got ${focusAfterCloseBtn})`);

  // Case C: Orientation flip 390x844 -> 844x390 landscape while menu open -> dialog stays usable without X overflow -> 1024x768 auto-close
  await menuBtn.click();
  await page.waitForFunction(() => Boolean(document.querySelector('dialog.tmr-mobile-drawer')?.open), undefined, { timeout: 4000 });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(250);
  const landscapeDialog = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.tmr-mobile-drawer');
    return {
      open: Boolean(dlg?.open),
      overflowX: dlg ? dlg.scrollWidth > dlg.clientWidth + 1 : false,
    };
  });
  assert.equal(landscapeDialog.open, true, 'Drawer must remain open under 844px (<1024px) landscape orientation');
  assert.equal(landscapeDialog.overflowX, false, 'Drawer must have 0 horizontal overflow in landscape orientation');

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForFunction(() => !document.querySelector('dialog.tmr-mobile-drawer')?.open, undefined, { timeout: 4000 });
  await page.evaluate(() => window.scrollTo(0, 480));
  await page.waitForTimeout(200);
  const afterDesktopBreakpoint = await page.evaluate(() => ({
    open: Boolean(document.querySelector('dialog.tmr-mobile-drawer')?.open),
    bodyOverflow: getComputedStyle(document.body).overflow,
    scrollY: window.scrollY,
  }));
  assert.equal(afterDesktopBreakpoint.open, false, 'Drawer must auto-close at >=1024px breakpoint');
  assert.notEqual(afterDesktopBreakpoint.bodyOverflow, 'hidden', 'Body must not stay scroll-locked');
  assert.ok(afterDesktopBreakpoint.scrollY > 200, 'Page must remain scrollable after breakpoint cross');

  // Real touch event swipe gesture verification on ProductHeroCarousel (touchStart -> touchMove -> touchEnd)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(urlFor('/products'), { waitUntil: 'domcontentloaded' });
  const touchCarousel = page.locator('[aria-roledescription="carousel"]').first();
  await touchCarousel.waitFor({ state: 'visible', timeout: 15000 });
  await touchCarousel.scrollIntoViewIfNeeded();
  const stageBox = await touchCarousel.locator('.cursor-grab').first().boundingBox();
  assert.ok(stageBox, 'Expected visible carousel touch stage box');
  const cdp = await context.newCDPSession(page);
  const cy = Math.round(stageBox.y + stageBox.height / 2);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: Math.round(stageBox.x + stageBox.width * 0.8), y: cy }],
  });
  for (let s = 1; s <= 4; s++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: Math.round(stageBox.x + stageBox.width * (0.8 - s * 0.15)), y: cy }],
    });
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => {
    const root = document.querySelector('[aria-roledescription="carousel"]');
    return root?.querySelector('span.font-mono')?.textContent?.trim().startsWith('02 /');
  }, undefined, { timeout: 5000 });

  assert.equal(errs.pageErrors.length, 0, `Mobile pageErrors: ${errs.pageErrors.join('; ')}`);
  assert.equal(errs.consoleErrors.length, 0, `Mobile consoleErrors: ${errs.consoleErrors.join('; ')}`);
  assert.equal(errs.failedRequiredRequests.length, 0, `Mobile failedRequests: ${errs.failedRequiredRequests.join('; ')}`);
  await context.close();
}

async function runDynamicReducedMotionSuite(browser) {
  const ctx = await newAuthedContext(browser);
  const page = await ctx.newPage();
  await page.goto(urlFor('/'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('.surface')?.offsetHeight === innerHeight);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => document.querySelector('.surface')?.offsetHeight > innerHeight);
  await ctx.close();
}

async function runResponsiveMatrixGeometryAndAllRoutes(browser) {
  const routeTemplates = extractAppRouteTemplates();
  const productCatalog = extractProductCatalogMeta();
  console.log(`[E2E] 5. Responsive Matrix (${VIEWPORT_WIDTHS.length} widths x ${routeTemplates.length} templates = ${VIEWPORT_WIDTHS.length * routeTemplates.length} cells) + Geometry Scenarios + ${productCatalog.length} Product Slugs`);

  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  const touchContext = await newAuthedContext(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const touchPage = await touchContext.newPage();
  const errs = { pageErrors: [], consoleErrors: [], failedRequiredRequests: [], allowNetworkFaults: false };
  attachStrictErrorListeners(page, errs);
  attachStrictErrorListeners(touchPage, errs);

  // 5A. Named short-screen, mobile, landscape & tablet layout + collision audit on Home
  for (const vp of GEOMETRY_SCENARIOS) {
    const activePage = vp.touch ? touchPage : page;
    await activePage.setViewportSize({ width: vp.width, height: vp.height });
    await activePage.goto(urlFor('/'), { waitUntil: 'domcontentloaded' });
    await activePage.waitForSelector('.surface h1', { state: 'visible', timeout: 10000 });
    await activePage.waitForTimeout(250);

    const homeGeo = await activePage.evaluate(() => {
      const overlap = (a, b) =>
        Boolean(a && b && a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2);
      const logo = document.querySelector('header a')?.getBoundingClientRect();
      const wa = document.querySelector('aside[aria-label="Contact via WhatsApp"] a')?.getBoundingClientRect();
      const h1El = document.querySelector('.surface h1');
      const h1 = h1El?.getBoundingClientRect();
      const cta = document.querySelector('.surface a[href="/services"]')?.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        innerHeight: window.innerHeight,
        h1Visible: Boolean(h1 && h1.height > 10 && h1.width > 50),
        h1OverlapLogo: overlap(h1, logo),
        ctaOverlapWa: overlap(cta, wa),
        h1OverlapWa: overlap(h1, wa),
        h1ClippedX: h1El ? h1El.scrollWidth > h1El.clientWidth + 2 : false,
        ctaClippedBottom: cta ? cta.bottom > window.innerHeight + 1 : true,
      };
    });

    assert.equal(homeGeo.overflowX, false, `${vp.name} horizontal overflow`);
    assert.equal(homeGeo.h1Visible, true, `${vp.name} H1 must be visibly sized`);
    assert.equal(homeGeo.h1OverlapLogo, false, `${vp.name} H1 overlapped navbar logo`);
    assert.equal(homeGeo.ctaOverlapWa, false, `${vp.name} CTA collided with fixed WhatsApp badge`);
    assert.equal(homeGeo.h1OverlapWa, false, `${vp.name} H1 collided with fixed WhatsApp badge`);
    assert.equal(homeGeo.h1ClippedX, false, `${vp.name} H1 text clipped horizontally`);
    assert.equal(homeGeo.ctaClippedBottom, false, `${vp.name} Hero CTA clipped below fold`);

    // Check ProcessTheatre sticky geometry, left-column copy, horizontal fit & controls
    await activePage.evaluate(() => window.scrollBy(0, 60));
    await activePage.waitForSelector('#process-theatre', { state: 'attached', timeout: 6000 });
    await activePage.evaluate(() => {
      const el = document.getElementById('process-theatre');
      if (el) {
        const docTop = el.getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, Math.round(docTop));
      }
    });
    await activePage.waitForTimeout(250);
    const ptGeo = await activePage.evaluate(() => {
      const overlap = (a, b) =>
        Boolean(a && b && a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2);
      const ptOuter = document.getElementById('process-theatre');
      const pt = document.querySelector('#process-theatre > div');
      const ptRect = pt?.getBoundingClientRect();
      const img = pt?.querySelector('img')?.getBoundingClientRect();
      const menuBtn = document.querySelector('header button[aria-label="Toggle Navigation Menu"]')?.getBoundingClientRect();
      const textEls = [...(pt?.querySelectorAll('h2, h3, p') || [])].filter((el) => el.getBoundingClientRect().height > 0);
      const visibleBtnMeta = [...(pt?.querySelectorAll('button') || [])]
        .map((b) => {
          const r = b.getBoundingClientRect();
          const pRect = b.parentElement?.getBoundingClientRect();
          const pOverflow = b.parentElement ? getComputedStyle(b.parentElement).overflowX : '';
          return {
            r,
            pRect,
            isActive: b.getAttribute('aria-current') === 'step',
            inHorizScroller: pOverflow === 'auto' || pOverflow === 'scroll',
          };
        })
        .filter((x) => x.r.width > 0 && x.r.height > 0);
      const visibleBtns = visibleBtnMeta.map((x) => x.r);
      return {
        ptStickyTop: ptRect ? Math.round(ptRect.top) : -999,
        ptStickyBottom: ptRect ? Math.round(ptRect.bottom) : 0,
        ptOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1 || (ptOuter ? ptOuter.scrollWidth > ptOuter.clientWidth + 1 : false),
        textClippedOrOverlapped: textEls.some((el) => {
          const r = el.getBoundingClientRect();
          const menuVisible = menuBtn && menuBtn.width > 0 && menuBtn.height > 0;
          return r.right > window.innerWidth + 1 || r.left < -1 || (menuVisible && overlap(r, menuBtn));
        }),
        btnsOutOfBounds: visibleBtnMeta.some(({ r, pRect, isActive, inHorizScroller }) => {
          if (r.bottom > window.innerHeight + 2 || r.top < -2) return true;
          if (!inHorizScroller || isActive) {
            return r.right > window.innerWidth + 1 || r.left < -1;
          }
          return Boolean(pRect && (pRect.right > window.innerWidth + 1 || pRect.left < -1));
        }),
        imgBottom: img ? Math.round(img.bottom) : 0,
        imgClipped: Boolean(ptRect && img && img.bottom > ptRect.bottom + 4),
        undersizedBtns: visibleBtns.filter((r) => r.height < 44 || r.width < 44).length,
      };
    });
    assert.ok(Math.abs(ptGeo.ptStickyTop) <= 4, `${vp.name} ProcessTheatre must stick at top=0 (got top=${ptGeo.ptStickyTop})`);
    assert.equal(ptGeo.ptOverflowX, false, `${vp.name} ProcessTheatre horizontal overflow`);
    assert.equal(ptGeo.textClippedOrOverlapped, false, `${vp.name} ProcessTheatre left/text copy clipped or overlapped header menu button`);
    assert.equal(ptGeo.btnsOutOfBounds, false, `${vp.name} ProcessTheatre step buttons clipped out of viewport bounds`);
    assert.equal(ptGeo.imgClipped, false, `${vp.name} ProcessTheatre image clipped (${ptGeo.imgBottom} > ${ptGeo.ptStickyBottom})`);
    assert.equal(ptGeo.undersizedBtns, 0, `${vp.name} ProcessTheatre had <44px interactive targets`);
  }
  await touchContext.close();

  async function runWithRemoteTransientRetry(routeErrStore, fn) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const prevConsole = routeErrStore.consoleErrors.length;
      const prevReq = routeErrStore.failedRequiredRequests.length;
      try {
        await fn();
      } catch (err) {
        if (
          !IS_REMOTE_VERCEL_PREVIEW ||
          attempt === 2 ||
          !/ERR_CONNECTION_RESET|NS_ERROR_ABORT|NS_ERROR_NET_RESET|ECONNRESET|Timeout\s+\d+ms\s+exceeded/i.test(String(err))
        ) {
          throw err;
        }
        routeErrStore.consoleErrors.length = prevConsole;
        routeErrStore.failedRequiredRequests.length = prevReq;
        await page.waitForTimeout(350);
        continue;
      }
      const addedConsole = routeErrStore.consoleErrors.slice(prevConsole);
      const addedReq = routeErrStore.failedRequiredRequests.slice(prevReq);
      const onlyTransientReset =
        (addedConsole.length > 0 || addedReq.length > 0) &&
        addedConsole.every((m) => m.includes('net::ERR_CONNECTION_RESET')) &&
        addedReq.every((m) => m.includes('net::ERR_CONNECTION_RESET'));
      if (IS_REMOTE_VERCEL_PREVIEW && attempt === 1 && onlyTransientReset) {
        routeErrStore.consoleErrors.length = prevConsole;
        routeErrStore.failedRequiredRequests.length = prevReq;
        await page.waitForTimeout(400);
        continue;
      }
      break;
    }
  }

  // 5B. Full 20-width x 15-template matrix + strict H1 assertion
  const overflowFailures = [];
  for (const route of routeTemplates) {
    await runWithRemoteTransientRetry(errs, async () => {
      const resp = await page.goto(urlFor(route), { waitUntil: 'domcontentloaded', timeout: 25000 });
      assert.ok(resp && resp.status() < 400, `Route ${route} failed HTTP status ${resp?.status()}`);
      await page.waitForSelector('h1', { state: 'visible', timeout: 10000 });
      const h1Text = await page.evaluate(() => document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || '');
      assert.ok(h1Text.length > 0, `Route ${route} missing visible H1 text`);
      const expectedRe = EXPECTED_ROUTE_HEADINGS[route];
      if (expectedRe) {
        assert.match(h1Text, expectedRe, `Route ${route} H1 "${h1Text}" did not match expected pattern ${expectedRe}`);
      }

      for (const width of VIEWPORT_WIDTHS) {
        const height = width <= 430 ? 844 : width <= 834 ? 1024 : 900;
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(30);
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        if (overflow.scrollWidth > overflow.innerWidth + 1) {
          overflowFailures.push(`${route} @ ${width}px: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`);
        }
      }
    });
  }
  assert.equal(overflowFailures.length, 0, `Horizontal overflow found:\n${overflowFailures.join('\n')}`);

  // 5C. All 63 Product Detail Slugs strictly checked (exact seoH1/name + SKU + non-404 + zero overflow)
  await page.setViewportSize({ width: 390, height: 844 });
  const badProducts = [];
  for (const item of productCatalog) {
    await runWithRemoteTransientRetry(errs, async () => {
      const resp = await page.goto(urlFor(item.route), { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForSelector('h1', { state: 'visible', timeout: 10000 });
      const check = await page.evaluate(() => ({
        h1: document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        bodyText: document.body.innerText || '',
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      }));
      const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const matchesH1 = norm(check.h1) === norm(item.expectedH1);
      const matchesSku = !item.sku || check.bodyText.toLowerCase().includes(item.sku.toLowerCase());
      if (!resp || resp.status() >= 400 || !check.h1 || !matchesH1 || !matchesSku || check.overflow) {
        badProducts.push({
          route: item.route,
          expectedH1: item.expectedH1,
          sku: item.sku,
          h1: check.h1,
          matchesSku,
          overflow: check.overflow,
        });
      }
    });
  }
  assert.equal(badProducts.length, 0, `Failed product routes: ${JSON.stringify(badProducts)}`);

  assert.equal(errs.pageErrors.length, 0, `Route matrix pageErrors (pre-404): ${errs.pageErrors.join('; ')}`);
  assert.equal(errs.consoleErrors.length, 0, `Route matrix consoleErrors (pre-404): ${errs.consoleErrors.join('; ')}`);
  assert.equal(errs.failedRequiredRequests.length, 0, `Route matrix failed requests (pre-404): ${errs.failedRequiredRequests.join('; ')}`);

  // 5D. Explicit NotFound route verification (P1-V07 + Phase 3 real HTTP 404)
  const resp404 = await page.goto(urlFor('/definitely-not-a-valid-route-404-check'), { waitUntil: 'domcontentloaded' });
  assert.equal(resp404?.status(), 404, `Expected real HTTP 404 for unknown route, got ${resp404?.status()}`);
  await page.waitForSelector('h1', { state: 'visible', timeout: 10000 });
  const notFoundCheck = await page.evaluate(() => ({
    h1: document.querySelector('h1')?.textContent?.trim() || '',
    h2: document.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    robots: document.querySelector('meta[name="robots"]')?.getAttribute('content') || '',
  }));
  assert.equal(notFoundCheck.h1, '404', `NotFound H1 must be "404" (got "${notFoundCheck.h1}")`);
  assert.match(notFoundCheck.h2, /this road doesn't exist/i);
  assert.equal(notFoundCheck.robots, 'noindex, follow');

  const unexpected404Console = errs.consoleErrors.filter(
    (msg) => !(msg.includes('/definitely-not-a-valid-route-404-check') && /status of 404/i.test(msg))
  );
  const unexpected404Reqs = errs.failedRequiredRequests.filter(
    (msg) => !/^404 .*\/definitely-not-a-valid-route-404-check/.test(msg)
  );
  assert.equal(errs.pageErrors.length, 0, `Route matrix pageErrors: ${errs.pageErrors.join('; ')}`);
  assert.equal(unexpected404Console.length, 0, `Route matrix consoleErrors: ${unexpected404Console.join('; ')}`);
  assert.equal(unexpected404Reqs.length, 0, `Route matrix failed requests: ${unexpected404Reqs.join('; ')}`);
  await context.close();
}

async function runCrossBrowserSmoke(browserType, name) {
  console.log(`[E2E] Cross-Browser Smoke: ${name}`);
  const browser = await browserType.launch({ headless: true });
  try {
    const context = await newAuthedContext(browser, { viewport: { width: 1280, height: 800 } });
    for (const route of ['/', '/services', '/products', '/gallery', '/contact']) {
      const errs = { pageErrors: [], consoleErrors: [], failedRequiredRequests: [], allowNetworkFaults: false };
      const page = await context.newPage();
      attachStrictErrorListeners(page, errs);
      const targetUrl = urlFor(route);
      let resp;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          resp = await page.goto(targetUrl, {
            waitUntil: route === '/' ? 'load' : 'domcontentloaded',
            timeout: IS_REMOTE_TARGET ? 40000 : 25000,
          });
          break;
        } catch (err) {
          if (attempt === 2 || !/NS_ERROR_ABORT|NS_ERROR_NET_RESET|ECONNRESET/i.test(String(err))) {
            throw err;
          }
          await page.waitForTimeout(250);
        }
      }
      assert.ok(resp && resp.status() < 400, `${name} ${route} status ${resp?.status()}`);
      await page.waitForSelector('h1', { state: 'visible', timeout: IS_REMOTE_TARGET ? 30000 : 15000 });
      await page.evaluate(() => Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 3000))])).catch(() => {});
      await page
        .evaluate(() =>
          Promise.all(
            [...document.images]
              .filter((img) => img.loading !== 'lazy' || img.getBoundingClientRect().top < window.innerHeight * 1.5)
              .map((img) =>
                img.complete
                  ? Promise.resolve()
                  : new Promise((res) => {
                      img.addEventListener('load', res, { once: true });
                      img.addEventListener('error', res, { once: true });
                      setTimeout(res, 6000);
                    })
              )
          )
        )
        .catch(() => {});
      if (route === '/') {
        await page.locator('.surface-car img').evaluate(img => img.decode());
      }
      // Assert network/console/page errors BEFORE DOM image decode inspection so HTTP/socket errors surface directly
      assert.equal(errs.pageErrors.length, 0, `${name} pageErrors: ${errs.pageErrors.join('; ')}`);
      assert.equal(errs.consoleErrors.length, 0, `${name} consoleErrors: ${errs.consoleErrors.join('; ')}`);
      assert.equal(errs.failedRequiredRequests.length, 0, `${name} failedRequests: ${errs.failedRequiredRequests.join('; ')}`);
      const brokenImgs = await page.evaluate(() =>
        [...document.images]
          .filter((img) => {
            const r = img.getBoundingClientRect();
            const isNearViewport = r.width > 0 && r.height > 0 && r.top < window.innerHeight * 1.5 && r.bottom > -200;
            return (img.loading !== 'lazy' || isNearViewport) && img.complete && img.naturalWidth === 0;
          })
          .map((img) => img.src)
      );
      assert.equal(brokenImgs.length, 0, `${name} ${route} broken images: ${brokenImgs.join(', ')}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(overflow, false, `${name} overflow on ${route}`);
      await page.close();
    }

    // Gallery lightbox Escape check on dedicated tab
    const galleryErrs = { pageErrors: [], consoleErrors: [], failedRequiredRequests: [], allowNetworkFaults: false };
    const galleryPage = await context.newPage();
    attachStrictErrorListeners(galleryPage, galleryErrs);
    await galleryPage.goto(urlFor('/gallery'), { waitUntil: 'domcontentloaded' });
    await galleryPage.waitForSelector('button:has(img)', { state: 'visible', timeout: 10000 });
    await galleryPage.locator('button:has(img)').first().click();
    await galleryPage.waitForSelector('[aria-label="Image viewer"]', { state: 'visible', timeout: 5000 });
    await galleryPage.keyboard.press('Escape');
    await galleryPage.waitForFunction(() => !document.body.classList.contains('lightbox-open'), undefined, { timeout: 5000 });

    assert.equal(galleryErrs.pageErrors.length, 0, `${name} pageErrors: ${galleryErrs.pageErrors.join('; ')}`);
    assert.equal(galleryErrs.consoleErrors.length, 0, `${name} consoleErrors: ${galleryErrs.consoleErrors.join('; ')}`);
    assert.equal(galleryErrs.failedRequiredRequests.length, 0, `${name} failedRequests: ${galleryErrs.failedRequiredRequests.join('; ')}`);
    await galleryPage.close();
    await context.close();
  } finally {
    await browser.close();
  }
}

async function main() {
  const startMs = Date.now();
  console.log(`[E2E] Running hardened Phase 1 verification against ${TARGET_ORIGIN}`);
  const chromiumBrowser = await chromium.launch({ headless: true });
  try {
    await runDesktopHeroCarouselAndExitRaceSuite(chromiumBrowser);
    await runMobileTouchDialogFocusAndOrientationSuite(chromiumBrowser);
    await runDynamicReducedMotionSuite(chromiumBrowser);
    await runResponsiveMatrixGeometryAndAllRoutes(chromiumBrowser);
  } finally {
    await chromiumBrowser.close();
  }

  await runCrossBrowserSmoke(firefox, 'Firefox');
  await runCrossBrowserSmoke(webkit, 'WebKit');

  const durationSec = Number(((Date.now() - startMs) / 1000).toFixed(1));
  if (REPORT_OUT) {
    const outAbs = path.resolve(process.cwd(), REPORT_OUT);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(
      outAbs,
      redactSecrets(
        `${JSON.stringify(
          {
            targetOrigin: TARGET_ORIGIN,
            passed: true,
            durationSec,
            viewportWidthsChecked: VIEWPORT_WIDTHS,
            geometryScenariosChecked: GEOMETRY_SCENARIOS.map((g) => g.name),
            routeTemplateCount: extractAppRouteTemplates().length,
            productRoutesChecked: extractProductCatalogMeta().length,
            browsersChecked: ['chromium', 'firefox', 'webkit'],
            capturedAt: new Date().toISOString(),
          },
          null,
          2
        )}\n`,
        getEnvPreviewSecrets()
      ),
      'utf8'
    );
  }
  console.log(`[E2E] ALL PHASE 1 E2E SUITES PASSED in ${durationSec}s`);
}

main().catch((err) => {
  console.error('[E2E FAILED]', redactSecrets(err?.stack || err, getEnvPreviewSecrets()));
  process.exit(1);
});
