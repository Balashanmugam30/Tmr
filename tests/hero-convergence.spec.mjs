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
const REPORT_OUT = process.env.HERO_CONVERGENCE_OUT || '';

const MOBILE_SLOW_4G = {
  offline: false,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
  latency: 150,
};

async function waitForExactConvergence(page, maxWaitMs = 6500) {
  const start = Date.now();
  let convergedAtMs = null;
  let last = null;
  let prevScrollY = null;
  let prevTarget = null;
  let stableMotionCount = 0;
  while (Date.now() - start < maxWaitMs) {
    last = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    if (last) {
      if (prevScrollY === last.scrollY && prevTarget === last.targetFrame) {
        stableMotionCount += 1;
      } else {
        stableMotionCount = 0;
      }
      prevScrollY = last.scrollY;
      prevTarget = last.targetFrame;

      if (
        stableMotionCount >= 2 &&
        last.displayedFrame === last.targetFrame &&
        !last.displayedIsAtlas &&
        last.exactCacheHit
      ) {
        if (convergedAtMs === null) convergedAtMs = Date.now() - start;
        return { converged: true, convergenceMs: convergedAtMs, telemetry: last };
      }
    }
    await page.waitForTimeout(120);
  }
  return { converged: false, convergenceMs: null, telemetry: last };
}

async function runDesktopInvariants(browser) {
  console.log('[Hero-Conv] 1. Desktop cold idle preload cap (P2-V10), 60-frame atlas upgrade (P2-V04), & zero idle redraws...');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  try {
    await authenticatePreviewContext(ctx, TARGET_ORIGIN, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      inspectVercelDeployment: IS_REMOTE_TARGET,
    });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

    const preScrollFrameUrls = [];
    page.on('request', (req) => {
      if (/\/hero-sequence(?:-mobile)?\/frame-\d+\.webp/i.test(req.url())) {
        preScrollFrameUrls.push(req.url());
      }
    });

    await page.goto(`${TARGET_ORIGIN}/?heroDebug=1`, { waitUntil: 'load', timeout: 45000 });
    await page.waitForSelector('h1', { state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => typeof window.__TMR_HERO_TELEMETRY__ === 'function', undefined, { timeout: 15000 });
    await page.waitForTimeout(950);

    const idleStats = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    assert.ok(idleStats, 'Hero telemetry missing on Desktop');
    const preScrollFrameCount = preScrollFrameUrls.length;
    assert.ok(
      preScrollFrameCount <= 6,
      `Idle desktop scrollY=0 preloaded too many full frames (${preScrollFrameCount}: ${preScrollFrameUrls.slice(0, 8).join(', ')})`
    );
    assert.equal(idleStats.atlasLoaded, true, 'Desktop cold idle must confirm 60-frame atlas loaded');
    assert.ok(
      String(idleStats.atlasUrl || '').includes('hero-fallback-atlas-60'),
      `Expected Desktop direct 60-frame atlas, got ${idleStats.atlasUrl}`
    );

    // Scroll into mid hero, wait exact convergence, and verify drawSeq does NOT churn while idle
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(250);
    const settledMid = await waitForExactConvergence(page, 4500);
    assert.equal(settledMid.converged, true, `Desktop mid-hero did not converge: ${JSON.stringify(settledMid.telemetry)}`);
    const drawBeforePause = settledMid.telemetry.drawSeq;
    await page.waitForTimeout(800);
    const afterIdlePause = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__?.() ?? null);
    assert.equal(
      afterIdlePause.drawSeq,
      drawBeforePause,
      `Idle converged hero emitted spurious canvas redraws (${drawBeforePause} -> ${afterIdlePause.drawSeq})`
    );

    return {
      preScrollFrameRequests: preScrollFrameCount,
      atlasUrl: idleStats.atlasUrl,
      idleDrawDelta: afterIdlePause.drawSeq - drawBeforePause,
      midConvergeMs: settledMid.convergenceMs,
    };
  } finally {
    await ctx.close();
  }
}

async function runMobileSlow4GScenarios(browser) {
  console.log('[Hero-Conv] 2. Mobile Slow 4G + 4x CPU (P2-V01/P2-V02/P2-V05): slow scroll, stop-resume, multi-pause, small increments, reversal, mid-flight override, endpoints...');
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  try {
    await authenticatePreviewContext(ctx, TARGET_ORIGIN, {
      allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1',
      inspectVercelDeployment: IS_REMOTE_TARGET,
    });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', MOBILE_SLOW_4G);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    await page.goto(`${TARGET_ORIGIN}/?heroDebug=1`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('h1', { state: 'visible', timeout: 25000 });
    await page.waitForFunction(() => typeof window.__TMR_HERO_TELEMETRY__ === 'function', undefined, { timeout: 25000 });
    await page.waitForTimeout(1100);

    const base = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__());
    const travel = base.heroTravelPx || 2000;
    const scenarioResults = {};

    // A. Slow continuous forward scroll (0 -> ~45%)
    for (let i = 0; i < 16; i++) {
      await page.evaluate((dy) => window.scrollBy(0, dy), (travel * 0.45) / 16);
      await page.waitForTimeout(120);
    }
    const slowFwd = await waitForExactConvergence(page, 6500);
    assert.equal(slowFwd.converged, true, `Mobile Slow 4G slowForward failed convergence: ${JSON.stringify(slowFwd.telemetry)}`);
    scenarioResults.slowForward = {
      converged: slowFwd.converged,
      convergenceMs: slowFwd.convergenceMs,
      target: slowFwd.telemetry.targetFrame,
      displayed: slowFwd.telemetry.displayedFrame,
    };

    // B. Stop, settle, and resume forward (~45% -> ~72%)
    await page.waitForTimeout(700);
    for (let i = 0; i < 6; i++) {
      await page.evaluate((dy) => window.scrollBy(0, dy), (travel * 0.27) / 6);
      await page.waitForTimeout(140);
    }
    const stopResume = await waitForExactConvergence(page, 6500);
    assert.equal(stopResume.converged, true, `Mobile Slow 4G stopAndResume failed convergence: ${JSON.stringify(stopResume.telemetry)}`);
    scenarioResults.stopAndResume = {
      converged: stopResume.converged,
      convergenceMs: stopResume.convergenceMs,
      target: stopResume.telemetry.targetFrame,
      displayed: stopResume.telemetry.displayedFrame,
    };

    // C. Multiple pauses + small incremental steps (~72% -> ~85%)
    for (let p = 0; p < 3; p++) {
      await page.evaluate((dy) => window.scrollBy(0, dy), 36);
      await page.waitForTimeout(120);
      await page.evaluate((dy) => window.scrollBy(0, dy), 28);
      const pauseSettle = await waitForExactConvergence(page, 5500);
      assert.equal(pauseSettle.converged, true, `Multi-pause step ${p} did not converge: ${JSON.stringify(pauseSettle.telemetry)}`);
    }
    scenarioResults.multiPauseAndSmallSteps = { converged: true };

    // D. End of sequence (959) settle + reverse mid-flight target change + return to 0
    await page.evaluate((y) => window.scrollTo(0, y), travel + 40);
    const endSettle = await waitForExactConvergence(page, 6500);
    assert.equal(endSettle.converged, true, `End frame 959 did not converge: ${JSON.stringify(endSettle.telemetry)}`);
    assert.equal(endSettle.telemetry.displayedFrame, 959);

    // Mid-flight rapid target override (jump reverse -> interrupt immediately with new target)
    await page.evaluate((dy) => window.scrollBy(0, dy), -(travel * 0.35));
    await page.waitForTimeout(160);
    await page.evaluate((dy) => window.scrollBy(0, dy), -(travel * 0.25));
    await page.waitForTimeout(140);
    await page.evaluate((dy) => window.scrollBy(0, dy), travel * 0.14);
    const midFlight = await waitForExactConvergence(page, 6500);
    assert.equal(midFlight.converged, true, `Mid-flight override did not converge: ${JSON.stringify(midFlight.telemetry)}`);

    // Return to frame 0
    await page.evaluate(() => window.scrollTo(0, 0));
    const revZero = await waitForExactConvergence(page, 6500);
    assert.equal(revZero.converged, true, `Reverse to frame 0 did not converge: ${JSON.stringify(revZero.telemetry)}`);
    assert.equal(revZero.telemetry.displayedFrame, 0);

    // Wait briefly and check mobile non-SaveData Slow-4G upgraded cleanly to 60-frame atlas when idle headroom appeared
    let finalTel = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__());
    for (let w = 0; w < 12; w++) {
      if (finalTel.atlasLoaded && String(finalTel.atlasUrl || '').includes('hero-fallback-atlas-60')) break;
      await page.waitForTimeout(250);
      finalTel = await page.evaluate(() => window.__TMR_HERO_TELEMETRY__());
    }
    assert.equal(finalTel.atlasLoaded, true, 'Mobile Slow-4G must have an active loaded fallback atlas');
    assert.ok(
      String(finalTel.atlasUrl || '').includes('hero-fallback-atlas-60'),
      `Expected mobile non-SaveData to upgrade cleanly to 60-frame atlas, got ${finalTel.atlasUrl}`
    );
    scenarioResults.endToEndZero = {
      converged: true,
      finalAtlasUrl: finalTel.atlasUrl,
      abortedCount: finalTel.abortedCount,
      retryCount: finalTel.retryCount,
    };

    return scenarioResults;
  } finally {
    await ctx.close();
  }
}

async function main() {
  const startedAt = Date.now();
  const browser = await chromium.launch({ headless: true });
  try {
    const desktop = await runDesktopInvariants(browser);
    const mobileSlow4G = await runMobileSlow4GScenarios(browser);
    const report = {
      origin: TARGET_ORIGIN,
      passedAt: new Date().toISOString(),
      durationSec: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      desktop,
      mobileSlow4G,
    };
    if (REPORT_OUT) {
      const outPath = path.resolve(process.cwd(), REPORT_OUT);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, redactSecrets(JSON.stringify(report, null, 2), getEnvPreviewSecrets()));
    }
    console.log(`[Hero-Conv] ALL HERO CONVERGENCE REGRESSION TESTS PASSED in ${report.durationSec}s`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(redactSecrets(err?.stack || String(err), getEnvPreviewSecrets()));
  process.exit(1);
});
