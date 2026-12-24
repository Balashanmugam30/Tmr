import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

// Compile TypeScript heroEngine module into a temporary ESM file for Node test runner execution
const sourcePath = path.resolve(process.cwd(), 'src/sections/home/heroEngine.ts');
const compiled = esbuild.buildSync({
  entryPoints: [sourcePath],
  bundle: false,
  format: 'esm',
  target: 'es2020',
  write: false,
});

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmr-hero-unit-'));
const tempModulePath = path.join(tempDir, 'heroEngine.mjs');
fs.writeFileSync(tempModulePath, compiled.outputFiles[0].text, 'utf8');

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const engine = await import(`file://${tempModulePath.replace(/\\/g, '/')}`);

function withMockBrowserEnv(
  mockWin,
  mockNav,
  fn
) {
  const prevWindow = globalThis.window;
  const prevNavigator = globalThis.navigator;
  Object.defineProperty(globalThis, 'window', {
    value: mockWin,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'navigator', {
    value: mockNav,
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
    }
    if (prevNavigator === undefined) {
      delete globalThis.navigator;
    } else {
      Object.defineProperty(globalThis, 'navigator', {
        value: prevNavigator,
        configurable: true,
        writable: true,
      });
    }
  }
}

test('constants and frame URL mapping cover exact 0..959 range', () => {
  assert.equal(engine.TOTAL_FRAMES, 960);
  assert.equal(engine.LAST_FRAME_INDEX, 959);
  assert.equal(engine.getFrameUrl(-5, false), '/hero-sequence/frame-0001.webp');
  assert.equal(engine.getFrameUrl(0, false), '/hero-sequence/frame-0001.webp');
  assert.equal(engine.getFrameUrl(959, false), '/hero-sequence/frame-0960.webp');
  assert.equal(engine.getFrameUrl(1400, true), '/hero-sequence-mobile/frame-0960.webp');
  assert.equal(engine.getFrameUrl(41, true), '/hero-sequence-mobile/frame-0042.webp');
});

test('fallback atlas metadata and RGBA byte budget stay deterministic', () => {
  assert.equal(engine.FALLBACK_ATLAS_COUNT, 60);
  assert.equal(engine.FALLBACK_ATLAS_COLS * engine.FALLBACK_ATLAS_ROWS, 60);
  assert.equal(engine.FALLBACK_ATLAS_BYTES_RGBA, 1536 * 1440 * 4);
  assert.equal(engine.FALLBACK_ATLAS_FRAME_INDICES.length, 60);
  assert.equal(engine.FALLBACK_ATLAS_FRAME_INDICES[0], 0);
  assert.equal(engine.FALLBACK_ATLAS_FRAME_INDICES[59], 959);
  for (let i = 1; i < engine.FALLBACK_ATLAS_FRAME_INDICES.length; i++) {
    assert.ok(
      engine.FALLBACK_ATLAS_FRAME_INDICES[i] > engine.FALLBACK_ATLAS_FRAME_INDICES[i - 1],
      `atlas index ${i} must strictly increase`
    );
  }
});

test('estimateFrameByteSize guards degenerate dimensions', () => {
  assert.equal(engine.estimateFrameByteSize(1920, 1080), 1920 * 1080 * 4);
  assert.equal(engine.estimateFrameByteSize(960, 540), 960 * 540 * 4);
  assert.equal(engine.estimateFrameByteSize(0, -10), 4);
});

test('getMobileFocalX & computeHeroCanvasRect render full-bleed cover framing with centered vehicle focal point', () => {
  assert.equal(engine.getMobileFocalX(-20), 0.48);
  assert.equal(engine.getMobileFocalX(760), 0.55);
  assert.equal(engine.getMobileFocalX(959), 0.5);

  const portrait = engine.computeHeroCanvasRect({
    canvasW: 390,
    canvasH: 844,
    mediaW: 960,
    mediaH: 540,
    isPortraitMobile: true,
    focalX: 0.43,
  });
  assert.ok(portrait.drawHeight === 844, 'full-bleed cover fills exact viewport height');
  assert.ok(portrait.drawWidth > 1490, 'full-bleed cover maintains native 16:9 width across 844px height');
  assert.equal(portrait.offsetY, 0, 'H05: portrait letterbox top/bottom bars are eliminated');
  assert.ok(portrait.offsetX < 0 && Math.abs(portrait.offsetX) < portrait.drawWidth);

  const desktopWide = engine.computeHeroCanvasRect({
    canvasW: 1920,
    canvasH: 900,
    mediaW: 1920,
    mediaH: 1080,
    isPortraitMobile: false,
    focalX: 0.5,
  });
  assert.equal(desktopWide.drawWidth, 1920);
  assert.equal(desktopWide.offsetX, 0);
  assert.ok(desktopWide.offsetY < 0);
});

test('detectHeroProfile classifies tiers by H02 budgets and decouples slow-network from mobile downscale', () => {
  const ssrProfile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  assert.equal(ssrProfile.tierName, 'standard-desktop');

  const slowNetDesktop = withMockBrowserEnv(
    { innerWidth: 1440 },
    { deviceMemory: 8, hardwareConcurrency: 8, connection: { effectiveType: '3g', saveData: false } },
    () => engine.detectHeroProfile()
  );
  assert.equal(slowNetDesktop.isSlowNetwork, true);
  assert.equal(slowNetDesktop.useMobileFrames, false, 'H04: slow desktop network never downscales to mobile 960x540 frames');
  assert.equal(slowNetDesktop.concurrency, 3);
  assert.ok(slowNetDesktop.maxCacheBytes >= 96 * 1024 * 1024);

  const lowMemMobile = withMockBrowserEnv(
    { innerWidth: 390 },
    { deviceMemory: 2, hardwareConcurrency: 4, connection: { effectiveType: '4g', saveData: false } },
    () => engine.detectHeroProfile()
  );
  assert.equal(lowMemMobile.tierName, 'low-memory-mobile');
  assert.equal(lowMemMobile.maxCacheSize, 48);
  assert.equal(lowMemMobile.maxCacheBytes, 64 * 1024 * 1024);

  const stdMobile = withMockBrowserEnv(
    { innerWidth: 390 },
    { deviceMemory: 6, hardwareConcurrency: 6, connection: { effectiveType: '4g', saveData: false } },
    () => engine.detectHeroProfile()
  );
  assert.equal(stdMobile.tierName, 'standard-mobile');
  assert.equal(stdMobile.maxCacheSize, 72);
  assert.equal(stdMobile.maxCacheBytes, 128 * 1024 * 1024);

  const highDesktop = withMockBrowserEnv(
    { innerWidth: 1440 },
    { deviceMemory: 16, hardwareConcurrency: 12, connection: { effectiveType: '4g', saveData: false } },
    () => engine.detectHeroProfile()
  );
  assert.equal(highDesktop.tierName, 'high-desktop');
  assert.equal(highDesktop.maxCacheSize, 120);
  assert.equal(highDesktop.maxCacheBytes, 512 * 1024 * 1024);
});

test('adaptProfileForRuntime dials back windows and concurrency under slow load/decode', () => {
  const base = withMockBrowserEnv(
    { innerWidth: 1440 },
    { deviceMemory: 16, hardwareConcurrency: 12, connection: { effectiveType: '4g' } },
    () => engine.detectHeroProfile()
  );
  const fast = engine.adaptProfileForRuntime(base, { ewmaLoadMs: 120, avgDecodeMs: 20 });
  assert.equal(fast.constrained, false);
  assert.equal(fast.concurrency, base.concurrency);

  const moderate = engine.adaptProfileForRuntime(base, { ewmaLoadMs: 500, avgDecodeMs: 50 });
  assert.equal(moderate.constrained, true);
  assert.ok(moderate.concurrency < base.concurrency && moderate.concurrency <= 7);

  const severe = engine.adaptProfileForRuntime(base, { ewmaLoadMs: 900, avgDecodeMs: 220 });
  assert.equal(severe.constrained, true);
  assert.ok(severe.concurrency <= 3);
  assert.ok(severe.forwardWindow < base.forwardWindow);
  assert.ok(severe.reverseWindow < base.reverseWindow);

  // H04 adaptive EWMA 0.2 hysteresis: requires >= minSamples & 3 unhealthy windows to step down, 5 healthy to recover
  let st = engine.createAdaptiveRuntimeState(base);
  const t0 = st.lastEvaluatedAt;
  for (let i = 0; i < 8; i++) {
    st = engine.recordAdaptiveRuntimeSample(st, { networkMs: 950, decodeMs: 220, now: t0 + 1100 + i * 25 }, base);
  }
  assert.equal(st.tierChanges, 0, 'single evaluation window must not step down concurrency prematurely');
  assert.equal(st.concurrency, base.concurrency);
  st = engine.recordAdaptiveRuntimeSample(st, { networkMs: 950, decodeMs: 220, now: t0 + 2300 }, base);
  assert.equal(st.tierChanges, 0);
  st = engine.recordAdaptiveRuntimeSample(st, { networkMs: 950, decodeMs: 220, now: t0 + 3400 }, base);
  assert.equal(st.tierChanges, 1, '3 unhealthy windows step concurrency down once');
  assert.equal(st.concurrency, base.concurrency - 1);
  assert.equal(st.constrained, true);
  const stepDownWins = engine.getAdaptiveWindows(base, st);
  assert.ok(stepDownWins.forwardWindow < base.forwardWindow);
});

test('computeHeroGeometry derives bounded travel, hold and sequenceEnd from DOM overlap', () => {
  const desktop = engine.computeHeroGeometry({
    containerTop: 0,
    containerHeight: 8550,
    viewportHeight: 900,
    manifestoOverlapPx: 900,
    canvasCssWidth: 1440,
    canvasCssHeight: 900,
    dpr: 1.5,
  });
  assert.equal(desktop.totalScrollSpan, 7650);
  assert.equal(desktop.exitHoldPx, 900);
  assert.equal(desktop.heroTravelPx, 6750);
  assert.ok(Math.abs(desktop.sequenceEnd - 6750 / 7650) < 1e-6);

  const degenerate = engine.computeHeroGeometry({
    containerTop: 0,
    containerHeight: 500,
    viewportHeight: 900,
    manifestoOverlapPx: 0,
    canvasCssWidth: 390,
    canvasCssHeight: 844,
    dpr: 1,
  });
  assert.ok(degenerate.sequenceEnd >= 0.5 && degenerate.sequenceEnd <= 0.96);
  assert.ok(degenerate.heroTravelPx >= 1);
});

test('buildKeyframePlan orders endpoints first and midpoint-bisects remaining frames', () => {
  const plan = engine.buildKeyframePlan(32);
  assert.equal(plan.sorted[0], 0);
  assert.equal(plan.sorted[plan.sorted.length - 1], 959);
  assert.equal(plan.bisected[0], 0);
  assert.equal(plan.bisected[1], 959);
  assert.equal(new Set(plan.bisected).size, plan.sorted.length);
});

test('adaptive stride & velocity lead scale smoothly with scroll rate and clear on settle', () => {
  const ssrProfile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const tp = engine.estimateThroughputFramesPerSec(ssrProfile, 250);
  assert.equal(tp, 24);
  assert.equal(engine.computeAdaptiveStride(10, tp), 1);
  assert.equal(engine.computeAdaptiveStride(40, tp), 2);
  assert.equal(engine.computeAdaptiveStride(80, tp), 4);
  assert.equal(engine.computeAdaptiveStride(220, tp), 8);

  const leadMoving = engine.computeVelocityLeadFrames({
    velocityFramesPerSec: 80,
    ewmaLoadMs: 300,
    stride: 2,
    isSettling: false,
  });
  assert.ok(leadMoving >= 2 && leadMoving <= 18);

  const leadSettled = engine.computeVelocityLeadFrames({
    velocityFramesPerSec: 80,
    ewmaLoadMs: 300,
    stride: 2,
    isSettling: true,
  });
  assert.equal(leadSettled, 0);
});

test('updatePriorityQueue & pickNextQueuedJob respect target priority, retry rules, and atlas suppression of keyframes', () => {
  const profile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const plan = engine.buildKeyframePlan(profile.keyframeStride);
  const queueMap = new Map();

  engine.updatePriorityQueue({
    queueMap,
    target: 200,
    direction: 1,
    stride: 1,
    profile,
    keyframePlan: plan,
    cacheHas: () => false,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: false, // Atlas loaded => skip individual keyframe spam
    isSettling: true,
    allowDenseRefinement: true,
  });

  const hasKeyframeJobs = [...queueMap.values()].some((j) => j.role === 'keyframe');
  assert.equal(hasKeyframeJobs, false);

  const next = engine.pickNextQueuedJob({
    queueMap,
    inFlight: [],
    target: 200,
    allowKeyframesNow: false,
    canRetry: () => true,
  });
  assert.equal(next?.index, 200);
  assert.equal(next?.role, 'target');

  // If keyframes ARE included (no atlas), and target is cached, urgent runway beats keyframes inside 4 frames
  queueMap.clear();
  engine.updatePriorityQueue({
    queueMap,
    target: 200,
    direction: 1,
    stride: 1,
    profile,
    keyframePlan: plan,
    cacheHas: (idx) => idx === 200,
    inFlightHas: () => false,
    canRetry: (idx) => idx !== 202,
    isRetryExhausted: (idx) => idx === 203,
    includeKeyframes: true,
    isSettling: true,
    allowDenseRefinement: false,
  });
  assert.equal(queueMap.has(202), false);
  assert.equal(queueMap.has(203), false);
  const nextRunway = engine.pickNextQueuedJob({
    queueMap,
    inFlight: [],
    target: 200,
    allowKeyframesNow: true,
    canRetry: () => true,
  });
  assert.equal(nextRunway?.index, 201);
});

test('selectRequestsToCancel protects active decodes, frame 0, keyframes, and minProtectMs window', () => {
  const profile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const cancel = engine.selectRequestsToCancel({
    inFlight: [
      { index: 0, role: 'target', state: 'FETCHING', startedAt: 0, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: true },
      { index: 120, role: 'runway', state: 'DECODING', startedAt: 0, responseReceivedAt: 500, timeoutMs: 4000, isKeyframe: false },
      { index: 130, role: 'keyframe', state: 'FETCHING', startedAt: 0, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: true },
      { index: 40, role: 'runway', state: 'FETCHING', startedAt: 100, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
      { index: 60, role: 'runway', state: 'FETCHING', startedAt: 1850, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
      { index: 799, role: 'runway', state: 'FETCHING', startedAt: 200, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
    ],
    target: 800,
    displayed: -1,
    direction: 1,
    velocityFramesPerSec: 120,
    ewmaLoadMs: 300,
    isSettled: false,
    hasUrgentQueued: true,
    profile,
    now: 2000,
    maxToCancel: 2,
  });

  // 40 (dist=760 behind) is stale & past 600ms protection; 799 is within +-3; 60 is within 600ms minProtectMs;
  // 0, 120 (DECODING), 130 (keyframe) are protected.
  assert.deepEqual(cancel, [40]);
});

test('findNearestAtlasTile enforces directional monotonicity and computes valid 6x10 sprite coords', () => {
  const fwd = engine.findNearestAtlasTile({
    target: 310,
    displayed: 100,
    direction: 1,
    isSettled: false,
  });
  assert.ok(fwd);
  assert.ok(fwd.frameIndex >= 100 && fwd.frameIndex <= 310);
  assert.equal(fwd.sw, 256);
  assert.equal(fwd.sh, 144);
  assert.equal(fwd.sx, (fwd.atlasSlot % 6) * 256);
  assert.equal(fwd.sy, Math.floor(fwd.atlasSlot / 6) * 144);

  const rev = engine.findNearestAtlasTile({
    target: 140,
    displayed: 450,
    direction: -1,
    isSettled: false,
  });
  assert.ok(rev);
  assert.ok(rev.frameIndex >= 140 && rev.frameIndex <= 450);

  // If displayed is ahead in forward mode beyond settle threshold, settled mode snaps nearest
  const settled = engine.findNearestAtlasTile({
    target: 140,
    displayed: 450,
    direction: 1,
    isSettled: true,
  });
  assert.ok(settled);
  assert.ok(Math.abs(settled.frameIndex - 140) <= 17);
});

test('H01: selectRenderFrame & selectBestRenderSource strictly never return coarse atlas tiles and prevent downgrade flicker', () => {
  // Exact cache wins even if caller sets atlasLoaded=true
  const exact = engine.selectBestRenderSource({
    target: 310,
    displayed: 290,
    displayedIsAtlas: false,
    direction: 1,
    isSettled: false,
    cacheKeys: [290, 310],
    atlasLoaded: true,
  });
  assert.deepEqual(exact, { source: 'cache', frameIndex: 310, isExact: true });

  // When only frame 100 is cached and target=305, hold crisp frame 100 instead of falling back to coarse atlas!
  const crispHold = engine.selectBestRenderSource({
    target: 305,
    displayed: 100,
    displayedIsAtlas: false,
    direction: 1,
    isSettled: false,
    cacheKeys: [100],
    atlasLoaded: true,
  });
  assert.equal(crispHold, null, 'already displaying best crisp cached frame 100; do not downgrade to coarse atlas');

  // If currently uninitialized (displayed=-1) and frame 290 is in cache, draw crisp frame 290 directly
  const crispCache = engine.selectBestRenderSource({
    target: 305,
    displayed: -1,
    displayedIsAtlas: false,
    direction: 1,
    isSettled: false,
    cacheKeys: [290],
    atlasLoaded: true,
  });
  assert.deepEqual(crispCache, { source: 'cache', frameIndex: 290, isExact: false });
});

test('selectEvictionCandidate never evicts displayed/target/drawing and protects local runway before distant frames', () => {
  const profile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const plan = engine.buildKeyframePlan(profile.keyframeStride);
  const candidate = engine.selectEvictionCandidate({
    entries: [
      [500, 99], // target
      [499, 98], // displayed
      [501, 97], // drawing
      [497, 96], // local dist 3 (protected)
      [512, 95], // keyframe (protected)
      [10, 10], // distant ancient frame (should be evicted first!)
    ],
    lruClock: 100,
    target: 500,
    displayed: 499,
    drawing: 501,
    direction: 1,
    profile,
    keyframeSet: plan.set,
  });
  assert.equal(candidate, 10);

  const onlyPinned = engine.selectEvictionCandidate({
    entries: [
      [500, 99],
      [499, 98],
      [501, 97],
    ],
    lruClock: 100,
    target: 500,
    displayed: 499,
    drawing: 501,
    direction: 1,
    profile,
    keyframeSet: plan.set,
  });
  assert.equal(onlyPinned, null);
});

test('versioned immutable fallback atlas URL matches SHA-256 of asset in public/', () => {
  const shortHash = engine.FALLBACK_ATLAS_SHA256.slice(0, 8);
  assert.ok(
    engine.FALLBACK_ATLAS_URL.includes(`.${shortHash}.webp`),
    `FALLBACK_ATLAS_URL (${engine.FALLBACK_ATLAS_URL}) must include short hash .${shortHash}.webp`
  );
  const diskPath = path.resolve(process.cwd(), 'public', engine.FALLBACK_ATLAS_URL.replace(/^\//, ''));
  assert.equal(fs.existsSync(diskPath), true, `Expected versioned atlas file at ${diskPath}`);
  const actualSha = crypto.createHash('sha256').update(fs.readFileSync(diskPath)).digest('hex');
  assert.equal(actualSha, engine.FALLBACK_ATLAS_SHA256);
});

test('updatePriorityQueue keeps exact target as P0 TARGET ahead of velocity lead', () => {
  const desktopProfile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const plan = engine.buildKeyframePlan(desktopProfile.keyframeStride);
  const queueMap = new Map();

  // H06: Exact target (300) ALWAYS keeps highest P0 TARGET priority; velocity lead (306) is P1 RUNWAY
  engine.updatePriorityQueue({
    queueMap,
    target: 300,
    direction: 1,
    stride: 1,
    profile: desktopProfile,
    keyframePlan: plan,
    cacheHas: () => false,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: false,
    isSettling: false,
    allowDenseRefinement: false,
    leadFrames: 6,
  });
  assert.equal(queueMap.get(300)?.role, 'target');
  assert.equal(queueMap.get(300)?.priority, engine.JobPriority.TARGET);
  assert.equal(queueMap.get(306)?.role, 'runway');
  assert.equal(queueMap.get(306)?.priority, engine.JobPriority.RUNWAY);

  // Slow network / mobile settling uncached target defers surrounding neighbors until target is cached
  const slowProfile = withMockBrowserEnv(
    { innerWidth: 390, devicePixelRatio: 2, matchMedia: () => ({ matches: true }) },
    { connection: { effectiveType: '3g', saveData: false } },
    () => engine.detectHeroProfile()
  );
  queueMap.clear();
  engine.updatePriorityQueue({
    queueMap,
    target: 410,
    direction: 1,
    stride: 1,
    profile: slowProfile,
    keyframePlan: plan,
    cacheHas: () => false,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: true,
    isSettling: true,
    allowDenseRefinement: true,
  });
  assert.deepEqual([...queueMap.keys()].sort((a, b) => a - b), [410, 411]);

  // Once target is cached, full runway & reverse neighbors enqueue normally
  queueMap.clear();
  engine.updatePriorityQueue({
    queueMap,
    target: 410,
    direction: 1,
    stride: 1,
    profile: slowProfile,
    keyframePlan: plan,
    cacheHas: (idx) => idx === 410,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: false,
    isSettling: true,
    allowDenseRefinement: true,
  });
  assert.ok(queueMap.size > 2);
});

test('selectBestRenderSource handles reverse scrub crisp cache fallback and no-op cache draws', () => {
  // Empty cache -> null (never atlas)
  assert.equal(
    engine.selectBestRenderSource({
      target: 150,
      displayed: -1,
      displayedIsAtlas: false,
      direction: 1,
      isSettled: false,
      cacheKeys: [],
      atlasLoaded: false,
    }),
    null
  );

  // Reverse scrub (-1): selects closest crisp cached frame in direction without downgrading to atlas
  const reverseCache = engine.selectBestRenderSource({
    target: 200,
    displayed: 500,
    displayedIsAtlas: false,
    direction: -1,
    isSettled: false,
    cacheKeys: [450],
    atlasLoaded: true,
  });
  assert.equal(reverseCache?.source, 'cache');
  assert.equal(reverseCache?.frameIndex, 450);

  // Unchanged cached display returns null (no redundant canvas draw)
  assert.equal(
    engine.selectBestRenderSource({
      target: 250,
      displayed: 245,
      displayedIsAtlas: false,
      direction: 1,
      isSettled: false,
      cacheKeys: [245],
      atlasLoaded: false,
    }),
    null
  );
});

test('selectRequestsToCancel uses 380ms settled protect window and cancels obsolete ahead frames', () => {
  const profile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const cancel = engine.selectRequestsToCancel({
    inFlight: [
      { index: 300, role: 'runway', state: 'FETCHING', startedAt: 500, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
      { index: 290, role: 'runway', state: 'FETCHING', startedAt: 650, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
    ],
    target: 100,
    displayed: 100,
    direction: 1,
    velocityFramesPerSec: 10,
    ewmaLoadMs: 800,
    isSettled: true,
    hasUrgentQueued: true,
    profile,
    now: 950, // 300 age=450ms (>380ms settled protect, >aheadHorizon), 290 age=300ms (<380ms)
    maxToCancel: 2,
  });
  assert.deepEqual(cancel, [300]);

  // Under thin-pipe settled urgency, stale RESPONSE_RECEIVED / keyframe transfers beyond tightSettledRadius are cancelled while DECODING stays protected
  const thinPipeCancel = engine.selectRequestsToCancel({
    inFlight: [
      { index: 375, role: 'runway', state: 'RESPONSE_RECEIVED', startedAt: 200, responseReceivedAt: 450, timeoutMs: 9500, isKeyframe: false },
      { index: 380, role: 'keyframe', state: 'FETCHING', startedAt: 200, responseReceivedAt: null, timeoutMs: 9500, isKeyframe: true },
      { index: 390, role: 'runway', state: 'DECODING', startedAt: 100, responseReceivedAt: 300, timeoutMs: 9500, isKeyframe: false },
    ],
    target: 402,
    displayed: 369,
    direction: 1,
    velocityFramesPerSec: 0,
    ewmaLoadMs: 1200,
    isSettled: true,
    hasUrgentQueued: true,
    profile,
    now: 700,
    minProtectMs: 180,
    maxToCancel: 4,
    cancelBodyTransferWhenObsolete: true,
    cancelKeyframesWhenSettledThinPipe: true,
    tightSettledRadius: 1,
  });
  assert.deepEqual(thinPipeCancel.sort((a, b) => a - b), [375, 380]);
});

test('H01/H06 unit checks: never pick atlas over cache Grid, P0 target wins even with leadFrames', () => {
  const bootstrapGrid = {
    indices: [0, 64, 128, 192, 256, 320, 384, 448, 511, 575, 639, 703, 767, 831, 895, 959],
    cols: 4,
    tileW: 192,
    tileH: 108,
    bytesRgba: 768 * 432 * 4,
  };
  const sel = engine.selectBestRenderSource({
    target: 350,
    displayed: 100,
    displayedIsAtlas: false,
    direction: 1,
    isSettled: false,
    cacheKeys: [],
    atlasLoaded: true,
    atlasGrid: bootstrapGrid,
  });
  assert.equal(sel, null, 'H01: selectBestRenderSource holds crisp frame when no closer crisp cache exists');

  // Exact target keeps TARGET priority even with leadFrames=2
  const desktopProfile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const qMap = new Map();
  engine.updatePriorityQueue({
    queueMap: qMap,
    target: 100,
    direction: 1,
    stride: 1,
    profile: desktopProfile,
    keyframePlan: engine.buildKeyframePlan(desktopProfile.keyframeStride),
    cacheHas: () => false,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: false,
    isSettling: false,
    allowDenseRefinement: false,
    leadFrames: 2,
  });
  const picked = engine.pickNextQueuedJob({
    queueMap: qMap,
    inFlight: [],
    target: 100,
    allowKeyframesNow: false,
    canRetry: () => true,
  });
  assert.equal(picked?.index, 100);
  assert.equal(picked?.priority, engine.JobPriority.TARGET);
});

test('P2-V01/V02/V04/V10 regressions: no-op exact redraw guard, anti-downgrade, fast-lane slot, compact idle warmup', () => {
  // 1. Exact target already displayed must return null (zero idle refinement redraw inflation)
  assert.equal(
    engine.selectBestRenderSource({
      target: 344,
      displayed: 344,
      displayedIsAtlas: false,
      direction: 1,
      isSettled: true,
      cacheKeys: [343, 344, 345],
      atlasLoaded: true,
    }),
    null
  );

  // 2. Close crisp high-res frame must not be downgraded to a farther sparse bootstrap atlas tile
  const bootstrapGrid = {
    indices: [0, 64, 128, 192, 256, 320, 384, 448, 511, 575, 639, 703, 767, 831, 895, 959],
    cols: 4,
    tileW: 192,
    tileH: 108,
    bytesRgba: 768 * 432 * 4,
  };
  assert.equal(
    engine.selectBestRenderSource({
      target: 434,
      displayed: 430,
      displayedIsAtlas: false,
      direction: 1,
      isSettled: true,
      cacheKeys: [430],
      atlasLoaded: true,
      atlasGrid: bootstrapGrid,
    }),
    null
  );

  // 3. Constrained fast-lane holds 1 slot clear of background refinement jobs when activeCount >= maxConcurrency - 1
  const qMap = new Map([
    [105, { index: 105, priority: engine.JobPriority.REFINE, role: 'refine', distance: 5, ladderOrder: 9999 }],
    [150, { index: 150, priority: engine.JobPriority.KEYFRAME, role: 'keyframe', distance: 50, ladderOrder: 1 }],
  ]);
  const blockedBg = engine.pickNextQueuedJob({
    queueMap: qMap,
    inFlight: [
      { index: 99, role: 'runway', state: 'FETCHING', startedAt: 0, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
      { index: 101, role: 'runway', state: 'FETCHING', startedAt: 0, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
    ],
    target: 100,
    allowKeyframesNow: true,
    canRetry: () => true,
    maxConcurrency: 3,
    reserveTargetLane: true,
  });
  assert.equal(blockedBg, null);

  qMap.set(100, { index: 100, priority: engine.JobPriority.TARGET, role: 'target', distance: 0, ladderOrder: 9999 });
  const allowedTarget = engine.pickNextQueuedJob({
    queueMap: qMap,
    inFlight: [
      { index: 99, role: 'runway', state: 'FETCHING', startedAt: 0, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
      { index: 101, role: 'runway', state: 'FETCHING', startedAt: 0, responseReceivedAt: null, timeoutMs: 4000, isKeyframe: false },
    ],
    target: 100,
    allowKeyframesNow: true,
    canRetry: () => true,
    maxConcurrency: 3,
    reserveTargetLane: true,
  });
  assert.equal(allowedTarget?.index, 100);

  // 4. H03 initial idle warmup prepares up to initialNearbyWindow (24) + endpoint 959 on desktop
  const desktopProfile = withMockBrowserEnv(undefined, undefined, () => engine.detectHeroProfile());
  const idleQ = new Map();
  engine.updatePriorityQueue({
    queueMap: idleQ,
    target: 0,
    direction: 1,
    stride: 1,
    profile: desktopProfile,
    keyframePlan: engine.buildKeyframePlan(desktopProfile.keyframeStride),
    cacheHas: (idx) => idx === 0,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: false,
    isSettling: true,
    allowDenseRefinement: false,
  });
  assert.ok(
    idleQ.size >= desktopProfile.initialNearbyWindow && idleQ.has(1) && idleQ.has(959),
    `expected idle initial warmup >=${desktopProfile.initialNearbyWindow} incl. endpoint 959, got ${idleQ.size}`
  );

  // 5. Monotonic settle guard prevents forward scroll at 384->434 from overshooting onto 448 and backtracking
  const noOvershoot = engine.findNearestAtlasTile({
    target: 434,
    displayed: 384,
    direction: 1,
    isSettled: true,
    grid: bootstrapGrid,
  });
  assert.equal(noOvershoot?.frameIndex, 384);

  // 6. Settling desktop neighbor buffer stays compact (<=6 ahead + <=4 reverse) & throttled runtime defers neighbors
  const highDesktopProfile = withMockBrowserEnv(
    { innerWidth: 1440, devicePixelRatio: 1, matchMedia: () => ({ matches: false }) },
    { deviceMemory: 16, hardwareConcurrency: 12, connection: { effectiveType: '4g' } },
    () => engine.detectHeroProfile()
  );
  assert.ok(highDesktopProfile.requestTimeoutMs >= 4200);

  const settledDesktopQ = new Map([
    [400, { index: 400, priority: engine.JobPriority.REFINE, role: 'refine', distance: 50, ladderOrder: 9999 }],
    [420, { index: 420, priority: engine.JobPriority.REFINE, role: 'refine', distance: 30, ladderOrder: 9999 }],
    [445, { index: 445, priority: engine.JobPriority.REVERSE, role: 'reverse', distance: 5, ladderOrder: 9999 }],
    [480, { index: 480, priority: engine.JobPriority.REFINE, role: 'refine', distance: 30, ladderOrder: 9999 }],
  ]);
  engine.updatePriorityQueue({
    queueMap: settledDesktopQ,
    target: 450,
    direction: 1,
    stride: 1,
    profile: highDesktopProfile,
    keyframePlan: engine.buildKeyframePlan(highDesktopProfile.keyframeStride),
    cacheHas: (idx) => idx === 450,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: false,
    isSettling: true,
    allowDenseRefinement: true,
  });
  assert.ok(settledDesktopQ.size <= 16, `expected <=16 settled desktop neighbors, got ${settledDesktopQ.size}`);
  assert.equal(settledDesktopQ.has(400), false);
  assert.equal(settledDesktopQ.has(420), false);
  assert.equal(settledDesktopQ.has(445), true); // inside H02 high-desktop reverseWindow=20
  assert.equal(settledDesktopQ.has(480), false);

  // Verify active target bypasses normal retry cap exhaustion when isTarget=true
  const retryExhaustedQ = new Map();
  engine.updatePriorityQueue({
    queueMap: retryExhaustedQ,
    target: 450,
    direction: 1,
    stride: 1,
    profile: highDesktopProfile,
    keyframePlan: engine.buildKeyframePlan(highDesktopProfile.keyframeStride),
    cacheHas: () => false,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: (idx, isTarget) => !isTarget && idx === 451,
    includeKeyframes: false,
    isSettling: true,
    allowDenseRefinement: true,
  });
  assert.ok(retryExhaustedQ.has(450) && !retryExhaustedQ.has(451));

  const throttledDesktopQ = new Map();
  engine.updatePriorityQueue({
    queueMap: throttledDesktopQ,
    target: 450,
    direction: 1,
    stride: 1,
    profile: { ...highDesktopProfile, concurrency: 3 },
    keyframePlan: engine.buildKeyframePlan(highDesktopProfile.keyframeStride),
    cacheHas: () => false,
    inFlightHas: () => false,
    canRetry: () => true,
    isRetryExhausted: () => false,
    includeKeyframes: true,
    isSettling: true,
    allowDenseRefinement: true,
  });
  assert.deepEqual([...throttledDesktopQ.keys()].sort((a, b) => a - b), [450, 451]);
});
