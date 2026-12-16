import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    const candidate = process.env.PLAYWRIGHT_MODULE_PATH
      ? [process.env.PLAYWRIGHT_MODULE_PATH]
      : [];
    if (process.env.APPDATA) {
      candidate.push(path.join(process.env.APPDATA, 'npm', 'node_modules', 'playwright'));
    }
    try {
      const globalRoot = execFileSync(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['root', '-g'],
        { encoding: 'utf8', shell: process.platform === 'win32' }
      ).trim();
      if (globalRoot) candidate.push(path.join(globalRoot, 'playwright'));
    } catch {
      // Ignore npm lookup errors
    }
    for (const p of candidate) {
      if (fs.existsSync(p)) return require(p);
    }
    throw new Error(
      'Unable to locate playwright module. Install playwright or set PLAYWRIGHT_MODULE_PATH.'
    );
  }
}

const { chromium, firefox, webkit } = loadPlaywright();

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const BYPASS_TOKEN = process.env.VERCEL_BYPASS_TOKEN || '';
const VIEWPORT_WIDTHS = [
  320, 360, 375, 390, 412, 430, 640, 768,
  834, 1024, 1280, 1366, 1440, 1536, 1920, 2560,
];

function extractProductRoutes() {
  const prodSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/data/products.ts'), 'utf8');
  return [...prodSrc.matchAll(/"detailRoute":\s*"([^"]+)"/g)].map((m) => m[1]);
}

function extractAppRouteTemplates() {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const rawPaths = [...appSrc.matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
  const sampleSlug = extractProductRoutes()[0] || '/products/3m-perfect-it-ex-ac-rubbing-compound';
  const routes = [];
  for (const p of rawPaths) {
    if (p === '*') continue;
    if (p === '/') routes.push('/');
    else if (p === 'products/:slug') routes.push(sampleSlug);
    else routes.push(p.startsWith('/') ? p : `/${p}`);
  }
  return [...new Set(routes)];
}

function urlFor(routePath, debug = false) {
  const sep = routePath.includes('?') ? '&' : '?';
  return debug ? `${BASE_URL}${routePath}${sep}heroDebug=1` : `${BASE_URL}${routePath}`;
}

function contextOptions(extra = {}) {
  const headers = BYPASS_TOKEN
    ? { 'x-vercel-protection-bypass': BYPASS_TOKEN, 'x-vercel-set-bypass-cookie': 'true' }
    : {};
  return {
    ...extra,
    extraHTTPHeaders: { ...headers, ...(extra.extraHTTPHeaders || {}) },
  };
}

async function waitForTelemetry(page) {
  await page.waitForFunction(() => typeof window.__TMR_HERO_TELEMETRY__ === 'function', { timeout: 15000 });
  return page.evaluate(() => window.__TMR_HERO_TELEMETRY__());
}

async function waitForHeroSettled(page, timeoutMs = 4500) {
  const start = Date.now();
  let lastY = null;
  let stableCount = 0;
  while (Date.now() - start < timeoutMs) {
    const t = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    if (t) {
      stableCount = lastY === t.scrollY ? stableCount + 1 : 0;
      lastY = t.scrollY;
      if (stableCount >= 2 && t.displayedFrame === t.targetFrame && t.inFlightRequestCount === 0) {
        return t;
      }
    }
    await page.waitForTimeout(80);
  }
  return page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
}

async function runDesktopHeroAndInteractionSuite(browser) {
  console.log('[E2E] 1. Desktop Hero, Carousel, Video Gating & Mid-Request Navigation');
  const context = await browser.newContext(
    contextOptions({ viewport: { width: 1440, height: 900 } })
  );
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto(urlFor('/', true), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('section canvas', { timeout: 15000 });
  await waitForTelemetry(page);
  await page.waitForTimeout(900);

  const initialDebug = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
  assert.ok(initialDebug, 'Hero debug telemetry should mount on ?heroDebug=1');
  assert.ok(
    initialDebug.displayedFrame >= 0 || initialDebug.atlasLoaded,
    `Expected initial frame or atlas to be ready, got ${JSON.stringify(initialDebug)}`
  );

  // Slow scroll -> Fast scroll -> Reverse -> Stop/Settle -> PageDown
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 260);
    await page.waitForTimeout(90);
  }
  const slowTarget = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.()?.targetFrame ?? -1);
  assert.ok(slowTarget > 0, `Slow downward wheel must advance targetFrame (got ${slowTarget})`);

  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 520);
    await page.waitForTimeout(45);
  }
  const fastTarget = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.()?.targetFrame ?? -1);
  assert.ok(fastTarget > slowTarget, `Fast wheel must advance further (${fastTarget} > ${slowTarget})`);

  for (let i = 0; i < 5; i++) {
    await page.mouse.wheel(0, -380);
    await page.waitForTimeout(55);
  }
  const revTarget = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.()?.targetFrame ?? -1);
  assert.ok(revTarget < fastTarget, `Reverse wheel must decrease targetFrame (${revTarget} < ${fastTarget})`);

  const settledState = await waitForHeroSettled(page);
  assert.ok(settledState, 'Telemetry must remain available after settle');
  assert.equal(
    settledState.displayedFrame,
    settledState.targetFrame,
    `Canvas must converge to exact target frame on settle (${settledState.displayedFrame} === ${settledState.targetFrame})`
  );

  await page.keyboard.press('PageDown');
  await page.waitForTimeout(550);
  const afterPageDown = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.()?.targetFrame ?? -1);
  assert.ok(
    afterPageDown > settledState.targetFrame,
    `PageDown must never be blocked (${afterPageDown} > ${settledState.targetFrame})`
  );

  // Verify SKIP INTRO link scrolls cleanly past hero without hidden trap
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  const skipIntro = page.locator('section:has(canvas) a[href="#manifesto"]');
  assert.equal(await skipIntro.count(), 1, 'Expected visible SKIP INTRO anchor link');
  await skipIntro.click();
  await page.waitForTimeout(750);
  const skipMetrics = await page.evaluate(() => ({
    y: window.scrollY,
    manifestoTop: document.getElementById('manifesto')?.getBoundingClientRect().top ?? 9999,
  }));
  assert.ok(skipMetrics.y > 1000, `SKIP INTRO must scroll down to manifesto (scrollY=${skipMetrics.y})`);

  // Verify inactive hero overlay panels use inert + aria-hidden
  const inertStats = await page.evaluate(() => {
    const hero = document.querySelector('section:has(canvas)');
    const panels = hero
      ? [...hero.querySelectorAll('div[aria-hidden]')].filter((d) => d.querySelector('h1, h2'))
      : [];
    return panels.map((el) => ({
      ariaHidden: el.getAttribute('aria-hidden'),
      inert: el.hasAttribute('inert') || Boolean(el.inert),
    }));
  });
  assert.ok(inertStats.length >= 4, `Expected hero state panels, found ${inertStats.length}`);
  const inactiveCount = inertStats.filter((p) => p.ariaHidden === 'true' && p.inert).length;
  assert.ok(inactiveCount >= inertStats.length - 1, 'Inactive hero panels must be inert + aria-hidden');

  // Offscreen <video> gating check on HomePage: videos far outside pre-roll margin (+-350px) must stay paused
  const videoCheck = await page.evaluate(() => {
    const videos = [...document.querySelectorAll('video')];
    return videos.map((v) => {
      const rect = v.getBoundingClientRect();
      const nearOrInView = rect.bottom > -350 && rect.top < window.innerHeight + 350;
      return { nearOrInView, paused: v.paused };
    });
  });
  for (const v of videoCheck) {
    if (!v.nearOrInView) {
      assert.equal(v.paused, true, 'Offscreen <video> elements outside pre-roll margin must stay paused');
    }
  }
  await page.evaluate(() => document.getElementById('final-cta')?.scrollIntoView());
  await page.waitForTimeout(700);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  const ctaPausedAfterLeave = await page.evaluate(() => {
    const v = document.getElementById('final-cta')?.querySelector('video');
    return v ? v.paused : null;
  });
  assert.equal(ctaPausedAfterLeave, true, 'FinalCtaSection video must pause again when scrolling away');

  // Mid-request navigation stress: return to hero, trigger fast scroll fetches, immediately navigate away & back
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.mouse.wheel(0, 1200);
  await page.locator('header a[href="/services"]').first().click();
  await page.waitForTimeout(600);
  assert.ok(page.url().includes('/services'), 'Navigation away mid-hero fetch must succeed cleanly');
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);

  // ProductHeroCarousel accessibility & keyboard navigation on /products
  await page.goto(urlFor('/products'), { waitUntil: 'domcontentloaded' });
  const carousel = page.locator('[aria-roledescription="carousel"]').first();
  await carousel.waitFor({ state: 'visible', timeout: 15000 });
  await carousel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);
  const carouselCheck = await page.evaluate(() => {
    const root = document.querySelector('[aria-roledescription="carousel"]');
    const nonButtonClickable = root
      ? [...root.querySelectorAll('[role="button"]')].filter((el) => el.tagName !== 'BUTTON').length
      : -1;
    const semanticButtons = root ? root.querySelectorAll('button').length : 0;
    return { nonButtonClickable, semanticButtons };
  });
  assert.equal(carouselCheck.nonButtonClickable, 0, 'Carousel must use semantic <button> instead of div[role=button]');
  assert.ok(carouselCheck.semanticButtons >= 5, `Carousel should expose semantic card & nav buttons (got ${carouselCheck.semanticButtons})`);

  const nextSlideBtn = page.locator('[aria-label="Next featured product"]').first();
  if (await nextSlideBtn.isVisible()) {
    const box = await nextSlideBtn.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `Next button touch target >=44px (${JSON.stringify(box)})`);
    await nextSlideBtn.click();
    await page.waitForTimeout(250);
  }
  await carousel.focus().catch(() => {});
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  assert.equal(pageErrors.length, 0, `Unexpected pageErrors: ${pageErrors.join('; ')}`);
  assert.equal(consoleErrors.length, 0, `Unexpected desktop console errors: ${consoleErrors.join('; ')}`);

  await context.close();
}

async function runMobileHeroAndDialogSuite(browser) {
  console.log('[E2E] 2. Mobile 390x844 Hero Framing & <dialog> Resize/Escape Suite');
  const context = await browser.newContext(
    contextOptions({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
  );
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto(urlFor('/', true), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('section canvas', { timeout: 15000 });
  await waitForTelemetry(page);
  await page.waitForTimeout(1000);

  const mobileHero = await page.evaluate(() => {
    const hero = document.querySelector('section:has(canvas)');
    const whatsapp = document.querySelector('a[aria-label*="WhatsApp"]');
    const panels = hero
      ? [...hero.querySelectorAll('div[aria-hidden]')].filter((d) => d.querySelector('h1, h2'))
      : [];
    return {
      heroHeight: hero?.getBoundingClientRect().height ?? 0,
      debug: window.__TMR_HERO_TELEMETRY__?.() ?? null,
      whatsappRect: whatsapp?.getBoundingClientRect() ?? null,
      statePanelRect: panels[0]?.getBoundingClientRect() ?? null,
    };
  });
  assert.ok(mobileHero.debug, 'Mobile hero telemetry should be present');
  assert.equal(mobileHero.debug.usingMobileFrames, true, 'Mobile viewport should select mobile hero sequence profile');
  assert.ok(mobileHero.heroHeight <= 4200, `Compact mobile hero height expected <= 4200px (got ${mobileHero.heroHeight})`);

  if (mobileHero.whatsappRect && mobileHero.statePanelRect) {
    assert.ok(
      mobileHero.statePanelRect.right <= mobileHero.whatsappRect.left + 8 ||
        mobileHero.statePanelRect.bottom <= mobileHero.whatsappRect.top + 8,
      'Mobile hero copy should clear FloatingWhatsApp badge'
    );
  }

  // Scroll forward & backward via window scroll steps and verify frame progression + convergence
  for (const y of [450, 950, 1450, 1950, 900]) {
    await page.evaluate((pos) => window.scrollTo(0, pos), y);
    await page.waitForTimeout(260);
  }
  const mobileAfterScroll = await waitForHeroSettled(page);
  assert.ok(mobileAfterScroll.displayedFrame >= 0, 'Mobile canvas must render a valid frame');
  assert.equal(mobileAfterScroll.displayedFrame, mobileAfterScroll.targetFrame, 'Mobile hero must settle accurately');

  // Mobile Menu <dialog>: Open -> Escape -> Focus Restoration
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  const menuBtn = page.locator('button[aria-label="Toggle Navigation Menu"]').first();
  await menuBtn.click();
  await page.waitForTimeout(250);
  const dialogOpen = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.tmr-mobile-drawer');
    const bg = dlg ? getComputedStyle(dlg).backgroundColor : '';
    return {
      exists: Boolean(dlg),
      open: Boolean(dlg && dlg.open),
      activeTag: document.activeElement?.tagName,
      bg,
    };
  });
  assert.equal(dialogOpen.exists && dialogOpen.open, true, 'Mobile menu must open native top-layer <dialog>');
  assert.ok(
    dialogOpen.bg.startsWith('rgba(5, 5, 5') || dialogOpen.bg === 'rgb(5, 5, 5)',
    `Mobile drawer dialog must render dark studio background instead of UA white (got ${dialogOpen.bg})`
  );

  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const afterEscape = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.tmr-mobile-drawer');
    return {
      open: Boolean(dlg && dlg.open),
      bodyOverflow: getComputedStyle(document.body).overflow,
    };
  });
  assert.equal(afterEscape.open, false, 'Escape must close mobile drawer <dialog>');
  assert.notEqual(afterEscape.bodyOverflow, 'hidden', 'Body overflow must not lock on Escape');

  // Open mobile drawer at 390x844, then resize to 1280x800 desktop -> drawer must close & page remain scrollable!
  await menuBtn.click();
  await page.waitForTimeout(200);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(350);
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(250);
  const afterResize = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.tmr-mobile-drawer');
    return {
      open: Boolean(dlg && dlg.open),
      bodyOverflow: getComputedStyle(document.body).overflow,
      scrollY: window.scrollY,
    };
  });
  assert.equal(afterResize.open, false, 'Resizing >=1024px must auto-close mobile drawer');
  assert.notEqual(afterResize.bodyOverflow, 'hidden', 'Body must not stay scroll-locked after desktop resize');
  assert.ok(afterResize.scrollY > 200, `Page must remain scrollable after drawer resize (scrollY=${afterResize.scrollY})`);

  assert.equal(pageErrors.length, 0, `Mobile pageErrors: ${pageErrors.join('; ')}`);
  assert.equal(consoleErrors.length, 0, `Mobile consoleErrors: ${consoleErrors.join('; ')}`);
  await context.close();
}

async function runReducedMotionSuite(browser) {
  console.log('[E2E] 3. Reduced Motion Accessibility Suite');
  const context = await browser.newContext(
    contextOptions({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    })
  );
  const page = await context.newPage();
  const frameRequests = [];
  page.on('request', (req) => {
    if (req.url().includes('/hero-sequence/frame-0') && !req.url().includes('frame-0001.webp')) {
      frameRequests.push(req.url());
    }
    if (req.url().includes('/hero-sequence-mobile/frame-0') && !req.url().includes('frame-0001.webp')) {
      frameRequests.push(req.url());
    }
  });

  await page.goto(urlFor('/', true), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);

  const reducedState = await page.evaluate(() => {
    const hero = document.querySelector('section:has(canvas)');
    const pausedVideos = [...document.querySelectorAll('video')].every((v) => v.paused);
    const ptSteps = document.querySelectorAll('#process-theatre button[aria-current="step"]').length;
    return {
      heroHeight: hero?.getBoundingClientRect().height ?? 0,
      pausedVideos,
      ptSteps,
    };
  });
  assert.ok(reducedState.heroHeight <= 1100, `Reduced motion hero must stay compact (~100svh), got ${reducedState.heroHeight}`);
  assert.equal(reducedState.pausedVideos, true, 'All background videos must stay paused under prefers-reduced-motion');
  assert.equal(frameRequests.length, 0, `Reduced motion must not burst-fetch subsequent sequence frames (got ${frameRequests.length})`);
  assert.ok(reducedState.ptSteps >= 1, 'ProcessTheatre must expose active interactive stage in reduced motion');
  await context.close();
}

async function runResponsiveMatrixAndAllRoutes(browser) {
  const routeTemplates = extractAppRouteTemplates();
  const productRoutes = extractProductRoutes();
  console.log(`[E2E] 4. Responsive Matrix (${VIEWPORT_WIDTHS.length} widths x ${routeTemplates.length} templates = ${VIEWPORT_WIDTHS.length * routeTemplates.length} checks)`);

  const context = await browser.newContext(contextOptions({ viewport: { width: 1440, height: 900 } }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror(${page.url()}): ${err}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error(${page.url()}): ${msg.text()}`);
  });

  const overflowFailures = [];
  for (const route of routeTemplates) {
    const resp = await page.goto(urlFor(route), { waitUntil: 'domcontentloaded' });
    assert.ok(resp && resp.status() < 400, `Route ${route} failed HTTP status ${resp?.status()}`);
    await page.waitForSelector('h1', { timeout: 10000 }).catch(() => {});

    for (const width of VIEWPORT_WIDTHS) {
      const height = width <= 430 ? 844 : width <= 834 ? 1024 : 900;
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(35);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      if (overflow.scrollWidth > overflow.innerWidth + 1) {
        overflowFailures.push(`${route} @ ${width}px: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`);
      }
    }
  }
  assert.equal(overflowFailures.length, 0, `Horizontal overflow found:\n${overflowFailures.join('\n')}`);

  console.log(`[E2E] 5. All ${productRoutes.length} Product Detail Slugs (mobile 390x844 + 0 console errors + valid H1)`);
  await page.setViewportSize({ width: 390, height: 844 });
  const badProducts = [];
  for (const pRoute of productRoutes) {
    const resp = await page.goto(urlFor(pRoute), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('h1', { timeout: 10000 }).catch(() => {});
    const check = await page.evaluate(() => {
      const h1 = document.querySelector('h1')?.textContent?.trim() || '';
      const scrollWidth = document.documentElement.scrollWidth;
      const innerWidth = window.innerWidth;
      return { h1, overflow: scrollWidth > innerWidth + 1 };
    });
    if (!resp || resp.status() >= 400 || !check.h1 || /not found/i.test(check.h1) || check.overflow) {
      badProducts.push({ pRoute, status: resp?.status(), ...check });
    }
  }
  assert.equal(badProducts.length, 0, `Failed product routes: ${JSON.stringify(badProducts)}`);

  // NotFound route smoke check
  await page.goto(urlFor('/definitely-not-a-valid-route-404-check'), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(250);
  const notFoundText = await page.evaluate(() => document.body.innerText);
  assert.ok(notFoundText.length > 20, 'Fallback route should render NotFound page cleanly');

  assert.equal(errors.length, 0, `Route/product matrix errors:\n${errors.join('\n')}`);
  await context.close();
}

async function runCrossBrowserSmoke(browserType, name) {
  console.log(`[E2E] Cross-Browser Smoke: ${name}`);
  const browser = await browserType.launch({ headless: true });
  try {
    const context = await browser.newContext(
      contextOptions({ viewport: { width: 1280, height: 800 } })
    );
    const page = await context.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));

    for (const route of ['/', '/services', '/products', '/gallery', '/contact']) {
      const resp = await page.goto(urlFor(route, route === '/'), { waitUntil: 'domcontentloaded' });
      assert.ok(resp && resp.status() < 400, `${name} ${route} status ${resp?.status()}`);
      await page.waitForTimeout(500);
      if (route === '/') {
        await page.evaluate(() => window.scrollTo(0, 1500));
        await page.waitForTimeout(450);
        const heroCanvasCount = await page.locator('main section').first().locator('canvas').count();
        assert.equal(heroCanvasCount, 1, `${name} should mount 1 hero canvas inside hero section`);
        const heroState = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
        assert.ok(heroState && heroState.displayedFrame >= 0, `${name} hero should render valid frame`);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(overflow, false, `${name} overflow on ${route}`);
    }

    // Gallery lightbox Escape smoke
    await page.goto(urlFor('/gallery'), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(450);
    const firstTile = page.locator('button:has(img)').first();
    if (await firstTile.count()) {
      await firstTile.click();
      await page.waitForTimeout(250);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      const locked = await page.evaluate(() => document.body.classList.contains('lightbox-open'));
      assert.equal(locked, false, `${name} Gallery Escape must clear lightbox-open`);
    }

    assert.equal(errs.length, 0, `${name} pageErrors: ${errs.join('; ')}`);
    await context.close();
  } finally {
    await browser.close();
  }
}

async function main() {
  const startMs = Date.now();
  console.log(`[E2E] Running Phase 1 verification against ${BASE_URL}`);
  const chromiumBrowser = await chromium.launch({ headless: true });
  try {
    await runDesktopHeroAndInteractionSuite(chromiumBrowser);
    await runMobileHeroAndDialogSuite(chromiumBrowser);
    await runReducedMotionSuite(chromiumBrowser);
    await runResponsiveMatrixAndAllRoutes(chromiumBrowser);
  } finally {
    await chromiumBrowser.close();
  }

  await runCrossBrowserSmoke(firefox, 'Firefox');
  await runCrossBrowserSmoke(webkit, 'WebKit');
  console.log(`[E2E] ALL PHASE 1 E2E SUITES PASSED in ${((Date.now() - startMs) / 1000).toFixed(1)}s`);
}

main().catch((err) => {
  console.error('[E2E FAILED]', err);
  process.exit(1);
});
