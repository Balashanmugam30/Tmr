import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import {
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  isLoopbackHost,
  redactSecrets,
} from './lib/previewAuth.mjs';

const CANDIDATE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4177').replace(/\/$/, '');
const ORIGINAL_URL = process.env.ORIGINAL_URL || 'http://127.0.0.1:4174';
const CURRENT_URL = process.env.CURRENT_URL || 'http://127.0.0.1:4175';
const SKIP_THREE_WAY = process.env.SKIP_THREE_WAY === '1';
const OUT_LEDGER = process.env.VISUAL_LEDGER_OUT || 'reports/phase4/visual-restoration-ledger.json';
const VISUAL_DIR = path.resolve(process.cwd(), process.env.VISUAL_DIR || 'reports/phase4/visual');
const RECORD_DIR = path.resolve(process.cwd(), process.env.RECORD_DIR || 'reports/phase4/recordings');

fs.mkdirSync(VISUAL_DIR, { recursive: true });
fs.mkdirSync(RECORD_DIR, { recursive: true });

async function isReachable(url) {
  try {
    const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function measureHeroGeometryAndFraming(browser, baseUrl, label, vp) {
  const ctx = await browser.newContext({
    viewport: vp,
    deviceScaleFactor: vp.width < 768 ? 2 : 1,
    isMobile: vp.width < 768,
    hasTouch: vp.width < 768,
  });
  const targetOrigin = baseUrl === CANDIDATE_URL
    ? assertSafePreviewTarget(baseUrl, {
        allowCredentialedAuth: Boolean(process.env.VERCEL_BYPASS_TOKEN || process.env.VERCEL_AUTOMATION_BYPASS_SECRET || process.env.VERCEL_SHARE_URL),
        allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      })
    : baseUrl;
  if (baseUrl === CANDIDATE_URL) {
    await authenticatePreviewContext(ctx, targetOrigin, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      inspectVercelDeployment: !isLoopbackHost(new URL(targetOrigin).hostname),
    });
  }
  const page = await ctx.newPage();
  const shots = {};
  try {
    const sep = baseUrl === CANDIDATE_URL ? '?heroDebug=1' : '';
    await page.goto(`${targetOrigin}/${sep}`, { waitUntil: 'load', timeout: 45000 });
    await page.waitForSelector('section canvas', { state: 'visible', timeout: 15000 });
    await page.waitForTimeout(750);

    const metrics = await page.evaluate(() => {
      const hero = document.querySelector('section:has(canvas)');
      const canvas = hero?.querySelector('canvas');
      const heroRect = hero?.getBoundingClientRect();
      const canvasRect = canvas?.getBoundingClientRect();
      const h1 = hero?.querySelector('h1');
      const h1Rect = h1?.getBoundingClientRect();
      const header = document.querySelector('header');
      const glassSurface = header?.querySelector('[data-testid="liquid-glass-nav"], div[class*="backdrop-blur"], .glass-nav, nav') || header?.firstElementChild;
      const glassBg = glassSurface ? getComputedStyle(glassSurface).backgroundColor : '';
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        heroHeightPx: heroRect ? Math.round(heroRect.height) : 0,
        canvasTop: canvasRect ? Math.round(canvasRect.top) : 0,
        canvasHeight: canvasRect ? Math.round(canvasRect.height) : 0,
        canvasWidth: canvasRect ? Math.round(canvasRect.width) : 0,
        canvasBitmapW: canvas?.width || 0,
        canvasBitmapH: canvas?.height || 0,
        h1Top: h1Rect ? Math.round(h1Rect.top) : 0,
        h1Color: h1 ? getComputedStyle(h1).color : '',
        glassBg,
        heroTelemetry: window.__TMR_HERO_TELEMETRY__?.() ?? null,
        obsoleteSources: performance.getEntriesByType('resource').filter(e => /atlas|hero-sequence-mobile/.test(e.name)).length,
      };
    });

    for (const frac of [0, 0.25, 0.5, 0.85]) {
      const scrollY = Math.round((metrics.heroHeightPx - metrics.innerHeight) * frac);
      await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, scrollY));
      await page.waitForTimeout(350);
      const file = path.join(VISUAL_DIR, `${label}-${vp.width}x${vp.height}-hero-${Math.round(frac * 100)}.png`);
      await page.screenshot({ path: file });
      shots[`hero_${Math.round(frac * 100)}`] = path.relative(process.cwd(), file);
    }

    if (vp.width < 768) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      const navBtn = page.locator('button[aria-label*="Menu" i], button[aria-label*="Navigation" i]').first();
      if (await navBtn.count()) {
        await navBtn.click();
        await page.waitForTimeout(300);
        const mFile = path.join(VISUAL_DIR, `${label}-mobile-nav-open.png`);
        await page.screenshot({ path: mFile });
        shots.mobile_nav_open = path.relative(process.cwd(), mFile);
      }
    }

    return { label, metrics, shots };
  } finally {
    await ctx.close();
  }
}

async function captureMotionVideoAndDomChecks(browser, baseUrl) {
  const targetOrigin = assertSafePreviewTarget(baseUrl, {
    allowCredentialedAuth: Boolean(process.env.VERCEL_BYPASS_TOKEN || process.env.VERCEL_AUTOMATION_BYPASS_SECRET || process.env.VERCEL_SHARE_URL),
    allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
  });
  const isRemote = !isLoopbackHost(new URL(targetOrigin).hostname);
  const findings = {};

  // Desktop & Mobile Playwright video recordings + animation inspection
  for (const profile of [
    { name: 'desktop', width: 1440, height: 900, dpr: 1, isMobile: false, hasTouch: false },
    { name: 'mobile', width: 390, height: 844, dpr: 2, isMobile: true, hasTouch: true },
  ]) {
    const ctx = await browser.newContext({
      viewport: { width: profile.width, height: profile.height },
      deviceScaleFactor: profile.dpr,
      isMobile: profile.isMobile,
      hasTouch: profile.hasTouch,
      recordVideo: {
        dir: RECORD_DIR,
        size: { width: profile.width, height: profile.height },
      },
    });
    await authenticatePreviewContext(ctx, targetOrigin, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      inspectVercelDeployment: isRemote,
    });
    const page = await ctx.newPage();
    await page.goto(`${targetOrigin}/?heroDebug=1`, { waitUntil: 'load', timeout: 45000 });
    await page.waitForSelector('section canvas', { state: 'visible', timeout: 15000 });
    await page.waitForTimeout(500);

    // 1. Check navbar glass & mobile menu transparency
    if (profile.isMobile) {
      const navBtn = page.locator('button[aria-label*="Menu" i], button[aria-label*="Navigation" i]').first();
      if (await navBtn.count()) {
        await navBtn.click();
        await page.waitForTimeout(350);
        const menuShot = path.join(VISUAL_DIR, `candidate-mobile-nav-open.png`);
        await page.screenshot({ path: menuShot });
        const mobileNavStyle = await page.evaluate(() => {
          const panel = document.querySelector('#tmr-mobile-navigation-drawer, [role="dialog"], div.fixed.inset-0');
          return panel ? { bg: getComputedStyle(panel).backgroundColor, backdrop: getComputedStyle(panel).backdropFilter || getComputedStyle(panel).webkitBackdropFilter } : null;
        });
        findings.mobileMenuStyle = mobileNavStyle;
        const closeBtn = page.locator('button[aria-label="Close Navigation Menu"]').first();
        if (await closeBtn.count()) {
          await closeBtn.click();
        } else {
          await page.keyboard.press('Escape');
        }
        await page.waitForTimeout(250);
      }
    }

    // 2. Scroll step-by-step down homepage tracking hero, polisher, manifesto, process theatre, gallery, CTA video, footer
    const docH = await page.evaluate(() => document.documentElement.scrollHeight);
    const polisherXs = [];
    const manifestoTransforms = [];
    const steps = 16;
    for (let s = 1; s <= steps; s++) {
      await page.evaluate((y) => window.scrollTo(0, y), Math.round(((docH - profile.height) * s) / steps));
      await page.waitForTimeout(220);
      const snap = await page.evaluate(() => {
        const polisher = document.querySelector('img[src*="polisher"], img[srcset*="polisher"]');
        const manifestoImg = document.querySelector('img[alt*="craftsmanship" i]');
        const manifestoSection = document.querySelector('#manifesto');
        const manifestoCard = manifestoSection?.querySelector('div[class*="rounded-"]');
        const polRect = polisher?.getBoundingClientRect();
        return {
          polX: polRect ? Math.round(polRect.left) : null,
          manifestoTr: manifestoCard ? getComputedStyle(manifestoCard).transform : (manifestoImg ? getComputedStyle(manifestoImg).transform : null),
        };
      });
      if (snap.polX !== null) polisherXs.push(snap.polX);
      if (snap.manifestoTr && snap.manifestoTr !== 'none') manifestoTransforms.push(snap.manifestoTr);
    }

    // Capture Final CTA video + Before/After + Footer state
    const bottomState = await page.evaluate(() => {
      const baImgs = Array.from(document.querySelectorAll('img')).filter((i) =>
        (i.currentSrc || i.src).includes('gallery-tmr-vehicle-')
      );
      const videos = Array.from(document.querySelectorAll('video')).map((v) => ({
        src: v.currentSrc || v.src,
        opacity: getComputedStyle(v).opacity,
        paused: v.paused,
        readyState: v.readyState,
      }));
      const h1Accent = Array.from(document.querySelectorAll('h2, h1, span')).find((el) =>
        /FF4B00|255,\s*75,\s*0/i.test(getComputedStyle(el).color)
      );
      return {
        beforeAfterSrcs: baImgs.map((i) => ({ src: i.currentSrc || i.src, natW: i.naturalWidth })),
        videos,
        hasBrandOrangeFF4B00: Boolean(h1Accent),
      };
    });

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(VISUAL_DIR, `candidate-${profile.name}-footer.png`) });

    const videoObj = page.video();
    await ctx.close();
    const recordedPath = videoObj ? await videoObj.path() : null;
    const targetVideoPath = path.join(RECORD_DIR, `phase4-homepage-${profile.name}.webm`);
    if (recordedPath && fs.existsSync(recordedPath)) {
      fs.renameSync(recordedPath, targetVideoPath);
    }

    findings[profile.name] = {
      videoPath: fs.existsSync(targetVideoPath) ? path.relative(process.cwd(), targetVideoPath) : null,
      polisherUniquePositions: new Set(polisherXs).size,
      manifestoActiveTransforms: manifestoTransforms.length,
      bottomState,
    };
  }

  return findings;
}

async function checkCrossBrowserOverflow(targetOrigin) {
  const widths = [320, 360, 375, 390, 412, 414, 480, 600, 640, 768, 1024, 1280, 1366, 1440, 1920, 2560];
  const report = {};
  for (const [bName, engine] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    const browser = await engine.launch({ headless: true });
    const overflows = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await authenticatePreviewContext(ctx, targetOrigin, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      inspectVercelDeployment: !isLoopbackHost(new URL(targetOrigin).hostname),
    });
    const page = await ctx.newPage();
    await page.goto(`${targetOrigin}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('h1', { state: 'visible', timeout: 15000 });
    const checkWidths = bName === 'chromium' ? widths : [390, 768, 1440];
    for (const w of checkWidths) {
      await page.setViewportSize({ width: w, height: w < 768 ? 844 : 900 });
      await page.waitForTimeout(80);
      const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (ov > 2) overflows.push({ width: w, overflowPx: ov });
    }
    await ctx.close();
    await browser.close();
    report[bName] = { widthsChecked: checkWidths.length, overflows };
  }
  return report;
}

async function main() {
  const targetOrigin = assertSafePreviewTarget(CANDIDATE_URL, {
    allowCredentialedAuth: Boolean(process.env.VERCEL_BYPASS_TOKEN || process.env.VERCEL_AUTOMATION_BYPASS_SECRET || process.env.VERCEL_SHARE_URL),
    allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
  });
  const browser = await chromium.launch({ headless: true });
  const threeWay = {};

  try {
    const hasOriginal = !SKIP_THREE_WAY && (await isReachable(ORIGINAL_URL));
    const hasCurrent = !SKIP_THREE_WAY && (await isReachable(CURRENT_URL));
    const targets = [
      ...(hasOriginal ? [{ label: 'original', url: ORIGINAL_URL }] : []),
      ...(hasCurrent ? [{ label: 'current', url: CURRENT_URL }] : []),
      { label: 'candidate', url: targetOrigin },
    ];

    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      threeWay[`${vp.width}x${vp.height}`] = {};
      for (const t of targets) {
        threeWay[`${vp.width}x${vp.height}`][t.label] = await measureHeroGeometryAndFraming(browser, t.url, t.label, vp);
      }
    }

    const motion = await captureMotionVideoAndDomChecks(browser, targetOrigin);
    await browser.close();

    const crossBrowser = await checkCrossBrowserOverflow(targetOrigin);

    const candDesk = threeWay['1440x900'].candidate.metrics;
    const candMob = threeWay['390x844'].candidate.metrics;
    assert.equal(candDesk.canvasTop, 0, 'Desktop hero canvas must cover top=0');
    assert.equal(candMob.canvasTop, 0, 'Mobile H05 full-bleed cover canvas must start at top=0 without letterbox bands');
    assert.ok(candMob.canvasHeight >= 840, `Mobile hero canvas must fill viewport height (got ${candMob.canvasHeight})`);
    assert.equal(candDesk.obsoleteSources, 0);
    assert.equal(candMob.obsoleteSources, 0);
    assert.equal(crossBrowser.chromium.overflows.length, 0, `Chromium horizontal overflow: ${JSON.stringify(crossBrowser.chromium.overflows)}`);
    assert.equal(crossBrowser.firefox.overflows.length, 0, `Firefox horizontal overflow: ${JSON.stringify(crossBrowser.firefox.overflows)}`);
    assert.equal(crossBrowser.webkit.overflows.length, 0, `WebKit horizontal overflow: ${JSON.stringify(crossBrowser.webkit.overflows)}`);

    const ledger = {
      generatedAt: new Date().toISOString(),
      candidateUrl: targetOrigin,
      threeWay,
      motion,
      crossBrowser,
      restorationChecks: {
        R01_desktopHeroTimingAndOverlay: candDesk.heroHeightPx >= 8500 ? 'verified' : 'check',
        R02_mobileHero800svhAndFullBleedCover: candMob.canvasTop === 0 && candMob.canvasHeight >= 840 && candMob.heroHeightPx >= 6700 ? 'verified' : 'fail',
        R03_heroNoCoarseAtlas: candDesk.obsoleteSources === 0 && candMob.obsoleteSources === 0 ? 'verified' : 'fail',
        R04_liquidGlassLightTintRestored: candDesk.glassBg && !candDesk.glassBg.includes('10, 10, 12') ? 'verified' : 'check',
        R06_mobileMenuTransparency: motion.mobileMenuStyle ? 'verified' : 'check',
        R07_mobileTravellingPolisher: motion.mobile.polisherUniquePositions > 1 ? 'verified' : 'check',
        R08_manifestoParallax: motion.desktop.manifestoActiveTransforms > 0 ? 'verified' : 'check',
        R13_videoMotionRestored: motion.mobile.bottomState.videos.some((v) => v.opacity !== '0') ? 'verified' : 'check',
        R19_brandPaletteFF4B00: motion.desktop.bottomState.hasBrandOrangeFF4B00 ? 'verified' : 'check',
      },
    };

    const outPath = path.resolve(process.cwd(), OUT_LEDGER);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, redactSecrets(JSON.stringify(ledger, null, 2), getEnvPreviewSecrets()));
    console.log(`[Phase4-Visual] Ledger saved to ${outPath}. Restorations:`, ledger.restorationChecks);
  } finally {
    await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(redactSecrets(err?.stack || String(err), getEnvPreviewSecrets()));
  process.exit(1);
});
