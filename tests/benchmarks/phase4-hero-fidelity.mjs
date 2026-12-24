import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import {
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  isLoopbackHost,
  redactSecrets,
} from '../lib/previewAuth.mjs';

function parseArgs(argv) {
  const args = {
    baseUrl: process.env.BASE_URL || 'http://127.0.0.1:4177',
    out: process.env.PHASE4_HERO_OUT || 'reports/phase4/candidate/phase4-hero.json',
    summaryOut: process.env.PHASE4_SUMMARY_OUT || 'reports/phase4/hero-benchmark-summary.json',
    reps: Number(process.env.PHASE4_REPS || 3),
    quick: process.env.PHASE4_QUICK === '1',
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base-url' && argv[i + 1]) args.baseUrl = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (argv[i] === '--summary-out' && argv[i + 1]) args.summaryOut = argv[++i];
    else if (argv[i] === '--reps' && argv[i + 1]) args.reps = Number(argv[++i]);
    else if (argv[i] === '--quick') args.quick = true;
    else if (argv[i] === '--only' && argv[i + 1]) args.only = argv[++i].split(',').map((s) => s.trim());
  }
  return args;
}

const PROFILES = [
  {
    id: 'desktop-1920-warm',
    viewport: { width: 1920, height: 1080 },
    dpr: 1,
    isMobile: false,
    hasTouch: false,
    warmCache: true,
    cpuRate: 1,
    network: null,
    coreReps: true,
  },
  {
    id: 'desktop-1440-cold',
    viewport: { width: 1440, height: 900 },
    dpr: 1,
    isMobile: false,
    hasTouch: false,
    warmCache: false,
    cpuRate: 1,
    network: null,
    coreReps: true,
  },
  {
    id: 'desktop-1440-warm',
    viewport: { width: 1440, height: 900 },
    dpr: 1,
    isMobile: false,
    hasTouch: false,
    warmCache: true,
    cpuRate: 1,
    network: null,
    coreReps: true,
  },
  {
    id: 'desktop-1440-dpr2',
    viewport: { width: 1440, height: 900 },
    dpr: 2,
    isMobile: false,
    hasTouch: false,
    warmCache: true,
    cpuRate: 1,
    network: null,
    coreReps: false,
  },
  {
    id: 'desktop-1440-slow4g',
    viewport: { width: 1440, height: 900 },
    dpr: 1,
    isMobile: false,
    hasTouch: false,
    warmCache: false,
    cpuRate: 1,
    network: { offline: false, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, latency: 150 },
    expectDesktopFrames: true,
    coreReps: false,
  },
  {
    id: 'desktop-1440-6xcpu',
    viewport: { width: 1440, height: 900 },
    dpr: 1,
    isMobile: false,
    hasTouch: false,
    warmCache: true,
    cpuRate: 6,
    network: null,
    coreReps: false,
  },
  {
    id: 'laptop-1366-warm',
    viewport: { width: 1366, height: 768 },
    dpr: 1,
    isMobile: false,
    hasTouch: false,
    warmCache: true,
    cpuRate: 1,
    network: null,
    coreReps: false,
  },
  {
    id: 'mobile-390-warm',
    viewport: { width: 390, height: 844 },
    dpr: 2,
    isMobile: true,
    hasTouch: true,
    warmCache: true,
    cpuRate: 1,
    network: null,
    coreReps: true,
  },
  {
    id: 'mobile-390-cold',
    viewport: { width: 390, height: 844 },
    dpr: 2,
    isMobile: true,
    hasTouch: true,
    warmCache: false,
    cpuRate: 1,
    network: null,
    coreReps: false,
  },
  {
    id: 'mobile-390-dpr3',
    viewport: { width: 390, height: 844 },
    dpr: 3,
    isMobile: true,
    hasTouch: true,
    warmCache: true,
    cpuRate: 1,
    network: null,
    coreReps: false,
  },
  {
    id: 'mobile-390-slow4g-4xcpu',
    viewport: { width: 390, height: 844 },
    dpr: 2,
    isMobile: true,
    hasTouch: true,
    warmCache: false,
    cpuRate: 4,
    network: { offline: false, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, latency: 150 },
    coreReps: true,
  },
  {
    id: 'mobile-390-fast3g',
    viewport: { width: 390, height: 844 },
    dpr: 2,
    isMobile: true,
    hasTouch: true,
    warmCache: false,
    cpuRate: 2,
    network: { offline: false, downloadThroughput: (750 * 1024) / 8, uploadThroughput: (350 * 1024) / 8, latency: 100 },
    coreReps: false,
  },
  {
    id: 'mobile-360-lowmem',
    viewport: { width: 360, height: 800 },
    dpr: 2,
    isMobile: true,
    hasTouch: true,
    warmCache: true,
    cpuRate: 2,
    network: null,
    deviceMemory: 2,
    coreReps: false,
  },
  {
    id: 'save-data-390',
    viewport: { width: 390, height: 844 },
    dpr: 2,
    isMobile: true,
    hasTouch: true,
    warmCache: false,
    cpuRate: 1,
    network: null,
    saveData: true,
    coreReps: false,
  },
  {
    id: 'reduced-motion-1440',
    viewport: { width: 1440, height: 900 },
    dpr: 1,
    isMobile: false,
    hasTouch: false,
    warmCache: true,
    cpuRate: 1,
    network: null,
    reducedMotion: 'reduce',
    coreReps: false,
  },
];

function avg(arr) {
  return arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : 0;
}

function p95(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Number(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))].toFixed(2));
}

async function waitForConverged(page, timeoutMs = 6000) {
  const start = Date.now();
  let last = null;
  let stableTargetTicks = 0;
  let prevTarget = null;
  while (Date.now() - start < timeoutMs) {
    last = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    if (last) {
      if (last.targetFrame === prevTarget) stableTargetTicks += 1;
      else stableTargetTicks = 0;
      prevTarget = last.targetFrame;
      if (
        stableTargetTicks >= 2 &&
        last.displayedFrame === last.targetFrame &&
        !last.displayedIsAtlas &&
        last.exactCacheHit
      ) {
        return {
          converged: true,
          settleMs: Date.now() - start,
          telemetry: last,
        };
      }
    }
    await page.waitForTimeout(80);
  }
  return { converged: false, settleMs: Date.now() - start, telemetry: last };
}

async function runScrollBurst(page, deltas, intervalMs) {
  const samples = [];
  const startDrawSeq = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.()?.drawSeq ?? 0);
  for (const dy of deltas) {
    await page.evaluate((deltaY) => window.scrollBy(0, deltaY), dy);
    await page.waitForTimeout(intervalMs);
    const snap = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    if (snap) samples.push(snap);
  }
  const settled = await waitForConverged(page, 6500);
  const endTel = settled.telemetry;
  const drawnFrames = new Set(samples.map((s) => s.displayedFrame).filter((n) => n >= 0));
  const maxLag = Math.max(0, ...samples.map((s) => s.frameLag || 0));
  return {
    samplesCount: samples.length,
    uniqueDisplayedInMotion: drawnFrames.size,
    drawDelta: (endTel?.drawSeq ?? 0) - startDrawSeq,
    maxMotionFrameLag: maxLag,
    converged: settled.converged,
    settleMs: settled.settleMs,
    finalTarget: endTel?.targetFrame ?? -1,
    finalDisplayed: endTel?.displayedFrame ?? -1,
    atlasDraws: endTel?.atlasDrawCount ?? 0,
    cachedMiB: endTel?.cachedMiB ?? 0,
    maxCacheMiB: endTel?.maxCacheMiB ?? 0,
  };
}

async function runProfileRep(browser, targetOrigin, isRemote, profile, repIndex) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.dpr,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
    reducedMotion: profile.reducedMotion || 'no-preference',
  });
  if (profile.saveData || profile.deviceMemory) {
    await context.addInitScript(
      ({ saveData, deviceMemory }) => {
        if (saveData) {
          Object.defineProperty(navigator, 'connection', {
            value: { effectiveType: '4g', saveData: true },
            configurable: true,
          });
        }
        if (deviceMemory) {
          Object.defineProperty(navigator, 'deviceMemory', {
            value: deviceMemory,
            configurable: true,
          });
        }
      },
      { saveData: Boolean(profile.saveData), deviceMemory: profile.deviceMemory || null }
    );
  }

  try {
    await authenticatePreviewContext(context, targetOrigin, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      inspectVercelDeployment: isRemote,
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: !profile.warmCache });
    if (profile.network) {
      await cdp.send('Network.emulateNetworkConditions', profile.network);
    }
    if (profile.cpuRate > 1) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuRate });
    }

    const pageErrors = [];
    const atlasUrlsRequested = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('request', (req) => {
      const u = req.url();
      if (u.includes('atlas')) atlasUrlsRequested.push(u);
    });

    await page.goto(`${targetOrigin}/?heroDebug=1`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('h1', { state: 'visible', timeout: 20000 });
    await page.waitForFunction(() => typeof window.__TMR_HERO_TELEMETRY__ === 'function', undefined, { timeout: 20000 });

    if (profile.warmCache) {
      // Warm critical scroll path before timed pass
      const warmTravel = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.()?.heroTravelPx || 4800);
      for (const f of [0.25, 0.5, 0.75, 1.0, 0]) {
        await page.evaluate((y) => window.scrollTo(0, y), Math.round(warmTravel * f));
        await page.waitForTimeout(220);
      }
      await page.waitForTimeout(450);
    } else {
      await page.waitForTimeout(450);
    }

    const initTel = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__());
    if (profile.reducedMotion === 'reduce') {
      assert.equal(initTel.reducedMotion, true);
      assert.equal(initTel.atlasLoaded, false);
      assert.equal(initTel.atlasDrawCount, 0);
      return {
        profile: profile.id,
        rep: repIndex,
        reducedMotion: true,
        tierName: initTel.tierName,
        heroTravelPx: initTel.heroTravelPx,
        containerHeightPx: initTel.containerHeightPx,
        atlasLoaded: initTel.atlasLoaded,
        atlasDrawCount: initTel.atlasDrawCount,
        atlasRequests: atlasUrlsRequested.length,
        pageErrors,
      };
    }

    if (profile.expectDesktopFrames) {
      assert.equal(
        initTel.usingMobileFrames,
        false,
        `H04 violation in ${profile.id}: slow desktop network must NOT switch to mobile frames`
      );
    }

    const travel = initTel.heroTravelPx || (profile.isMobile ? 5200 : 6750);
    // Scenarios: slowForward -> fastForward -> reverseScroll -> directionReversal -> memoryStressCycle -> returnZero
    const slowFwd = await runScrollBurst(
      page,
      Array.from({ length: 12 }, () => Math.round((travel * 0.42) / 12)),
      70
    );
    const fastFwd = await runScrollBurst(
      page,
      Array.from({ length: 8 }, () => Math.round((travel * 0.48) / 8)),
      35
    );
    const revScroll = await runScrollBurst(
      page,
      Array.from({ length: 10 }, () => -Math.round((travel * 0.65) / 10)),
      45
    );
    const reversal = await runScrollBurst(
      page,
      [
        Math.round(travel * 0.22),
        -Math.round(travel * 0.16),
        Math.round(travel * 0.28),
        -Math.round(travel * 0.19),
      ],
      65
    );

    // Sustained stress pass across full span to test cache eviction bound & zero leaks
    await page.evaluate((y) => window.scrollTo(0, y), travel + 10);
    const endConv = await waitForConverged(page, 6500);
    await page.evaluate(() => window.scrollTo(0, 0));
    const zeroConv = await waitForConverged(page, 6500);

    const finalTel = zeroConv.telemetry || (await page.evaluate(() => window.__TMR_HERO_TELEMETRY__()));
    assert.equal(finalTel.atlasLoaded, false, `H01 violation in ${profile.id}: atlasLoaded must be false`);
    assert.equal(finalTel.atlasDrawCount, 0, `H01 violation in ${profile.id}: atlasDrawCount must be 0`);
    assert.equal(atlasUrlsRequested.length, 0, `H01 violation in ${profile.id}: requested ${atlasUrlsRequested.join(', ')}`);
    assert.ok(
      finalTel.cachedBytes <= finalTel.maxCacheBytes * 1.1,
      `H02 memory bound exceeded in ${profile.id}: ${finalTel.cachedMiB} MiB > 1.1 * ${finalTel.maxCacheMiB} MiB`
    );

    return {
      profile: profile.id,
      rep: repIndex,
      tierName: finalTel.tierName,
      usingMobileFrames: finalTel.usingMobileFrames,
      heroTravelPx: finalTel.heroTravelPx,
      containerHeightPx: finalTel.containerHeightPx,
      exitHoldPx: finalTel.exitHoldPx,
      atlasLoaded: finalTel.atlasLoaded,
      atlasDrawCount: finalTel.atlasDrawCount,
      atlasRequests: atlasUrlsRequested.length,
      cachedMiB: finalTel.cachedMiB,
      maxCacheMiB: finalTel.maxCacheMiB,
      avgQueueWaitMs: finalTel.avgQueueWaitMs,
      avgTtfbMs: finalTel.avgTtfbMs,
      avgTransferMs: finalTel.avgTransferMs,
      avgDecodeMs: finalTel.avgDecodeMs,
      avgDrawMs: finalTel.avgDrawMs,
      avgMainThreadDelayMs: finalTel.avgMainThreadDelayMs,
      staleRejectCount: finalTel.staleRejectCount,
      decodeErrorCount: finalTel.decodeErrorCount,
      http404Count: finalTel.http404Count,
      httpErrorCount: finalTel.httpErrorCount,
      abortedCount: finalTel.abortedCount,
      retryCount: finalTel.retryCount,
      slowForward: slowFwd,
      fastForward: fastFwd,
      reverseScroll: revScroll,
      directionReversal: reversal,
      endSettle: { converged: endConv.converged, settleMs: endConv.settleMs, target: endConv.telemetry?.targetFrame, displayed: endConv.telemetry?.displayedFrame },
      zeroSettle: { converged: zeroConv.converged, settleMs: zeroConv.settleMs, target: zeroConv.telemetry?.targetFrame, displayed: zeroConv.telemetry?.displayedFrame },
      pageErrors,
    };
  } finally {
    await context.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const targetOrigin = assertSafePreviewTarget(args.baseUrl.replace(/\/$/, ''), {
    allowCredentialedAuth: Boolean(
      process.env.VERCEL_BYPASS_TOKEN ||
        process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
        process.env.VERCEL_SHARE_URL
    ),
    allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
  });
  const isRemote = !isLoopbackHost(new URL(targetOrigin).hostname);
  const browser = await chromium.launch({ headless: true });

  const results = [];
  const profileSummaries = {};

  try {
    const selectedProfiles = args.only ? PROFILES.filter((p) => args.only.includes(p.id)) : PROFILES;
    for (const prof of selectedProfiles) {
      const repCount = args.quick ? 1 : prof.coreReps ? Math.max(1, args.reps) : 1;
      console.log(`[Phase4-Hero] Benchmarking ${prof.id} (${repCount} rep${repCount > 1 ? 's' : ''})...`);
      const reps = [];
      for (let r = 1; r <= repCount; r++) {
        const run = await runProfileRep(browser, targetOrigin, isRemote, prof, r);
        reps.push(run);
        results.push(run);
      }

      const activeReps = reps.filter((x) => !x.reducedMotion);
      profileSummaries[prof.id] = activeReps.length
        ? {
            reps: reps.length,
            tierName: activeReps[0].tierName,
            usingMobileFrames: activeReps[0].usingMobileFrames,
            heroTravelPx: activeReps[0].heroTravelPx,
            containerHeightPx: activeReps[0].containerHeightPx,
            atlasDrawCountMax: Math.max(...activeReps.map((x) => x.atlasDrawCount)),
            atlasRequestsMax: Math.max(...activeReps.map((x) => x.atlasRequests)),
            allScenariosConverged: activeReps.every(
              (x) =>
                x.slowForward.converged &&
                x.fastForward.converged &&
                x.reverseScroll.converged &&
                x.directionReversal.converged &&
                x.endSettle.converged &&
                x.zeroSettle.converged
            ),
            avgSlowSettleMs: avg(activeReps.map((x) => x.slowForward.settleMs)),
            avgFastSettleMs: avg(activeReps.map((x) => x.fastForward.settleMs)),
            avgRevSettleMs: avg(activeReps.map((x) => x.reverseScroll.settleMs)),
            avgDecodeMs: avg(activeReps.map((x) => x.avgDecodeMs)),
            avgDrawMs: avg(activeReps.map((x) => x.avgDrawMs)),
            p95DecodeMs: p95(activeReps.map((x) => x.avgDecodeMs)),
            peakCachedMiB: Math.max(...activeReps.map((x) => x.cachedMiB)),
            maxCacheMiB: activeReps[0].maxCacheMiB,
            httpErrorsTotal: activeReps.reduce((a, b) => a + b.httpErrorCount + b.http404Count, 0),
            pageErrorsTotal: activeReps.reduce((a, b) => a + b.pageErrors.length, 0),
          }
        : {
            reps: reps.length,
            reducedMotion: true,
            atlasDrawCountMax: Math.max(...reps.map((x) => x.atlasDrawCount)),
            pageErrorsTotal: reps.reduce((a, b) => a + b.pageErrors.length, 0),
          };
    }

    const report = {
      generatedAt: new Date().toISOString(),
      origin: targetOrigin,
      profilesTested: Object.keys(profileSummaries).length,
      totalRuns: results.length,
      atlasDrawCountTotal: results.reduce((a, b) => a + (b.atlasDrawCount || 0), 0),
      atlasRequestsTotal: results.reduce((a, b) => a + (b.atlasRequests || 0), 0),
      anyConvergenceFailure: Object.values(profileSummaries).some((s) => s.allScenariosConverged === false),
      profileSummaries,
      runs: results,
    };

    const redactionSecrets = getEnvPreviewSecrets();
    const outPath = path.resolve(process.cwd(), args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, redactSecrets(JSON.stringify(report, null, 2), redactionSecrets));

    const sumPath = path.resolve(process.cwd(), args.summaryOut);
    fs.mkdirSync(path.dirname(sumPath), { recursive: true });
    fs.writeFileSync(
      sumPath,
      redactSecrets(
        JSON.stringify(
          {
            generatedAt: report.generatedAt,
            origin: report.origin,
            profilesTested: report.profilesTested,
            totalRuns: report.totalRuns,
            atlasDrawCountTotal: report.atlasDrawCountTotal,
            atlasRequestsTotal: report.atlasRequestsTotal,
            anyConvergenceFailure: report.anyConvergenceFailure,
            profileSummaries,
          },
          null,
          2
        ),
        redactionSecrets
      )
    );

    console.log(`[Phase4-Hero] Completed ${report.totalRuns} runs across ${report.profilesTested} profiles.`);
    assert.equal(report.atlasDrawCountTotal, 0, 'Phase 4 requires zero coarse atlas canvas draws');
    assert.equal(report.atlasRequestsTotal, 0, 'Phase 4 requires zero coarse atlas network requests');
    assert.equal(report.anyConvergenceFailure, false, 'All hero convergence scenarios must pass');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(redactSecrets(err?.stack || String(err), getEnvPreviewSecrets()));
  process.exit(1);
});
