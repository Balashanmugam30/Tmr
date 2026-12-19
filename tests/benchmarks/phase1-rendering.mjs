import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import {
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  isLoopbackHost,
  redactSecrets,
} from '../lib/previewAuth.mjs';

function parseArgs(argv) {
  const opts = {
    baseUrl: process.env.BASE_URL || 'http://127.0.0.1:4173',
    out: process.env.OUT_PATH || 'reports/phase2/corrections/local-hero.json',
    label: process.env.BENCH_LABEL || 'local-verified',
    deploymentId: process.env.DEPLOYMENT_ID || 'local-vite-preview',
    commit: process.env.GIT_COMMIT || '',
    reps: Number(process.env.BENCH_REPS || 3),
    profiles: process.env.BENCH_PROFILES || 'all',
    allowFailDiagnostic: process.env.ALLOW_FAIL_DIAGNOSTIC === '1',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--label' && argv[i + 1]) opts.label = argv[++i];
    else if (a === '--deployment-id' && argv[i + 1]) opts.deploymentId = argv[++i];
    else if (a === '--commit' && argv[i + 1]) opts.commit = argv[++i];
    else if (a === '--reps' && argv[i + 1]) opts.reps = Math.max(1, Number(argv[++i]) || 3);
    else if (a === '--profiles' && argv[i + 1]) opts.profiles = argv[++i];
    else if (a === '--allow-fail-diagnostic') opts.allowFailDiagnostic = true;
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

function pct(values, q) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((q / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function numStats(values) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!valid.length) return { p50: null, p95: null, max: null, runs: values };
  return {
    p50: pct(valid, 50),
    p95: pct(valid, 95),
    max: Number(Math.max(...valid).toFixed(2)),
    runs: valid,
  };
}

async function setupPageObservers(page) {
  await page.addInitScript(() => {
    window.__TMR_PERF__ = {
      lcpCandidates: [],
      lcpLatest: null,
      cls: 0,
      layoutShiftCount: 0,
      longTasks: [],
    };
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          const item = {
            startTime: Math.round(e.startTime),
            renderTime: Math.round(e.renderTime || 0),
            loadTime: Math.round(e.loadTime || 0),
            tag: e.element?.tagName || null,
            url: e.url ? e.url.replace(/^https?:\/\/[^/]+/, '') : null,
          };
          window.__TMR_PERF__.lcpCandidates.push(item);
          window.__TMR_PERF__.lcpLatest = item;
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });

      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) {
            window.__TMR_PERF__.cls += e.value;
            window.__TMR_PERF__.layoutShiftCount += 1;
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });

      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__TMR_PERF__.longTasks.push({
            startTime: Math.round(e.startTime),
            duration: Math.round(e.duration),
          });
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // Older engine guard
    }
  });
}

async function scrollStep(page, deltaY, isTouch) {
  if (isTouch) {
    await page.evaluate((dy) => window.scrollBy(0, dy), deltaY);
  } else {
    await page.mouse.wheel(0, deltaY);
  }
}

async function runMeasuredAction(page, { scenarioName, expectedDirection = 1, pauseWindows = [], actionFn }) {
  const before = await page.evaluate(() => {
    const t = window.__TMR_HERO_TELEMETRY__?.() ?? null;
    window.__ACTIVE_PROBE__ = {
      running: true,
      startPerf: performance.now(),
      rafTimestamps: [],
      samples: [],
      startDrawSeq: t?.drawSeq ?? 0,
      startExactDraws: t?.exactDrawCount ?? 0,
      startAtlasDraws: t?.atlasDrawCount ?? 0,
      startFallbackDraws: t?.fallbackDrawCount ?? 0,
      startIndexChanges: t?.indexChangeCount ?? 0,
      startRefinements: t?.refinementDrawCount ?? 0,
    };
    const p = window.__ACTIVE_PROBE__;
    function tick() {
      if (!p.running) return;
      const now = performance.now();
      p.rafTimestamps.push(now);
      const cur = window.__TMR_HERO_TELEMETRY__?.() ?? null;
      if (cur) {
        p.samples.push({
          tMs: Number((now - p.startPerf).toFixed(1)),
          target: cur.targetFrame,
          displayed: cur.displayedFrame,
          isAtlas: cur.displayedIsAtlas,
          scrollY: cur.scrollY,
        });
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return t;
  });

  const actionStartMs = performance.now();
  await actionFn();
  const inputEndOffsetMs = Number((performance.now() - actionStartMs).toFixed(1));

  // Wait up to 6500ms for Lenis scroll inertia AND exact high-res target convergence,
  // tracking exact convergence duration separately from background neighbor queue draining.
  const settleStart = Date.now();
  let settled = false;
  let lastY = null;
  let stableYCount = 0;
  let exactHighResConvergedAt = null;
  let neighborDrainedAt = null;
  let finalInFlightCount = null;
  let finalQueuedCount = null;
  while (Date.now() - settleStart < 7500) {
    const t = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    if (t) {
      stableYCount = lastY === t.scrollY ? stableYCount + 1 : 0;
      lastY = t.scrollY;
      finalInFlightCount = t.inFlightRequestCount ?? 0;
      finalQueuedCount = t.queuedCount ?? 0;
      const isExactHighRes =
        stableYCount >= 2 &&
        t.displayedFrame === t.targetFrame &&
        !t.displayedIsAtlas &&
        Boolean(t.exactCacheHit);
      const isDrained = finalInFlightCount === 0 && finalQueuedCount === 0;
      if (isExactHighRes && exactHighResConvergedAt === null) {
        exactHighResConvergedAt = Date.now() - settleStart;
      }
      if (isExactHighRes && isDrained) {
        neighborDrainedAt = Date.now() - settleStart;
        settled = true;
        break;
      }
      // Once exact high-res target is rendered, cap waiting for residual background neighbor drain at +3000ms
      if (
        exactHighResConvergedAt !== null &&
        Date.now() - settleStart - exactHighResConvergedAt >= 3000
      ) {
        break;
      }
    }
    await page.waitForTimeout(60);
  }
  const settleDurationMs = Date.now() - settleStart;

  const metrics = await page.evaluate(
    ({ pauseWindowsArg, expectedDir }) => {
      const p = window.__ACTIVE_PROBE__;
      p.running = false;
      const t = window.__TMR_HERO_TELEMETRY__?.() ?? null;
      const totalWindowMs =
        p.rafTimestamps.length > 1
          ? p.rafTimestamps[p.rafTimestamps.length - 1] - p.rafTimestamps[0]
          : 1;
      const browserRafFps = Number(
        ((p.rafTimestamps.length - 1) / Math.max(0.01, totalWindowMs / 1000)).toFixed(1)
      );

      // Compute active movement duration (excluding intentional stationary pauses)
      let activeMovementMs = 0;
      const holds = [];
      const highResHolds = [];
      let lagStartTs = null;
      let hrLagStartTs = null;
      const uniqueTargets = new Set();
      let minTgt = Infinity;
      let maxTgt = -Infinity;

      for (let i = 0; i < p.samples.length; i++) {
        const s = p.samples[i];
        uniqueTargets.add(s.target);
        if (s.target < minTgt) minTgt = s.target;
        if (s.target > maxTgt) maxTgt = s.target;

        if (i > 0) {
          const prev = p.samples[i - 1];
          const dt = Math.max(0, s.tMs - prev.tMs);
          const inPauseWindow = pauseWindowsArg.some(
            (w) => s.tMs >= w.startMs && prev.tMs <= w.endMs
          );
          if (!inPauseWindow && (s.target !== prev.target || s.displayed !== s.target)) {
            activeMovementMs += dt;
          }

          const inLag = s.displayed !== s.target && !inPauseWindow;
          if (inLag) {
            if (lagStartTs === null) lagStartTs = prev.tMs;
            else if (s.displayed !== prev.displayed) {
              const dur = s.tMs - lagStartTs;
              if (dur > 1) holds.push(dur);
              lagStartTs = s.tMs;
            }
          } else if (lagStartTs !== null) {
            const dur = s.tMs - lagStartTs;
            if (dur > 1) holds.push(dur);
            lagStartTs = null;
          }

          const inHighResLag = (s.displayed !== s.target || Boolean(s.isAtlas)) && !inPauseWindow;
          if (inHighResLag) {
            if (hrLagStartTs === null) hrLagStartTs = prev.tMs;
            else if (s.displayed !== prev.displayed || Boolean(s.isAtlas) !== Boolean(prev.isAtlas)) {
              const dur = s.tMs - hrLagStartTs;
              if (dur > 1) highResHolds.push(dur);
              hrLagStartTs = s.tMs;
            }
          } else if (hrLagStartTs !== null) {
            const dur = s.tMs - hrLagStartTs;
            if (dur > 1) highResHolds.push(dur);
            hrLagStartTs = null;
          }
        }
      }
      if (lagStartTs !== null && p.samples.length) {
        holds.push(p.samples[p.samples.length - 1].tMs - lagStartTs);
      }
      if (hrLagStartTs !== null && p.samples.length) {
        highResHolds.push(p.samples[p.samples.length - 1].tMs - hrLagStartTs);
      }

      const hasDrawEventLog = Array.isArray(t?.recentDrawEvents);
      const drawEvents = hasDrawEventLog
        ? t.recentDrawEvents.filter((e) => e.seq > p.startDrawSeq)
        : [];
      let indexEvents = drawEvents.filter((e) => e.kind === 'frame-advance' || e.kind === 'initial');
      if (!hasDrawEventLog && p.samples.length > 0) {
        indexEvents = [];
        let lastF = null;
        for (const s of p.samples) {
          if (s.displayed >= 0 && s.displayed !== lastF) {
            indexEvents.push({
              prevFrame: lastF ?? -1,
              frameIndex: s.displayed,
              targetFrame: s.target,
              kind: lastF === null ? 'initial' : 'frame-advance',
            });
            lastF = s.displayed;
          }
        }
      }
      const refinementEvents = drawEvents.filter((e) => e.kind === 'quality-refinement');
      const uniqueDisplayedIndices = new Set(indexEvents.map((e) => e.frameIndex));

      let maxJump = 0;
      let dirInversions = 0;
      for (let i = 0; i < indexEvents.length; i++) {
        const ev = indexEvents[i];
        if (ev.prevFrame >= 0) {
          const jump = Math.abs(ev.frameIndex - ev.prevFrame);
          if (jump > maxJump) maxJump = jump;
          const stepDir = Math.sign(ev.frameIndex - ev.prevFrame);
          if (expectedDir !== 0 && stepDir !== 0 && stepDir !== expectedDir) {
            // Only flag significant backtracking beyond minor 2-frame settle noise
            if (jump > 2) dirInversions += 1;
          }
        }
      }

      const activeSec = Math.max(0.05, activeMovementMs / 1000);
      const exactDelta = (t?.exactDrawCount ?? 0) - p.startExactDraws;
      const atlasDelta = (t?.atlasDrawCount ?? 0) - p.startAtlasDraws;
      const fallbackDelta = (t?.fallbackDrawCount ?? 0) - p.startFallbackDraws;
      const totalDrawsDelta = (t?.drawSeq ?? 0) - p.startDrawSeq;
      const denomDraws = Math.max(1, exactDelta + fallbackDelta);

      const sampleStride = Math.max(1, Math.floor(p.samples.length / 20));
      const traceSample = p.samples.filter((_, idx) => idx % sampleStride === 0 || idx === p.samples.length - 1);

      holds.sort((a, b) => a - b);
      highResHolds.sort((a, b) => a - b);
      const pctFrom = (arr, q) =>
        arr.length ? Number(arr[Math.min(arr.length - 1, Math.floor((q / 100) * arr.length))].toFixed(1)) : 0;
      const indexAdvanceEvents = Math.max(
        indexEvents.length,
        (t?.indexChangeCount ?? 0) - p.startIndexChanges
      );

      return {
        activeMovementMs: Number(activeMovementMs.toFixed(1)),
        browserRafFps,
        uniqueDisplayedFrames: uniqueDisplayedIndices.size,
        uniqueFrameRatePerSec: Number((uniqueDisplayedIndices.size / activeSec).toFixed(2)),
        indexAdvanceEvents,
        indexAdvanceRatePerSec: Number((indexAdvanceEvents / activeSec).toFixed(2)),
        qualityRefinementCount: Math.max(
          refinementEvents.length,
          (t?.refinementDrawCount ?? 0) - p.startRefinements
        ),
        canvasTotalDraws: totalDrawsDelta,
        canvasDrawRatePerSec: Number((totalDrawsDelta / Math.max(0.05, totalWindowMs / 1000)).toFixed(2)),
        targetUniqueCount: uniqueTargets.size,
        targetFramesSpan: Number.isFinite(minTgt) && Number.isFinite(maxTgt) ? maxTgt - minTgt : 0,
        targetRatePerSec: Number(((uniqueTargets.size) / activeSec).toFixed(2)),
        exactHighResDrawPct: Number(((exactDelta / denomDraws) * 100).toFixed(1)),
        atlasFallbackDrawPct: Number(((atlasDelta / denomDraws) * 100).toFixed(1)),
        nearestCacheFallbackPct: Number((((fallbackDelta - atlasDelta) / denomDraws) * 100).toFixed(1)),
        holdP50Ms: pctFrom(holds, 50),
        holdP95Ms: pctFrom(holds, 95),
        holdP99Ms: pctFrom(holds, 99),
        holdMaxMs: holds.length ? Number(holds[holds.length - 1].toFixed(1)) : 0,
        highResConvergeHoldP95Ms: pctFrom(highResHolds, 95),
        highResConvergeHoldMaxMs: highResHolds.length
          ? Number(highResHolds[highResHolds.length - 1].toFixed(1))
          : 0,
        maxDisplayedJump: maxJump,
        dirInversions,
        directionalCorrectness: expectedDir === 0 ? true : dirInversions === 0,
        finalTargetFrame: t?.targetFrame ?? -1,
        finalDisplayedFrame: t?.displayedFrame ?? -1,
        finalExactCacheHit: Boolean(t?.exactCacheHit),
        finalDisplayedIsAtlas: Boolean(t?.displayedIsAtlas),
        cacheOccupancy: {
          entries: t?.decodedCacheSize ?? 0,
          capacity: t?.cacheCapacity ?? 0,
          estimatedDecodedRgbaBytes: t?.cachedBytes ?? 0,
          estimatedDecodedRgbaMiB: t?.cachedMiB ?? 0,
          atlasBytesRgba: t?.atlasBytes ?? 0,
        },
        atlasLoaded: Boolean(t?.atlasLoaded),
        atlasUrl: t?.atlasUrl ?? null,
        fetchStarted: t?.fetchStarted ?? 0,
        fetchCompleted: t?.fetchCompleted ?? 0,
        abortedCount: t?.abortedCount ?? 0,
        retryCount: t?.retryCount ?? 0,
        displayedFrameTraceSample: traceSample.map((s) => ({
          tMs: s.tMs,
          target: s.target,
          displayed: s.displayed,
          isAtlas: s.isAtlas,
        })),
      };
    },
    { pauseWindowsArg: pauseWindows, expectedDir: expectedDirection }
  );

  const indexConverged = metrics.finalDisplayedFrame === metrics.finalTargetFrame;
  const exactHighResConverged =
    indexConverged && !metrics.finalDisplayedIsAtlas && metrics.finalExactCacheHit;
  const neighborRequestsDrained =
    (finalInFlightCount ?? 0) === 0 && (finalQueuedCount ?? 0) === 0;

  return {
    scenario: scenarioName,
    inputDurationMs: inputEndOffsetMs,
    settleDurationMs,
    exactConvergenceDurationMs: exactHighResConvergedAt,
    neighborDrainDurationMs: neighborDrainedAt,
    settled: Boolean(exactHighResConverged && neighborRequestsDrained),
    indexConverged,
    exactHighResConverged,
    atlasFallback: metrics.finalDisplayedIsAtlas,
    exactCacheHit: metrics.finalExactCacheHit,
    neighborRequestsDrained,
    finalInFlight: finalInFlightCount,
    finalQueued: finalQueuedCount,
    finalConverged: exactHighResConverged,
    startDisplayedFrame: before?.displayedFrame ?? -1,
    ...metrics,
  };
}

async function runProfile(browser, origin, cfg) {
  const ctx = await browser.newContext({
    viewport: cfg.viewport,
    deviceScaleFactor: cfg.dpr || 1,
    hasTouch: Boolean(cfg.touch),
    isMobile: Boolean(cfg.mobile),
    reducedMotion: cfg.reducedMotion ? 'reduce' : 'no-preference',
  });

  try {
    await authenticatePreviewContext(ctx, origin, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      inspectVercelDeployment: !isLoopbackHost(new URL(origin).hostname),
    });
    const page = await ctx.newPage();
    await setupPageObservers(page);

    const cdp = await ctx.newCDPSession(page);
    if (process.env.BENCH_DEBUG_NET === '1') {
      const reqStarts = new Map();
      cdp.on('Network.requestWillBeSent', (e) => {
        reqStarts.set(e.requestId, { url: e.request.url.split('/').pop(), t: Date.now() });
      });
      cdp.on('Network.responseReceived', (e) => {
        const info = reqStarts.get(e.requestId);
        const dt = Date.now() - (info?.t || Date.now());
        if (info) info.resAt = Date.now();
        if (e.response.status >= 400 || dt > 1200) {
          console.log(`[NetDebug][${cfg.name}] HTTP ${e.response.status} (${e.response.protocol}) ${info?.url} (${dt}ms)`);
        }
      });
      cdp.on('Network.loadingFinished', (e) => {
        const info = reqStarts.get(e.requestId);
        const dt = Date.now() - (info?.t || Date.now());
        if (dt > 1200) {
          console.log(`[NetDebug][${cfg.name}] DONE ${info?.url} (${dt}ms)`);
        }
        reqStarts.delete(e.requestId);
      });
      cdp.on('Network.loadingFailed', (e) => {
        const info = reqStarts.get(e.requestId);
        const dt = Date.now() - (info?.t || Date.now());
        console.log(
          `[NetDebug][${cfg.name}] FAIL ${info?.url} canceled=${e.canceled} err=${e.errorText} reason=${e.blockedReason || ''} (${dt}ms)`
        );
        reqStarts.delete(e.requestId);
      });
    }
    if (cfg.cpuRate && cfg.cpuRate > 1) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cfg.cpuRate });
    }
    if (cfg.network) {
      await cdp.send('Network.enable');
      if (cfg.cold) {
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      }
      await cdp.send('Network.emulateNetworkConditions', cfg.network);
    } else if (cfg.cold) {
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    }

    if (cfg.warm) {
      await page.goto(`${origin}/?heroDebug=1`, { waitUntil: 'load', timeout: 90000 });
      await page.waitForTimeout(800);
    }

    let atlasHeaderCache = null;
    page.on('response', (res) => {
      if (res.url().includes('/hero-atlas/')) {
        atlasHeaderCache = res.headers()['cache-control'] || null;
      }
    });

    await page.goto(`${origin}/?heroDebug=1`, { waitUntil: 'load', timeout: 90000 });
    await page.waitForSelector('h1', { state: 'visible', timeout: 25000 });
    await page.waitForFunction(() => typeof window.__TMR_HERO_TELEMETRY__ === 'function', undefined, { timeout: 25000 });
    await page.waitForTimeout(cfg.network ? 1200 : 800);

    // Finalize LCP observer via harmless pointer tap BEFORE running any scroll scenarios
    await page.mouse.click(2, 2);
    await page.waitForTimeout(200);

    const loadMetrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const perf = window.__TMR_PERF__ || {};
      const lcp = perf.lcpLatest || null;
      const lcpRes = lcp?.url
        ? performance.getEntriesByType('resource').find((r) => r.name.includes(lcp.url))
        : null;
      const ttfbMs = nav ? Math.round(nav.responseStart - nav.requestStart) : null;
      const responseStartMs = nav ? Math.round(nav.responseStart) : null;
      return {
        lcpMs: lcp?.startTime ?? null,
        lcpTag: lcp?.tag ?? null,
        lcpUrl: lcp?.url ?? null,
        ttfbMs,
        loadDelayMs:
          lcpRes && responseStartMs !== null ? Math.max(0, Math.round(lcpRes.startTime - responseStartMs)) : null,
        loadDurationMs: lcpRes ? Math.round(lcpRes.duration) : null,
        renderDelayMs:
          lcp && lcpRes
            ? Math.max(0, Math.round(lcp.startTime - lcpRes.responseEnd))
            : lcp && responseStartMs !== null
              ? Math.max(0, Math.round(lcp.startTime - responseStartMs))
              : null,
        lcpResourceTransferBytes: lcpRes ? lcpRes.transferSize : null,
        cls: Number((perf.cls || 0).toFixed(4)),
        longTaskCount: (perf.longTasks || []).length,
        longTaskMaxMs: (perf.longTasks || []).reduce((m, x) => Math.max(m, x.duration), 0),
      };
    });

    const telemetryBase = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    const travelPx = telemetryBase?.heroTravelPx || 4500;
    const isTouch = Boolean(cfg.touch);

    const scenarios = {};

    if (cfg.reducedMotion) {
      const initialLayout = await page.evaluate(() => {
        const heroSection = document.querySelector('section:has(img)');
        const h1Rect = document.querySelector('h1')?.getBoundingClientRect();
        const cta = heroSection?.querySelector('a[href="/services"]') || document.querySelector('section a[href="/services"]');
        const ctaRect = cta?.getBoundingClientRect();
        const heroImg = document.querySelector(
          'section img[src*="frame-0001"], section img[src*="poster-"], section img.hero-stage-media'
        );
        const heroImgReady = Boolean(
          heroImg && heroImg.complete && heroImg.naturalWidth > 0 && heroImg.getBoundingClientRect().height > 100
        );
        const h1InView = Boolean(
          h1Rect && h1Rect.top >= 0 && h1Rect.bottom <= window.innerHeight + 1 && h1Rect.height > 10
        );
        const ctaInView = Boolean(
          ctaRect && ctaRect.top >= 0 && ctaRect.bottom <= window.innerHeight + 1 && ctaRect.height > 10
        );
        return { heroImgReady, h1InView, ctaInView };
      });
      await scrollStep(page, 600, isTouch);
      await page.waitForTimeout(350);
      const staticCheck = await page.evaluate((init) => {
        const t = window.__TMR_HERO_TELEMETRY__?.() ?? {};
        const passed =
          (t.fetchStarted ?? 0) === 0 &&
          (t.drawSeq ?? 0) === 0 &&
          !t.atlasLoaded &&
          window.scrollY > 50 &&
          init.heroImgReady &&
          init.h1InView &&
          init.ctaInView;
        return {
          reducedMotionEnabled: true,
          fetchStarted: t.fetchStarted ?? 0,
          canvasTotalDraws: t.drawSeq ?? 0,
          atlasLoaded: Boolean(t.atlasLoaded),
          scrollYAfterSwipe: Math.round(window.scrollY),
          heroImgReady: init.heroImgReady,
          h1InView: init.h1InView,
          ctaInView: init.ctaInView,
          allStaticChecksPassed: passed,
        };
      }, initialLayout);
      if (!staticCheck.allStaticChecksPassed) {
        throw new Error(`Mobile reduced-motion static check failed: ${JSON.stringify(staticCheck)}`);
      }
      scenarios.reducedMotionStaticCheck = staticCheck;
    } else {
      // 1. Fast forward scrub across full hero travel
      scenarios.fastForward = await runMeasuredAction(page, {
        scenarioName: 'fast-forward',
        expectedDirection: 1,
        actionFn: async () => {
          const steps = 18;
          const dy = Math.ceil(travelPx / steps);
          for (let i = 0; i < steps; i++) {
            await scrollStep(page, dy, isTouch);
            await page.waitForTimeout(cfg.stepWaitMs ?? 45);
          }
        },
      });

      // 2. Fast reverse scrub back to frame 0
      scenarios.fastReverse = await runMeasuredAction(page, {
        scenarioName: 'fast-reverse',
        expectedDirection: -1,
        actionFn: async () => {
          const curY = await page.evaluate(() => window.scrollY);
          const steps = 18;
          const dy = -Math.ceil(curY / steps);
          for (let i = 0; i < steps; i++) {
            await scrollStep(page, dy, isTouch);
            await page.waitForTimeout(50);
          }
        },
      });

      if (cfg.extendedScenarios) {
        // Reset cleanly to 0 before slow + bursts + reversal + stop-and-resume checks
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(250);

        // 3. Slow continuous scroll (~0 -> ~45%)
        scenarios.slowForward = await runMeasuredAction(page, {
          scenarioName: 'slow-forward',
          expectedDirection: 1,
          actionFn: async () => {
            const span = Math.round(travelPx * 0.45);
            const steps = 15;
            const dy = Math.ceil(span / steps);
            for (let i = 0; i < steps; i++) {
              await scrollStep(page, dy, isTouch);
              await page.waitForTimeout(130);
            }
          },
        });

        // 4. Stop-and-resume (scroll -> 650ms intentional pause excluded from freeze hold -> resume)
        // Compute pause bounds directly in browser performance clock domain
        const pauseWindows = [];
        scenarios.stopAndResume = await runMeasuredAction(page, {
          scenarioName: 'stop-and-resume',
          expectedDirection: 1,
          pauseWindows,
          actionFn: async () => {
            for (let i = 0; i < 6; i++) {
              await scrollStep(page, Math.ceil(travelPx * 0.03), isTouch);
              await page.waitForTimeout(55);
            }
            const pauseStart = await page.evaluate(() =>
              Number((performance.now() - window.__ACTIVE_PROBE__.startPerf).toFixed(1))
            );
            await page.waitForTimeout(650);
            const pauseEnd = await page.evaluate(() =>
              Number((performance.now() - window.__ACTIVE_PROBE__.startPerf).toFixed(1))
            );
            pauseWindows.push({ startMs: pauseStart, endMs: pauseEnd });
            for (let i = 0; i < 6; i++) {
              await scrollStep(page, Math.ceil(travelPx * 0.03), isTouch);
              await page.waitForTimeout(55);
            }
          },
        });

        // 5. Multiple consecutive bursts + direction reversal (forward -> reverse -> forward)
        scenarios.burstsAndReversal = await runMeasuredAction(page, {
          scenarioName: 'bursts-and-reversal',
          expectedDirection: 0,
          actionFn: async () => {
            for (let b = 0; b < 3; b++) {
              const dir = b === 1 ? -1 : 1;
              for (let i = 0; i < 5; i++) {
                await scrollStep(page, dir * Math.ceil(travelPx * 0.045), isTouch);
                await page.waitForTimeout(35);
              }
              await page.waitForTimeout(120);
            }
          },
        });
      }
    }

    return {
      runName: cfg.name,
      viewport: cfg.viewport,
      dpr: cfg.dpr || 1,
      cpuThrottling: cfg.cpuRate || 1,
      networkProfile: cfg.network
        ? {
            name: cfg.networkName || 'custom-cdp',
            downloadBps: cfg.network.downloadThroughput,
            latencyMs: cfg.network.latency,
          }
        : { name: 'unthrottled-host', downloadBps: null, latencyMs: 0 },
      cacheConfig: cfg.warm ? 'warm' : cfg.cold ? 'cold (Network.setCacheDisabled: true)' : 'fresh-context',
      atlasHeaderCache,
      loadMetrics,
      scenarios,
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
    allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
  });

  console.log(`[Bench] Target: ${origin} (label=${opts.label}, reps=${opts.reps})`);
  const browser = await chromium.launch({ headless: true });
  const browserVersion = browser.version();

  const runs = {
    desktopCold: [],
    desktopWarm: null,
    desktopExtended: null,
    mobileSlow4G: [],
    mobileMidTier: null,
    mobileReducedMotion: null,
  };

  try {
    const want = (key) => opts.profiles === 'all' || opts.profiles.split(',').includes(key);

    if (want('desktopCold')) {
      const remoteOrigin = !isLoopbackHost(new URL(origin).hostname);
      for (let i = 1; i <= opts.reps; i++) {
        if (i > 1 && remoteOrigin) {
          await new Promise((r) => setTimeout(r, 1500));
        }
        console.log(`[Bench] Desktop Cold rep ${i}/${opts.reps}...`);
        runs.desktopCold.push(
          await runProfile(browser, origin, {
            name: `desktop-cold-${i}`,
            viewport: { width: 1440, height: 900 },
            dpr: 1,
            cold: true,
            extendedScenarios: true,
          })
        );
      }
    }

    if (want('desktopWarm')) {
      console.log('[Bench] Desktop Warm + Extended scenarios...');
      runs.desktopWarm = await runProfile(browser, origin, {
        name: 'desktop-warm',
        viewport: { width: 1440, height: 900 },
        dpr: 1,
        warm: true,
        extendedScenarios: true,
      });
    }

    if (want('desktopExtended')) {
      console.log('[Bench] Desktop Cold Extended scenarios (slow, bursts+reversal, stop-and-resume)...');
      runs.desktopExtended = await runProfile(browser, origin, {
        name: 'desktop-cold-extended',
        viewport: { width: 1440, height: 900 },
        dpr: 1,
        cold: true,
        extendedScenarios: true,
      });
    }

    if (want('mobileSlow4G')) {
      const mobileNetwork = {
        offline: false,
        downloadThroughput: (1.6 * 1024 * 1024) / 8,
        uploadThroughput: (750 * 1024) / 8,
        latency: 150,
      };
      for (let i = 1; i <= opts.reps; i++) {
        console.log(`[Bench] Mobile Slow 4G + 4x CPU rep ${i}/${opts.reps}...`);
        runs.mobileSlow4G.push(
          await runProfile(browser, origin, {
            name: `mobile-slow4g-4x-${i}`,
            viewport: { width: 390, height: 844 },
            dpr: 2,
            mobile: true,
            touch: true,
            cpuRate: 4,
            cold: true,
            networkName: 'CDP-Slow-4G (1.6Mbps/150ms)',
            network: mobileNetwork,
            stepWaitMs: 65,
            extendedScenarios: true,
          })
        );
      }
    }

    if (want('mobileMidTier')) {
      console.log('[Bench] Mobile Mid-Tier (4.5Mbps/70ms, 4x CPU)...');
      runs.mobileMidTier = await runProfile(browser, origin, {
        name: 'mobile-midtier',
        viewport: { width: 390, height: 844 },
        dpr: 2,
        mobile: true,
        touch: true,
        cpuRate: 4,
        cold: true,
        networkName: 'CDP-MidTier (4.5Mbps/70ms)',
        network: {
          offline: false,
          downloadThroughput: (4.5 * 1024 * 1024) / 8,
          uploadThroughput: (1.5 * 1024 * 1024) / 8,
          latency: 70,
        },
        stepWaitMs: 50,
      });
    }

    if (want('mobileReducedMotion')) {
      console.log('[Bench] Mobile Reduced Motion...');
      runs.mobileReducedMotion = await runProfile(browser, origin, {
        name: 'mobile-reduced-motion',
        viewport: { width: 390, height: 844 },
        dpr: 2,
        mobile: true,
        touch: true,
        cold: true,
        reducedMotion: true,
      });
    }
  } finally {
    await browser.close();
  }

  const aggScenario = (arr, name) => {
    const items = arr.map((r) => r.scenarios?.[name]).filter(Boolean);
    if (!items.length) return null;
    return {
      runCount: items.length,
      browserRafFps: numStats(items.map((s) => s.browserRafFps)),
      uniqueDisplayedFrames: numStats(items.map((s) => s.uniqueDisplayedFrames)),
      uniqueFrameRatePerSec: numStats(items.map((s) => s.uniqueFrameRatePerSec)),
      indexAdvanceRatePerSec: numStats(items.map((s) => s.indexAdvanceRatePerSec)),
      qualityRefinementCount: numStats(items.map((s) => s.qualityRefinementCount)),
      holdP50Ms: numStats(items.map((s) => s.holdP50Ms)),
      holdP95Ms: numStats(items.map((s) => s.holdP95Ms)),
      holdP99Ms: numStats(items.map((s) => s.holdP99Ms)),
      holdMaxMs: numStats(items.map((s) => s.holdMaxMs)),
      highResConvergeHoldMaxMs: numStats(items.map((s) => s.highResConvergeHoldMaxMs)),
      exactConvergenceDurationMs: numStats(items.map((s) => s.exactConvergenceDurationMs)),
      exactHighResDrawPct: numStats(items.map((s) => s.exactHighResDrawPct)),
      atlasFallbackDrawPct: numStats(items.map((s) => s.atlasFallbackDrawPct)),
      maxDisplayedJump: numStats(items.map((s) => s.maxDisplayedJump)),
      abortedCount: numStats(items.map((s) => s.abortedCount)),
      retryCount: numStats(items.map((s) => s.retryCount)),
      allIndexConverged: items.every((s) => Boolean(s.indexConverged)),
      allExactHighResConverged: items.every((s) => Boolean(s.exactHighResConverged)),
      allConverged: items.every((s) => Boolean(s.finalConverged)),
      allSettled: items.every((s) => Boolean(s.settled)),
      allDirectionallyCorrect: items.every((s) => s.directionalCorrectness !== false),
    };
  };

  const aggGroup = (arr) => {
    if (!arr.length) return null;
    const scenarioNames = ['fastForward', 'fastReverse', 'slowForward', 'stopAndResume', 'burstsAndReversal'];
    const group = {
      lcpMs: numStats(arr.map((r) => r.loadMetrics.lcpMs)),
      renderDelayMs: numStats(arr.map((r) => r.loadMetrics.renderDelayMs)),
      ttfbMs: numStats(arr.map((r) => r.loadMetrics.ttfbMs)),
    };
    for (const sc of scenarioNames) {
      const agg = aggScenario(arr, sc);
      if (agg) group[sc] = agg;
    }
    return group;
  };

  const collectGateFailures = () => {
    const functionalFailures = [];
    const qualityFailures = [];
    let scenarioRecordCount = 0;

    const inspectRun = (profileLabel, run) => {
      if (!run?.scenarios) return;
      for (const [scName, s] of Object.entries(run.scenarios)) {
        if (!s) continue;
        scenarioRecordCount += 1;
        if (scName === 'reducedMotion' || scName === 'reducedMotionStaticCheck') {
          if (!(s.allStaticChecksPassed ?? s.passed)) {
            functionalFailures.push(`${profileLabel}.${scName}: allStaticChecksPassed=false`);
          }
          continue;
        }
        if (!s.indexConverged) {
          functionalFailures.push(
            `${profileLabel}.${scName}: indexConverged=false (tgt=${s.finalTargetFrame}, disp=${s.finalDisplayedFrame})`
          );
        }
        if (!s.exactHighResConverged) {
          functionalFailures.push(
            `${profileLabel}.${scName}: exactHighResConverged=false (tgt=${s.finalTargetFrame}, disp=${s.finalDisplayedFrame}, atlas=${s.finalDisplayedIsAtlas}, hit=${s.finalExactCacheHit})`
          );
        }
        if (s.directionalCorrectness === false) {
          functionalFailures.push(`${profileLabel}.${scName}: directionalCorrectness=false (inversions=${s.dirInversions})`);
        }
        const isSlowProfile = profileLabel.includes('mobile-slow4g');
        const maxHoldCeilingMs = isSlowProfile ? 5000 : 2500;
        if (typeof s.highResConvergeHoldMaxMs === 'number' && s.highResConvergeHoldMaxMs > maxHoldCeilingMs) {
          qualityFailures.push(
            `${profileLabel}.${scName}: highResConvergeHoldMaxMs=${s.highResConvergeHoldMaxMs} > ${maxHoldCeilingMs}`
          );
        }
        if (!isSlowProfile && !s.settled) {
          qualityFailures.push(`${profileLabel}.${scName}: settled=false on unconstrained profile`);
        }
      }
    };
    for (const r of runs.desktopCold) inspectRun(r.runName || 'desktopCold', r);
    if (runs.desktopWarm) inspectRun(runs.desktopWarm.runName || 'desktopWarm', runs.desktopWarm);
    if (runs.desktopExtended) inspectRun(runs.desktopExtended.runName || 'desktopExtended', runs.desktopExtended);
    for (const r of runs.mobileSlow4G) inspectRun(r.runName || 'mobileSlow4G', r);
    if (runs.mobileMidTier) inspectRun(runs.mobileMidTier.runName || 'mobileMidTier', runs.mobileMidTier);
    if (runs.mobileReducedMotion) inspectRun(runs.mobileReducedMotion.runName || 'mobileReducedMotion', runs.mobileReducedMotion);

    const expectedFullCount = opts.profiles === 'all' && opts.reps === 3 ? 43 : null;
    if (expectedFullCount !== null && scenarioRecordCount !== expectedFullCount) {
      functionalFailures.push(`expected ${expectedFullCount} hero scenario records, recorded ${scenarioRecordCount}`);
    }

    return {
      scenarioRecordCount,
      functionalFailures,
      qualityFailures,
      allFailures: [...functionalFailures, ...qualityFailures],
    };
  };

  const gateAudit = collectGateFailures();
  const gateFailures = gateAudit.allFailures;

  const summary = {
    schemaVersion: 3,
    methodologyVersion: 'phase2-corrections-v3',
    label: opts.label,
    gitCommit: opts.commit,
    deploymentId: opts.deploymentId,
    baseOrigin: origin,
    capturedAt: new Date().toISOString(),
    environment: {
      browser: `Chromium ${browserVersion}`,
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      node: process.version,
    },
    metricDefinitions: {
      browserRafFps: 'Compositor requestAnimationFrame ticks per second during active scroll + settle (NOT cinematic frame cadence).',
      uniqueDisplayedFrames: 'Distinct source frame indices rendered during an action (initial + frame-advance events; excludes refinement draws of the same index).',
      uniqueFrameRatePerSec: 'Unique source frame indices rendered divided by active scroll/catch-up duration in seconds.',
      indexAdvanceRatePerSec: 'Displayed frame-index advance events per active second.',
      qualityRefinementCount: 'Canvas draws replacing atlas/coarse fallback with an exact high-res frame at the SAME frame index.',
      holdP50_P95_P99_MaxMs: 'Duration a displayed frame remained unchanged ONLY while displayedFrame !== targetFrame; intentional pauses and initial settle before input are excluded.',
      highResConvergeHoldMaxMs: 'Maximum duration awaiting exact high-resolution convergence (displayedFrame !== targetFrame OR displayedIsAtlas === true), excluding intentional pauses.',
      exactHighResConverged: 'Boolean: finalDisplayedFrame === finalTargetFrame AND finalDisplayedIsAtlas === false AND finalExactCacheHit === true.',
      exactConvergenceDurationMs: 'Elapsed milliseconds from end of scroll input until exact high-res target stabilized on canvas.',
      neighborRequestsDrained: 'Boolean: both inFlightRequestCount === 0 and queuedCount === 0 at settle end.',
      estimatedDecodedRgbaBytes: 'Software estimate sum(width * height * 4) of decoded cache entries (NOT measured hardware GPU VRAM).',
      lcpMs: 'Chrome PerformanceObserver largest-contentful-paint finalized before scroll probes via pointer interaction.',
    },
    knownLimitations: [
      'Lab synthetic emulation only (no CrUX / RUM field INP or field Core Web Vitals claimed).',
      'No physical Android device attached over ADB in this Windows environment; mobile timings reflect Chromium mobile + CDP CPU/network throttling.',
      'CDP Slow-4G emulation applies raw latency=150ms without Chrome DevTools Lighthouse (~3.75x RTT) multiplier; official Google Lighthouse scores and metrics are recorded in dedicated Lighthouse artifacts.',
    ],
    scenarioRecordCount: gateAudit.scenarioRecordCount,
    functionalGatePassed: gateAudit.functionalFailures.length === 0,
    functionalGateFailures: gateAudit.functionalFailures,
    qualityGatePassed: gateAudit.qualityFailures.length === 0,
    qualityGateFailures: gateAudit.qualityFailures,
    gatePassed: gateFailures.length === 0,
    gateFailures,
    aggregates: {
      desktopCold: aggGroup(runs.desktopCold),
      mobileSlow4G: aggGroup(runs.mobileSlow4G),
    },
    runs,
  };

  const outAbs = path.resolve(process.cwd(), opts.out);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, redactSecrets(`${JSON.stringify(summary, null, 2)}\n`, getEnvPreviewSecrets()), 'utf8');
  console.log(`[Bench] Sanitized summary saved to ${opts.out}`);
  if (summary.aggregates.desktopCold) {
    console.log('[Bench] Desktop Cold Summary:', JSON.stringify(summary.aggregates.desktopCold));
  }
  if (summary.aggregates.mobileSlow4G) {
    console.log('[Bench] Mobile Slow 4G Summary:', JSON.stringify(summary.aggregates.mobileSlow4G));
  }
  if (gateFailures.length > 0 && !opts.allowFailDiagnostic) {
    throw new Error(`Hero convergence/quality gate failed (${gateFailures.length}):\n - ${gateFailures.join('\n - ')}`);
  }
}

main().catch((err) => {
  console.error('[Bench FAILED]', redactSecrets(err?.message || err, getEnvPreviewSecrets()));
  process.exit(1);
});
