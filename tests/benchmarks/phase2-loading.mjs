import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import {
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  redactSecrets,
} from '../lib/previewAuth.mjs';

const ROUTES_TO_MEASURE = [
  '/',
  '/services',
  '/services/car-wash-cleaning',
  '/products',
  '/products/3m-perfect-it-ex-ac-rubbing-compound',
  '/gallery',
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms',
];

const MOBILE_SLOW_4G = {
  offline: false,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
  latency: 150,
};

function parseArgs(argv) {
  const opts = {
    baseUrl: process.env.BASE_URL || 'http://127.0.0.1:4173',
    out: process.env.OUT_PATH || 'reports/phase2/baseline-routes.json',
    label: process.env.BENCH_LABEL || 'phase2-baseline',
    deploymentId: process.env.DEPLOYMENT_ID || 'local-vite-preview',
    commit: process.env.GIT_COMMIT || '',
    profiles: process.env.BENCH_PROFILES || 'all',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--label' && argv[i + 1]) opts.label = argv[++i];
    else if (a === '--deployment-id' && argv[i + 1]) opts.deploymentId = argv[++i];
    else if (a === '--commit' && argv[i + 1]) opts.commit = argv[++i];
    else if (a === '--profiles' && argv[i + 1]) opts.profiles = argv[++i];
  }
  if (!opts.commit) {
    try {
      opts.commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    } catch {
      opts.commit = 'unknown';
    }
  }
  return opts;
}

function classifyResource(type, url) {
  const t = String(type || '').toLowerCase();
  const u = String(url || '').toLowerCase();
  if (t === 'document') return 'html';
  if (t === 'stylesheet' || u.endsWith('.css')) return 'css';
  if (t === 'script' || /\.m?js(\?|$)/.test(u)) return 'js';
  if (t === 'font' || /\.(woff2?|ttf|otf|eot)(\?|$)/.test(u)) return 'font';
  if (t === 'media' || /\.(mp4|webm|m3u8)(\?|$)/.test(u)) return 'video';
  if (t === 'image' || /\.(webp|avif|jpe?g|png|gif|svg|ico)(\?|$)/.test(u)) return 'image';
  return 'other';
}

async function attachObservers(page) {
  await page.addInitScript(() => {
    window.__TMR_P2__ = {
      lcp: null,
      cls: 0,
      layoutShiftCount: 0,
      longTasks: [],
    };
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__TMR_P2__.lcp = {
            startTime: Math.round(e.startTime),
            renderTime: Math.round(e.renderTime || 0),
            loadTime: Math.round(e.loadTime || 0),
            tag: e.element?.tagName || null,
            url: e.url ? e.url.replace(/^https?:\/\/[^/]+/, '') : null,
          };
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });

      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) {
            window.__TMR_P2__.cls += e.value;
            window.__TMR_P2__.layoutShiftCount += 1;
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });

      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__TMR_P2__.longTasks.push({
            startTime: Math.round(e.startTime),
            duration: Math.round(e.duration),
          });
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // ignore on unsupported observer
    }
  });
}

async function measureColdRoute(browser, origin, route, profile) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await measureColdRouteOnce(browser, origin, route, profile);
    } catch (err) {
      if (attempt === 2 || !/ERR_TIMED_OUT|ERR_CONNECTION_RESET|ERR_NETWORK_CHANGED|ECONNRESET|Timeout.*exceeded/i.test(String(err))) {
        throw err;
      }
      console.warn(`[Phase2 Bench] Transient network retry (${attempt}/2) for ${route}: ${String(err).split('\n')[0]}`);
    }
  }
}

async function measureColdRouteOnce(browser, origin, route, profile) {
  const isRemote = !['127.0.0.1', 'localhost', '::1'].includes(new URL(origin).hostname);
  const ctx = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.dpr,
    hasTouch: profile.touch,
    isMobile: profile.mobile,
  });

  try {
    await authenticatePreviewContext(ctx, origin, {
      allowCustomPreviewOrigin: Boolean(process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN),
      inspectVercelDeployment: isRemote,
    });

    const page = await ctx.newPage();
    await attachObservers(page);

    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (profile.cpuRate > 1) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuRate });
    }
    if (profile.network) {
      await cdp.send('Network.emulateNetworkConditions', profile.network);
    }

    const reqMeta = new Map();
    const assets = [];
    let failedCount = 0;

    cdp.on('Network.requestWillBeSent', (ev) => {
      reqMeta.set(ev.requestId, {
        url: ev.request.url,
        type: ev.type || 'Other',
        status: null,
        encodedBytes: 0,
        fromCache: false,
      });
    });

    cdp.on('Network.responseReceived', (ev) => {
      const rec = reqMeta.get(ev.requestId) || {
        url: ev.response.url,
        type: ev.type || 'Other',
        encodedBytes: 0,
      };
      rec.status = ev.response.status;
      rec.type = ev.type || rec.type;
      rec.fromCache = Boolean(ev.response.fromDiskCache || ev.response.fromPrefetchCache);
      if (rec.status >= 400 && !rec.url.endsWith('/favicon.ico')) {
        failedCount += 1;
      }
      reqMeta.set(ev.requestId, rec);
    });

    cdp.on('Network.loadingFinished', (ev) => {
      const rec = reqMeta.get(ev.requestId);
      if (!rec) return;
      rec.encodedBytes = Number(ev.encodedDataLength || 0);
      assets.push(rec);
    });

    cdp.on('Network.loadingFailed', (ev) => {
      const rec = reqMeta.get(ev.requestId);
      if (rec && !ev.canceled) {
        failedCount += 1;
      }
    });

    const startedAt = Date.now();
    await page.goto(`${origin}${route}`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('h1', { state: 'visible', timeout: 30000 });

    // Wait briefly so lazy hero/image chunks settle before finalizing LCP
    await page.waitForTimeout(profile.mobile ? 1800 : 1200);
    await page.mouse.click(2, 2);
    await page.waitForTimeout(150);

    const perf = await page.evaluate(async () => {
      await document.fonts?.ready?.catch(() => {});
      const nav = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const state = window.__TMR_P2__ || { lcp: null, cls: 0, layoutShiftCount: 0, longTasks: [] };
      const tbtMs = state.longTasks.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0);
      const fontsLoaded = [...(document.fonts || [])]
        .filter((f) => f.status === 'loaded')
        .map((f) => `${f.family}:${f.weight}:${f.style}`);
      return {
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        loadMs: nav ? Math.round(nav.loadEventEnd) : null,
        fcpMs: fcp ? Math.round(fcp.startTime) : null,
        lcpMs: state.lcp?.startTime ?? null,
        lcpTag: state.lcp?.tag ?? null,
        lcpUrl: state.lcp?.url ?? null,
        cls: Number((state.cls || 0).toFixed(4)),
        layoutShiftCount: state.layoutShiftCount || 0,
        tbtMs: Math.round(tbtMs),
        longTaskCount: state.longTasks.length,
        fontsLoadedCount: fontsLoaded.length,
        fontsLoadedSample: [...new Set(fontsLoaded)].slice(0, 12),
      };
    });

    const elapsedMs = Date.now() - startedAt;
    const byType = { html: 0, css: 0, js: 0, font: 0, image: 0, video: 0, other: 0 };
    const countByType = { html: 0, css: 0, js: 0, font: 0, image: 0, video: 0, other: 0 };
    let externalRequests = 0;
    let googleFontRequests = 0;
    let heroAssetRequestsOnRoute = 0;

    const topAssets = [];
    for (const a of assets) {
      const cat = classifyResource(a.type, a.url);
      byType[cat] += a.encodedBytes;
      countByType[cat] += 1;
      if (/^https?:\/\//i.test(a.url) && !a.url.startsWith(origin)) {
        externalRequests += 1;
        if (a.url.includes('fonts.googleapis.com') || a.url.includes('fonts.gstatic.com')) {
          googleFontRequests += 1;
        }
      }
      if (
        a.url.includes('/surface/vehicle-') || a.url.includes('/surface/studio-') || a.url.includes('/hero-sequence') ||
        a.url.includes('/hero-atlas') ||
        a.url.includes('/opt/hero')
      ) {
        heroAssetRequestsOnRoute += 1;
      }
      topAssets.push({
        url: a.url.startsWith(origin) ? a.url.slice(origin.length) : a.url,
        category: cat,
        kb: Number((a.encodedBytes / 1024).toFixed(1)),
      });
    }
    topAssets.sort((a, b) => b.kb - a.kb);

    const totalBytes = Object.values(byType).reduce((s, n) => s + n, 0);
    return {
      route,
      elapsedMs,
      ...perf,
      totalRequests: assets.length,
      failedCount,
      externalRequests,
      googleFontRequests,
      heroAssetRequestsOnRoute,
      totalTransferKb: Number((totalBytes / 1024).toFixed(1)),
      transferKbByType: Object.fromEntries(
        Object.entries(byType).map(([k, v]) => [k, Number((v / 1024).toFixed(1))])
      ),
      requestCountByType: countByType,
      topAssets: topAssets.slice(0, 6),
    };
  } finally {
    await ctx.close();
  }
}

async function measureSoftNavigation(browser, origin) {
  const isRemote = !['127.0.0.1', 'localhost', '::1'].includes(new URL(origin).hostname);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    await authenticatePreviewContext(ctx, origin, {
      allowCustomPreviewOrigin: Boolean(process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN),
      inspectVercelDeployment: isRemote,
    });
    const page = await ctx.newPage();
    await page.goto(`${origin}/`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('header nav a[href="/services"]', { state: 'visible', timeout: 20000 });

    const navShellCheck = await page.evaluate(() => {
      window.__SHELL_HEADER_REF__ = document.querySelector('header');
      window.__SHELL_FOOTER_REF__ = document.querySelector('footer');
      return Boolean(window.__SHELL_HEADER_REF__ && window.__SHELL_FOOTER_REF__);
    });

    const t0 = Date.now();
    await Promise.all([
      page.click('header nav a[href="/services"]'),
      page.waitForFunction(
        () => window.location.pathname === '/services' && /services/i.test(document.querySelector('h1')?.textContent || ''),
        { timeout: 15000 }
      ),
    ]);
    const homeToServicesMs = Date.now() - t0;

    const persistentShell = await page.evaluate(() => ({
      headerSameNode: document.querySelector('header') === window.__SHELL_HEADER_REF__,
      footerSameNode: document.querySelector('footer') === window.__SHELL_FOOTER_REF__,
    }));

    const t1 = Date.now();
    await Promise.all([
      page.click('header nav a[href="/products"]'),
      page.waitForFunction(
        () => window.location.pathname === '/products' && /3m car care/i.test(document.querySelector('h1')?.textContent || ''),
        { timeout: 15000 }
      ),
    ]);
    const servicesToProductsMs = Date.now() - t1;

    const firstProdLink = page.locator('a[href^="/products/"]').first();
    await firstProdLink.scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    const productsScrollBeforeDetail = await page.evaluate(() => Math.round(window.scrollY));

    await firstProdLink.click();
    await page.waitForFunction(() => /^\/products\/[^/]+/.test(window.location.pathname), { timeout: 15000 });
    await page.waitForTimeout(250);
    const detailScroll = await page.evaluate(() => Math.round(window.scrollY));

    await page.goBack();
    await page.waitForFunction(() => window.location.pathname === '/products', { timeout: 15000 });
    await page.waitForTimeout(450);
    const productsScrollAfterBack = await page.evaluate(() => Math.round(window.scrollY));

    return {
      navShellCheck,
      persistentShell,
      homeToServicesMs,
      servicesToProductsMs,
      productsScrollBeforeDetail,
      detailScroll,
      productsScrollAfterBack,
      backScrollRestoredWithin40Px:
        Math.abs(productsScrollAfterBack - productsScrollBeforeDetail) <= 40,
    };
  } finally {
    await ctx.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const origin = assertSafePreviewTarget(opts.baseUrl, {
    allowCredentialedAuth: Boolean(
      process.env.VERCEL_BYPASS_TOKEN ||
        process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
        process.env.VERCEL_SHARE_URL
    ),
    allowCustomPreviewOrigin: Boolean(process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN),
  });

  const browser = await chromium.launch({ headless: true });
  const results = {
    schemaVersion: 1,
    label: opts.label,
    gitCommit: opts.commit,
    deploymentId: opts.deploymentId,
    baseOrigin: origin,
    capturedAt: new Date().toISOString(),
    desktopCold: [],
    mobileSlow4GCold: [],
    navigation: null,
  };

  try {
    const want = (p) => opts.profiles === 'all' || opts.profiles.split(',').includes(p);

    if (want('desktop')) {
      for (const route of ROUTES_TO_MEASURE) {
        console.log(`[Phase2 Bench] Desktop Cold ${route}...`);
        results.desktopCold.push(
          await measureColdRoute(browser, origin, route, {
            viewport: { width: 1440, height: 900 },
            dpr: 1,
            touch: false,
            mobile: false,
            cpuRate: 1,
            network: null,
          })
        );
      }
    }

    if (want('mobile')) {
      for (const route of ROUTES_TO_MEASURE) {
        console.log(`[Phase2 Bench] Mobile Slow-4G Cold ${route}...`);
        results.mobileSlow4GCold.push(
          await measureColdRoute(browser, origin, route, {
            viewport: { width: 390, height: 844 },
            dpr: 2,
            touch: true,
            mobile: true,
            cpuRate: 4,
            network: MOBILE_SLOW_4G,
          })
        );
      }
    }

    if (want('nav')) {
      console.log('[Phase2 Bench] Soft Navigation & Scroll Restoration...');
      results.navigation = await measureSoftNavigation(browser, origin);
    }
  } finally {
    await browser.close();
  }

  const outPath = path.resolve(process.cwd(), opts.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const serialized = redactSecrets(JSON.stringify(results, null, 2), getEnvPreviewSecrets());
  fs.writeFileSync(outPath, serialized);
  console.log(`[Phase2 Bench] Saved to ${outPath}`);
}

main().catch((err) => {
  console.error(redactSecrets(err?.stack || String(err), getEnvPreviewSecrets()));
  process.exit(1);
});
