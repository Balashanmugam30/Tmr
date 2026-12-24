export const TOTAL_FRAMES = 960;
export const LAST_FRAME_INDEX = TOTAL_FRAMES - 1;
export const MAX_RETRIES_PER_FRAME = 2;

export const FALLBACK_ATLAS_SHA256 =
  '5b9b83594fb35a0f38d1548f4f0e29cb4db66252611d2e25502c993e49295457';
export const FALLBACK_ATLAS_URL = '/hero-atlas/hero-fallback-atlas-60.5b9b8359.webp';
export const FALLBACK_ATLAS_COUNT = 60;
export const FALLBACK_ATLAS_COLS = 6;
export const FALLBACK_ATLAS_ROWS = 10;
export const FALLBACK_ATLAS_TILE_W = 256;
export const FALLBACK_ATLAS_TILE_H = 144;
export const FALLBACK_ATLAS_BYTES_RGBA =
  FALLBACK_ATLAS_COLS * FALLBACK_ATLAS_TILE_W * (FALLBACK_ATLAS_ROWS * FALLBACK_ATLAS_TILE_H) * 4;

export const FALLBACK_ATLAS_FRAME_INDICES: number[] = Array.from(
  { length: FALLBACK_ATLAS_COUNT },
  (_, i) => Math.round((i * LAST_FRAME_INDEX) / (FALLBACK_ATLAS_COUNT - 1))
);

export const enum JobPriority {
  TARGET = 0,
  RUNWAY = 1,
  REVERSE = 2,
  KEYFRAME = 3,
  REFINE = 4,
  BACKGROUND = 5,
}

export type RequestState =
  | 'QUEUED'
  | 'FETCHING'
  | 'RESPONSE_RECEIVED'
  | 'DECODING'
  | 'READY'
  | 'FAILED'
  | 'CANCELLED';

export type JobRole = 'target' | 'runway' | 'reverse' | 'keyframe' | 'refine' | 'background';

export interface QueuedFrameJob {
  index: number;
  priority: JobPriority;
  role: JobRole;
  distance: number;
  ladderOrder: number;
  enqueuedAt?: number;
  generationId?: number;
}

export interface HeroTierProfile {
  tierName: 'slow-network' | 'low-memory-mobile' | 'standard-mobile' | 'standard-desktop' | 'high-desktop';
  useMobileFrames: boolean;
  isSlowNetwork: boolean;
  maxCacheSize: number;
  maxCacheBytes: number;
  maxDpr: number;
  concurrency: number;
  forwardWindow: number;
  reverseWindow: number;
  initialNearbyWindow: number;
  keyframeStride: number;
  requestTimeoutMs: number;
  allowBackgroundWarmup: boolean;
}

export interface AdaptiveRuntimeState {
  ewmaNetworkMs: number;
  ewmaDecodeMs: number;
  sampleCount: number;
  lastEvaluatedAt: number;
  unhealthyWindows: number;
  healthyWindows: number;
  lastTierChangeAt: number;
  concurrency: number;
  constrained: boolean;
  tierChanges: number;
}

export const ADAPTIVE_POLICY_CONFIG = {
  ewmaAlpha: 0.2,
  minSamples: 8,
  evalIntervalMs: 1000,
  unhealthyWindowsForStepDown: 3,
  healthyWindowsForRecovery: 5,
  minTierChangeIntervalMs: 3000,
  networkUnhealthyMs: 420,
  networkSevereMs: 750,
  decodeUnhealthyMs: 110,
  decodeSevereMs: 180,
} as const;

export interface HeroGeometry {
  containerTop: number;
  containerHeight: number;
  viewportHeight: number;
  totalScrollSpan: number;
  heroTravelPx: number;
  exitHoldPx: number;
  sequenceEnd: number;
  canvasCssWidth: number;
  canvasCssHeight: number;
  dpr: number;
}

export interface KeyframePlan {
  sorted: number[];
  bisected: number[];
  set: Set<number>;
  orderMap: Map<number, number>;
}

export interface InFlightSnapshot {
  index: number;
  role: JobRole;
  state: RequestState;
  startedAt: number;
  responseReceivedAt: number | null;
  timeoutMs: number;
  isKeyframe: boolean;
}

export interface FallbackAtlasTile {
  atlasSlot: number;
  frameIndex: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface AtlasGridDescriptor {
  indices: number[];
  cols: number;
  tileW: number;
  tileH: number;
  bytesRgba: number;
}

export const FULL_FALLBACK_ATLAS_GRID: AtlasGridDescriptor = {
  indices: FALLBACK_ATLAS_FRAME_INDICES,
  cols: FALLBACK_ATLAS_COLS,
  tileW: FALLBACK_ATLAS_TILE_W,
  tileH: FALLBACK_ATLAS_TILE_H,
  bytesRgba: FALLBACK_ATLAS_BYTES_RGBA,
};

export interface RenderSourceSelection {
  source: 'cache' | 'atlas';
  frameIndex: number;
  isExact: boolean;
  atlasTile?: FallbackAtlasTile;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function estimateFrameByteSize(width: number, height: number): number {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  return safeW * safeH * 4;
}

export function getFrameUrl(frameIndex: number, useMobileFrames: boolean): string {
  const safeIdx = clamp(Math.round(frameIndex), 0, LAST_FRAME_INDEX);
  const padded = String(safeIdx + 1).padStart(4, '0');
  return useMobileFrames
    ? `/hero-sequence-mobile/frame-${padded}.webp`
    : `/hero-sequence/frame-${padded}.webp`;
}

// Smooth focal anchor points (x-ratio across 16:9 width) retained for compatibility
const FOCAL_ANCHORS: ReadonlyArray<[number, number]> = [
  [0, 0.48],
  [240, 0.42],
  [480, 0.5],
  [720, 0.56],
  [959, 0.5],
];

export function getMobileFocalX(frameIndex: number): number {
  const clamped = clamp(frameIndex, 0, LAST_FRAME_INDEX);
  for (let i = 1; i < FOCAL_ANCHORS.length; i++) {
    const [x1, y1] = FOCAL_ANCHORS[i];
    if (clamped <= x1) {
      const [x0, y0] = FOCAL_ANCHORS[i - 1];
      const t = x1 > x0 ? (clamped - x0) / (x1 - x0) : 0;
      return Number((y0 + (y1 - y0) * t).toFixed(4));
    }
  }
  return 0.48;
}

/**
 * Computes full-bleed cover drawImage destination rect across desktop and mobile viewports,
 * restoring original edge-to-edge composition from baseline commit ea3da97c (H05).
 */
export function computeHeroCanvasRect(params: {
  canvasW: number;
  canvasH: number;
  mediaW: number;
  mediaH: number;
  isPortraitMobile?: boolean;
  focalX?: number;
}): { offsetX: number; offsetY: number; drawWidth: number; drawHeight: number } {
  const { canvasW, canvasH, mediaW, mediaH } = params;
  const imgRatio = mediaW / Math.max(1, mediaH);
  const canvasRatio = canvasW / Math.max(1, canvasH);

  if (canvasRatio > imgRatio) {
    const drawWidth = canvasW;
    const drawHeight = canvasW / imgRatio;
    return {
      offsetX: 0,
      offsetY: (canvasH - drawHeight) * 0.5,
      drawWidth,
      drawHeight,
    };
  }

  const drawHeight = canvasH;
  const drawWidth = canvasH * imgRatio;
  return {
    offsetX: (canvasW - drawWidth) * 0.5,
    offsetY: 0,
    drawWidth,
    drawHeight,
  };
}

/**
 * Separates device visual-quality selection (desktop vs mobile frames, H02 budgets)
 * from network scheduling classification (concurrency & warmups, H04).
 */
export function detectHeroProfile(): HeroTierProfile {
  if (typeof window === 'undefined') {
    return {
      tierName: 'standard-desktop',
      useMobileFrames: false,
      isSlowNetwork: false,
      maxCacheSize: 96,
      maxCacheBytes: 384 * 1024 * 1024,
      maxDpr: 2,
      concurrency: 6,
      forwardWindow: 32,
      reverseWindow: 16,
      initialNearbyWindow: 24,
      keyframeStride: 24,
      requestTimeoutMs: 5000,
      allowBackgroundWarmup: true,
    };
  }

  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; saveData?: boolean };
  };

  const memoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 4;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 4;
  const effectiveType = nav.connection?.effectiveType ?? '4g';
  const saveData = Boolean(nav.connection?.saveData);
  const isMobileViewport = window.innerWidth < 768;
  const isSlowNetwork =
    saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g';

  // Visual source strictly follows viewport class so slow network never forces mobile assets on desktop (H04)
  if (isMobileViewport && (memoryGb <= 3 || cores <= 2)) {
    return {
      tierName: 'low-memory-mobile',
      useMobileFrames: true,
      isSlowNetwork,
      maxCacheSize: 48,
      maxCacheBytes: 64 * 1024 * 1024,
      maxDpr: 2,
      concurrency: 2,
      forwardWindow: 12,
      reverseWindow: 6,
      initialNearbyWindow: 8,
      keyframeStride: 32,
      requestTimeoutMs: isSlowNetwork ? 7500 : 5800,
      allowBackgroundWarmup: !saveData,
    };
  }

  if (isMobileViewport) {
    return {
      tierName: 'standard-mobile',
      useMobileFrames: true,
      isSlowNetwork,
      maxCacheSize: 72,
      maxCacheBytes: 128 * 1024 * 1024,
      maxDpr: 2,
      concurrency: isSlowNetwork ? 2 : 4,
      forwardWindow: 20,
      reverseWindow: 10,
      initialNearbyWindow: 16,
      keyframeStride: 28,
      requestTimeoutMs: isSlowNetwork ? 7500 : 5200,
      allowBackgroundWarmup: !saveData,
    };
  }

  if (memoryGb >= 8 && cores >= 8 && window.innerWidth >= 1024) {
    return {
      tierName: 'high-desktop',
      useMobileFrames: false,
      isSlowNetwork,
      maxCacheSize: 120,
      maxCacheBytes: 512 * 1024 * 1024,
      maxDpr: 2,
      concurrency: isSlowNetwork ? 3 : 8,
      forwardWindow: 40,
      reverseWindow: 20,
      initialNearbyWindow: 24,
      keyframeStride: 20,
      requestTimeoutMs: isSlowNetwork ? 7500 : 4800,
      allowBackgroundWarmup: !saveData,
    };
  }

  return {
    tierName: 'standard-desktop',
    useMobileFrames: false,
    isSlowNetwork,
    maxCacheSize: 96,
    maxCacheBytes: 384 * 1024 * 1024,
    maxDpr: 2,
    concurrency: isSlowNetwork ? 3 : 6,
    forwardWindow: 32,
    reverseWindow: 16,
    initialNearbyWindow: 24,
    keyframeStride: 24,
    requestTimeoutMs: isSlowNetwork ? 7500 : 5000,
    allowBackgroundWarmup: !saveData,
  };
}

export function createAdaptiveRuntimeState(
  base: HeroTierProfile,
  now = typeof performance !== 'undefined' ? performance.now() : 0
): AdaptiveRuntimeState {
  return {
    ewmaNetworkMs: base.isSlowNetwork ? 520 : base.useMobileFrames ? 180 : 120,
    ewmaDecodeMs: base.useMobileFrames ? 22 : 18,
    sampleCount: 0,
    lastEvaluatedAt: now,
    unhealthyWindows: 0,
    healthyWindows: 0,
    lastTierChangeAt: 0,
    concurrency: base.concurrency,
    constrained: base.isSlowNetwork,
    tierChanges: 0,
  };
}

/**
 * Hysteresis-protected EWMA controller (alpha=0.2, min 8 samples, 1s windows, 3 unhealthy down / 5 healthy up, 3s cooldown).
 * Modulates network scheduling concurrency & speculative windows by +-1 step without downgrading image quality.
 */
export function recordAdaptiveRuntimeSample(
  prev: AdaptiveRuntimeState,
  sample: { networkMs: number; decodeMs: number; now: number },
  base: HeroTierProfile
): AdaptiveRuntimeState {
  const alpha = ADAPTIVE_POLICY_CONFIG.ewmaAlpha;
  const safeNet = Math.max(0, sample.networkMs);
  const safeDec = Math.max(0, sample.decodeMs);
  const ewmaNetworkMs =
    prev.sampleCount === 0 ? safeNet : prev.ewmaNetworkMs * (1 - alpha) + safeNet * alpha;
  const ewmaDecodeMs =
    prev.sampleCount === 0 ? safeDec : prev.ewmaDecodeMs * (1 - alpha) + safeDec * alpha;
  const sampleCount = prev.sampleCount + 1;

  if (
    sampleCount < ADAPTIVE_POLICY_CONFIG.minSamples ||
    sample.now - prev.lastEvaluatedAt < ADAPTIVE_POLICY_CONFIG.evalIntervalMs
  ) {
    return {
      ...prev,
      ewmaNetworkMs,
      ewmaDecodeMs,
      sampleCount,
    };
  }

  const isUnhealthy =
    ewmaNetworkMs > ADAPTIVE_POLICY_CONFIG.networkUnhealthyMs ||
    ewmaDecodeMs > ADAPTIVE_POLICY_CONFIG.decodeUnhealthyMs;
  const isHealthy =
    ewmaNetworkMs <= ADAPTIVE_POLICY_CONFIG.networkUnhealthyMs * 0.8 &&
    ewmaDecodeMs <= ADAPTIVE_POLICY_CONFIG.decodeUnhealthyMs * 0.8;

  const unhealthyWindows = isUnhealthy ? prev.unhealthyWindows + 1 : 0;
  const healthyWindows = isHealthy ? prev.healthyWindows + 1 : 0;
  const minConcurrency = base.useMobileFrames ? 2 : Math.min(2, base.concurrency);
  const cooldownElapsed =
    prev.lastTierChangeAt === 0 ||
    sample.now - prev.lastTierChangeAt >= ADAPTIVE_POLICY_CONFIG.minTierChangeIntervalMs;

  let concurrency = clamp(prev.concurrency, minConcurrency, base.concurrency);
  let lastTierChangeAt = prev.lastTierChangeAt;
  let tierChanges = prev.tierChanges;

  if (
    cooldownElapsed &&
    unhealthyWindows >= ADAPTIVE_POLICY_CONFIG.unhealthyWindowsForStepDown &&
    concurrency > minConcurrency
  ) {
    concurrency -= 1;
    lastTierChangeAt = sample.now;
    tierChanges += 1;
    return {
      ewmaNetworkMs,
      ewmaDecodeMs,
      sampleCount,
      lastEvaluatedAt: sample.now,
      unhealthyWindows: 0,
      healthyWindows: 0,
      lastTierChangeAt,
      concurrency,
      constrained: concurrency < base.concurrency || base.isSlowNetwork,
      tierChanges,
    };
  }

  if (
    cooldownElapsed &&
    healthyWindows >= ADAPTIVE_POLICY_CONFIG.healthyWindowsForRecovery &&
    concurrency < base.concurrency
  ) {
    concurrency += 1;
    lastTierChangeAt = sample.now;
    tierChanges += 1;
    return {
      ewmaNetworkMs,
      ewmaDecodeMs,
      sampleCount,
      lastEvaluatedAt: sample.now,
      unhealthyWindows: 0,
      healthyWindows: 0,
      lastTierChangeAt,
      concurrency,
      constrained: concurrency < base.concurrency || base.isSlowNetwork,
      tierChanges,
    };
  }

  return {
    ewmaNetworkMs,
    ewmaDecodeMs,
    sampleCount,
    lastEvaluatedAt: sample.now,
    unhealthyWindows,
    healthyWindows,
    lastTierChangeAt,
    concurrency,
    constrained: concurrency < base.concurrency || isUnhealthy || base.isSlowNetwork,
    tierChanges,
  };
}

export function getAdaptiveWindows(
  base: HeroTierProfile,
  state: AdaptiveRuntimeState
): { concurrency: number; forwardWindow: number; reverseWindow: number; constrained: boolean } {
  const ratio = clamp(state.concurrency / Math.max(1, base.concurrency), 0.25, 1);
  return {
    concurrency: clamp(state.concurrency, 2, base.concurrency),
    forwardWindow: Math.max(6, Math.round(base.forwardWindow * ratio)),
    reverseWindow: Math.max(4, Math.round(base.reverseWindow * ratio)),
    constrained: state.constrained || state.concurrency < base.concurrency,
  };
}

/**
 * Compatibility helper retained for unit/benchmark callers: maps separated/stateless metrics to scheduling windows.
 */
export function adaptProfileForRuntime(
  base: HeroTierProfile,
  metrics: { ewmaLoadMs: number; avgDecodeMs: number }
): { concurrency: number; forwardWindow: number; reverseWindow: number; constrained: boolean } {
  const { ewmaLoadMs, avgDecodeMs } = metrics;
  const severelyConstrained =
    ewmaLoadMs > ADAPTIVE_POLICY_CONFIG.networkSevereMs ||
    avgDecodeMs > ADAPTIVE_POLICY_CONFIG.decodeSevereMs;
  const moderatelyConstrained =
    ewmaLoadMs > ADAPTIVE_POLICY_CONFIG.networkUnhealthyMs ||
    avgDecodeMs > ADAPTIVE_POLICY_CONFIG.decodeUnhealthyMs;

  if (severelyConstrained) {
    return {
      concurrency: Math.max(2, Math.min(base.concurrency, 3)),
      forwardWindow: Math.max(6, Math.floor(base.forwardWindow * 0.55)),
      reverseWindow: Math.max(4, Math.floor(base.reverseWindow * 0.5)),
      constrained: true,
    };
  }
  if (moderatelyConstrained) {
    return {
      concurrency: Math.max(3, Math.min(base.concurrency, Math.max(3, base.concurrency - 1))),
      forwardWindow: Math.max(8, Math.floor(base.forwardWindow * 0.75)),
      reverseWindow: Math.max(5, Math.floor(base.reverseWindow * 0.75)),
      constrained: true,
    };
  }
  return {
    concurrency: base.concurrency,
    forwardWindow: base.forwardWindow,
    reverseWindow: base.reverseWindow,
    constrained: base.isSlowNetwork,
  };
}

/**
 * Derive total scroll span, active frame travel, exit hold, and normalized sequenceEnd
 * dynamically from DOM heights and ManifestoSection overlap (-mt-[100svh]).
 */
export function computeHeroGeometry(params: {
  containerTop: number;
  containerHeight: number;
  viewportHeight: number;
  manifestoOverlapPx: number;
  canvasCssWidth: number;
  canvasCssHeight: number;
  dpr: number;
}): HeroGeometry {
  const vh = Math.max(1, params.viewportHeight);
  const containerHeight = Math.max(vh + 1, params.containerHeight);
  const totalScrollSpan = Math.max(1, containerHeight - vh);
  const overlapCandidate = params.manifestoOverlapPx > 0 ? params.manifestoOverlapPx : vh;
  const exitHoldPx = clamp(overlapCandidate, vh * 0.5, totalScrollSpan * 0.35);
  const heroTravelPx = Math.max(1, totalScrollSpan - exitHoldPx);
  const sequenceEnd = clamp(heroTravelPx / totalScrollSpan, 0.5, 0.96);

  return {
    containerTop: params.containerTop,
    containerHeight,
    viewportHeight: vh,
    totalScrollSpan,
    heroTravelPx,
    exitHoldPx,
    sequenceEnd,
    canvasCssWidth: params.canvasCssWidth,
    canvasCssHeight: params.canvasCssHeight,
    dpr: params.dpr,
  };
}

/**
 * Build a full-range sparse keyframe ladder ordered via binary midpoint bisection.
 */
export function buildKeyframePlan(stride: number): KeyframePlan {
  const safeStride = Math.max(8, Math.round(stride));
  const raw: number[] = [];
  for (let k = 0; k <= LAST_FRAME_INDEX; k += safeStride) {
    raw.push(k);
  }
  if (raw[raw.length - 1] !== LAST_FRAME_INDEX) {
    raw.push(LAST_FRAME_INDEX);
  }

  const bisected: number[] = [];
  const added = new Set<number>();
  const addIdx = (idx: number) => {
    if (!added.has(idx)) {
      added.add(idx);
      bisected.push(idx);
    }
  };

  addIdx(raw[0]);
  addIdx(raw[raw.length - 1]);

  const queue: Array<[number, number]> = [[0, raw.length - 1]];
  let head = 0;
  while (head < queue.length) {
    const [lo, hi] = queue[head++];
    if (hi - lo <= 1) continue;
    const mid = Math.floor((lo + hi) / 2);
    addIdx(raw[mid]);
    queue.push([lo, mid]);
    queue.push([mid, hi]);
  }

  const orderMap = new Map<number, number>();
  bisected.forEach((frameIdx, order) => orderMap.set(frameIdx, order));

  return {
    sorted: raw,
    bisected,
    set: added,
    orderMap,
  };
}

export function estimateThroughputFramesPerSec(profile: HeroTierProfile, ewmaLoadMs: number): number {
  const safeMs = Math.max(35, ewmaLoadMs);
  return (profile.concurrency * 1000) / safeMs;
}

export function computeAdaptiveStride(
  velocityFramesPerSec: number,
  throughputFramesPerSec: number
): 1 | 2 | 4 | 8 {
  if (velocityFramesPerSec <= Math.max(12, throughputFramesPerSec * 1.15)) {
    return 1;
  }
  const ratio = velocityFramesPerSec / Math.max(1, throughputFramesPerSec);
  if (ratio >= 6.5) return 8;
  if (ratio >= 3.2) return 4;
  return 2;
}

export function computeVelocityLeadFrames(params: {
  velocityFramesPerSec: number;
  ewmaLoadMs: number;
  stride: 1 | 2 | 4 | 8;
  isSettling: boolean;
  horizonSeconds?: number;
}): number {
  if (params.isSettling) return 0;
  const horizonSec = clamp(params.horizonSeconds ?? 0.2, 0.15, 0.25);
  const rawLead = Math.round(params.velocityFramesPerSec * horizonSec);
  const minLead = params.stride >= 4 ? params.stride : params.velocityFramesPerSec >= 18 ? 2 : 0;
  return clamp(Math.max(rawLead, minLead), 0, 28);
}

export function updatePriorityQueue(params: {
  queueMap: Map<number, QueuedFrameJob>;
  target: number;
  direction: 1 | -1;
  stride: 1 | 2 | 4 | 8;
  leadFrames?: number;
  profile: HeroTierProfile;
  keyframePlan: KeyframePlan;
  cacheHas: (idx: number) => boolean;
  inFlightHas: (idx: number) => boolean;
  canRetry: (idx: number, isTarget: boolean) => boolean;
  isRetryExhausted: (idx: number, isTarget?: boolean) => boolean;
  includeKeyframes: boolean;
  isSettling: boolean;
  allowDenseRefinement: boolean;
  generationId?: number;
}): void {
  const {
    queueMap,
    target,
    direction,
    stride,
    leadFrames = 0,
    profile,
    keyframePlan,
    cacheHas,
    inFlightHas,
    canRetry,
    isRetryExhausted,
    includeKeyframes,
    isSettling,
    allowDenseRefinement,
    generationId = 0,
  } = params;

  const aheadSlots = stride === 1 ? profile.forwardWindow : Math.min(12, Math.ceil(profile.forwardWindow / 2));
  const reverseSlots = stride >= 4 ? Math.min(4, profile.reverseWindow) : profile.reverseWindow;
  const maxLocalRetentionRadius = isSettling
    ? Math.max(8, Math.min(profile.forwardWindow, 16))
    : Math.max(profile.forwardWindow * Math.max(1, Math.min(stride, 3)), 40);

  for (const [idx, job] of queueMap.entries()) {
    const isTarget = idx === target;
    if (cacheHas(idx) || inFlightHas(idx) || isRetryExhausted(idx, isTarget)) {
      queueMap.delete(idx);
      continue;
    }

    if (includeKeyframes && keyframePlan.set.has(idx)) {
      job.priority = JobPriority.KEYFRAME;
      job.role = 'keyframe';
      job.distance = Math.abs(idx - target);
      continue;
    }

    if (!canRetry(idx, isTarget)) {
      queueMap.delete(idx);
      continue;
    }

    const dist = Math.abs(idx - target);
    const signedOffset = (idx - target) * direction;
    const isTrailingOverBudget = isSettling && !isTarget && signedOffset < -reverseSlots;
    if (!isTarget && (dist > maxLocalRetentionRadius || isTrailingOverBudget)) {
      queueMap.delete(idx);
      continue;
    }

    job.distance = dist;
    job.priority = JobPriority.REFINE;
    job.role = 'refine';
  }

  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  const upsert = (index: number, priority: JobPriority, role: JobRole) => {
    if (index < 0 || index > LAST_FRAME_INDEX) return;
    const isTarget = index === target;
    if (cacheHas(index) || inFlightHas(index) || isRetryExhausted(index, isTarget)) return;
    if (role !== 'keyframe' && !canRetry(index, isTarget)) return;

    const existing = queueMap.get(index);
    const ladderOrder = keyframePlan.orderMap.get(index) ?? 9999;
    const dist = Math.abs(index - target);
    if (existing) {
      if (priority < existing.priority || (priority === existing.priority && dist < existing.distance)) {
        existing.priority = priority;
        existing.role = role;
      }
      existing.distance = dist;
      existing.generationId = generationId;
      return;
    }

    queueMap.set(index, {
      index,
      priority,
      role,
      distance: dist,
      ladderOrder,
      enqueuedAt: now,
      generationId,
    });
  };

  // Exact current/settled target is ALWAYS P0 (never demoted behind speculative lead)
  upsert(target, JobPriority.TARGET, 'target');

  if (target <= 8) upsert(0, JobPriority.TARGET, 'target');
  if (target >= LAST_FRAME_INDEX - 8) upsert(LAST_FRAME_INDEX, JobPriority.TARGET, 'target');

  const effectiveLead =
    !isSettling && leadFrames > 0 ? clamp(target + direction * leadFrames, 0, LAST_FRAME_INDEX) : target;
  if (effectiveLead !== target) {
    upsert(effectiveLead, JobPriority.RUNWAY, 'runway');
  }

  // While settling an uncached target on constrained devices/networks, promote target + immediate neighbor first
  if (isSettling && !cacheHas(target) && (profile.isSlowNetwork || profile.concurrency <= 3)) {
    for (const [k, existingJob] of queueMap.entries()) {
      if (k !== target && k !== target + direction && existingJob.priority >= JobPriority.REVERSE) {
        queueMap.delete(k);
      }
    }
    upsert(target + direction, JobPriority.RUNWAY, 'runway');
    return;
  }

  // Initial post-paint boot preparation: bounded nearby window + endpoint + sparse high-quality keyframes
  if (!allowDenseRefinement && isSettling) {
    const nearbyCount = Math.min(profile.initialNearbyWindow, aheadSlots);
    for (let s = 1; s <= nearbyCount; s++) {
      upsert(
        target + direction * s,
        s <= 4 ? JobPriority.RUNWAY : JobPriority.BACKGROUND,
        s <= 4 ? 'runway' : 'background'
      );
    }
    upsert(LAST_FRAME_INDEX, JobPriority.KEYFRAME, 'keyframe');
    if (includeKeyframes && profile.allowBackgroundWarmup) {
      for (const k of keyframePlan.bisected) {
        upsert(k, JobPriority.KEYFRAME, 'keyframe');
      }
    }
    return;
  }

  const boundedAhead = isSettling ? Math.min(8, aheadSlots) : aheadSlots;
  const boundedReverse = isSettling ? Math.min(4, reverseSlots) : reverseSlots;

  if (stride === 1) {
    const immediateAhead = Math.min(6, boundedAhead);
    for (let s = 1; s <= immediateAhead; s++) {
      upsert(target + direction * s, JobPriority.RUNWAY, 'runway');
    }
    for (let s = immediateAhead + 1; s <= boundedAhead; s++) {
      upsert(target + direction * s, JobPriority.REFINE, 'refine');
    }
  } else {
    const origin = target;
    const alignedStart =
      direction > 0
        ? Math.ceil((origin + 1) / stride) * stride
        : Math.floor((origin - 1) / stride) * stride;
    for (let step = 0; step < boundedAhead; step++) {
      const candidate = alignedStart + direction * step * stride;
      if (candidate < 0 || candidate > LAST_FRAME_INDEX) break;
      upsert(candidate, step < 4 ? JobPriority.RUNWAY : JobPriority.REFINE, step < 4 ? 'runway' : 'refine');
    }
  }

  const immediateReverse = Math.min(4, boundedReverse);
  for (let s = 1; s <= immediateReverse; s++) {
    upsert(target - direction * s, JobPriority.REVERSE, 'reverse');
  }
  for (let s = immediateReverse + 1; s <= boundedReverse; s++) {
    upsert(target - direction * s, JobPriority.REFINE, 'refine');
  }

  if (includeKeyframes && profile.allowBackgroundWarmup) {
    for (const k of keyframePlan.bisected) {
      upsert(k, JobPriority.KEYFRAME, 'keyframe');
    }
  }

  if (isSettling || allowDenseRefinement || stride === 1) {
    const aheadBackfillRadius = isSettling ? Math.min(6, boundedAhead) : 4;
    const reverseBackfillRadius = isSettling ? Math.min(3, boundedReverse) : 3;
    for (let d = 1; d <= aheadBackfillRadius; d++) {
      upsert(target + direction * d, JobPriority.REFINE, 'refine');
    }
    for (let d = 1; d <= reverseBackfillRadius; d++) {
      upsert(target - direction * d, JobPriority.BACKGROUND, 'background');
    }
  }
}

export function pickNextQueuedJob(params: {
  queueMap: Map<number, QueuedFrameJob>;
  inFlight: Iterable<InFlightSnapshot>;
  target: number;
  allowKeyframesNow: boolean;
  canRetry: (idx: number, isTarget: boolean) => boolean;
  maxConcurrency?: number;
  reserveTargetLane?: boolean;
}): QueuedFrameJob | null {
  const {
    queueMap,
    inFlight,
    target,
    allowKeyframesNow,
    canRetry,
    maxConcurrency = Infinity,
    reserveTargetLane = false,
  } = params;
  if (queueMap.size === 0) return null;

  let activeCount = 0;
  let targetInFlight = false;
  for (const req of inFlight) {
    activeCount += 1;
    if (req.index === target) targetInFlight = true;
  }

  const urgentJob = queueMap.get(target);
  if (urgentJob && urgentJob.priority <= JobPriority.TARGET && !targetInFlight && canRetry(target, true)) {
    return urgentJob;
  }

  const backgroundSlotCap =
    reserveTargetLane && Number.isFinite(maxConcurrency) && maxConcurrency >= 2
      ? maxConcurrency - 1
      : maxConcurrency;
  const allowBackgroundNow = activeCount < backgroundSlotCap;

  let bestUrgent: QueuedFrameJob | null = null;
  let bestKeyframe: QueuedFrameJob | null = null;

  for (const job of queueMap.values()) {
    if (!canRetry(job.index, job.index === target)) continue;

    if (job.role === 'keyframe' || job.priority === JobPriority.KEYFRAME) {
      if (!allowKeyframesNow || !allowBackgroundNow) continue;
      if (
        !bestKeyframe ||
        job.ladderOrder < bestKeyframe.ladderOrder ||
        (job.ladderOrder === bestKeyframe.ladderOrder && job.distance < bestKeyframe.distance)
      ) {
        bestKeyframe = job;
      }
      continue;
    }

    if (job.priority >= JobPriority.REVERSE && job.distance > 2 && !allowBackgroundNow) {
      continue;
    }

    if (
      !bestUrgent ||
      job.priority < bestUrgent.priority ||
      (job.priority === bestUrgent.priority && job.distance < bestUrgent.distance)
    ) {
      bestUrgent = job;
    }
  }

  // P0/P1/P2 strictly outrank P3/background work so target & runway are never starved
  if (bestUrgent && bestUrgent.priority <= JobPriority.REVERSE) {
    return bestUrgent;
  }
  if (allowKeyframesNow && bestKeyframe) {
    return bestKeyframe;
  }
  return bestUrgent;
}

export function selectRequestsToCancel(params: {
  inFlight: Iterable<InFlightSnapshot>;
  target: number;
  displayed: number;
  direction: 1 | -1;
  velocityFramesPerSec: number;
  ewmaLoadMs?: number;
  isSettled?: boolean;
  hasUrgentQueued: boolean;
  profile: HeroTierProfile;
  now: number;
  minProtectMs?: number;
  maxToCancel?: number;
  cancelBodyTransferWhenObsolete?: boolean;
  cancelKeyframesWhenSettledThinPipe?: boolean;
  tightSettledRadius?: number;
}): number[] {
  const {
    inFlight,
    target,
    displayed,
    direction,
    velocityFramesPerSec,
    ewmaLoadMs = 250,
    isSettled = false,
    hasUrgentQueued,
    profile,
    now,
    minProtectMs,
    maxToCancel = 2,
    cancelBodyTransferWhenObsolete = false,
    cancelKeyframesWhenSettledThinPipe = false,
    tightSettledRadius,
  } = params;

  if (!hasUrgentQueued) return [];

  const effectiveProtectMs =
    minProtectMs ?? (isSettled ? 450 : Math.max(700, Math.round(clamp(ewmaLoadMs, 150, 1400) * 1.05)));
  const ewmaSec = clamp(ewmaLoadMs / 1000, 0.1, 1.0);
  const useTightSettled = isSettled && typeof tightSettledRadius === 'number' && tightSettledRadius >= 0;
  const targetRadius = useTightSettled ? tightSettledRadius : 24;
  const behindHorizon = useTightSettled
    ? tightSettledRadius
    : Math.max(
        48,
        profile.reverseWindow * 2 + Math.round(velocityFramesPerSec * ewmaSec)
      );
  const aheadHorizon = useTightSettled
    ? tightSettledRadius
    : Math.max(
        64,
        profile.forwardWindow * 2 + Math.round(velocityFramesPerSec * Math.max(0.5, ewmaSec))
      );
  const candidates: Array<{ index: number; obsolescenceScore: number }> = [];

  for (const req of inFlight) {
    const allowInProgressBody =
      cancelBodyTransferWhenObsolete && isSettled && req.state === 'RESPONSE_RECEIVED';
    if (req.state !== 'FETCHING' && !allowInProgressBody) continue;
    if (!allowInProgressBody && req.responseReceivedAt !== null) continue;
    if (
      (req.isKeyframe || req.role === 'keyframe') &&
      !(cancelKeyframesWhenSettledThinPipe && isSettled)
    ) {
      continue;
    }
    if (
      req.index === target ||
      req.index === displayed ||
      req.index === 0 ||
      req.index === LAST_FRAME_INDEX ||
      Math.abs(req.index - target) <= targetRadius
    ) {
      continue;
    }

    if (now - req.startedAt < effectiveProtectMs) continue;

    const signedDiff = (req.index - target) * direction;
    const dist = Math.abs(req.index - target);
    const isBehindObsolete = signedDiff < 0 && dist > behindHorizon;
    const isAheadObsolete = signedDiff > 0 && dist > aheadHorizon;

    if (isBehindObsolete || isAheadObsolete) {
      candidates.push({
        index: req.index,
        obsolescenceScore: dist + (isBehindObsolete ? 40 : 0),
      });
    }
  }

  candidates.sort((a, b) => b.obsolescenceScore - a.obsolescenceScore);
  return candidates.slice(0, maxToCancel).map((c) => c.index);
}

/**
 * Resolve nearest tile from historical fallback atlas descriptor (unused by visible H01 render path).
 */
export function findNearestAtlasTile(params: {
  target: number;
  displayed: number;
  direction: 1 | -1;
  isSettled: boolean;
  grid?: AtlasGridDescriptor;
}): FallbackAtlasTile | null {
  const { target, displayed, direction, isSettled, grid = FULL_FALLBACK_ATLAS_GRID } = params;
  const indices = grid.indices;
  const cols = grid.cols;
  const tileW = grid.tileW;
  const tileH = grid.tileH;
  let chosenSlot = -1;

  if (direction > 0 && (displayed < 0 || displayed <= target)) {
    for (let i = 0; i < indices.length; i++) {
      const f = indices[i];
      if (f > target) continue;
      if (displayed >= 0 && f < displayed) continue;
      if (chosenSlot < 0 || f > indices[chosenSlot]) {
        chosenSlot = i;
      }
    }
  } else if (direction < 0 && (displayed < 0 || displayed >= target)) {
    for (let i = 0; i < indices.length; i++) {
      const f = indices[i];
      if (f < target) continue;
      if (displayed >= 0 && f > displayed) continue;
      if (chosenSlot < 0 || f < indices[chosenSlot]) {
        chosenSlot = i;
      }
    }
  }

  if (chosenSlot < 0) {
    if (!isSettled && displayed >= 0 && Math.abs(displayed - target) <= 12) {
      return null;
    }
    let bestSameSide = -1;
    let bestSameSideDist = Infinity;
    let bestAny = -1;
    let bestAnyDist = Infinity;

    for (let i = 0; i < indices.length; i++) {
      const f = indices[i];
      const dist = Math.abs(f - target);
      const onTrailingSide = direction > 0 ? f <= target : f >= target;
      if (onTrailingSide && dist < bestSameSideDist) {
        bestSameSideDist = dist;
        bestSameSide = i;
      }
      if (dist < bestAnyDist) {
        bestAnyDist = dist;
        bestAny = i;
      }
    }

    chosenSlot = bestSameSide >= 0 ? bestSameSide : bestAny;
  }

  if (chosenSlot < 0) return null;
  const col = chosenSlot % cols;
  const row = Math.floor(chosenSlot / cols);
  return {
    atlasSlot: chosenSlot,
    frameIndex: indices[chosenSlot],
    sx: col * tileW,
    sy: row * tileH,
    sw: tileW,
    sh: tileH,
  };
}

export function selectRenderFrame(params: {
  target: number;
  displayed: number;
  direction: 1 | -1;
  isSettled: boolean;
  cacheKeys: Iterable<number>;
}): { frameIndex: number | null; isExact: boolean } {
  const { target, displayed, direction, isSettled, cacheKeys } = params;

  let exactFound = false;
  const keys: number[] = [];
  for (const k of cacheKeys) {
    if (k === target) exactFound = true;
    keys.push(k);
  }

  if (exactFound) {
    return { frameIndex: target, isExact: true };
  }
  if (keys.length === 0) {
    return { frameIndex: null, isExact: false };
  }

  if (direction > 0 && (displayed < 0 || displayed <= target)) {
    let best: number | null = null;
    for (const k of keys) {
      if (k > target) continue;
      if (displayed >= 0 && k < displayed) continue;
      if (best === null || k > best) {
        best = k;
      }
    }
    if (best !== null && best !== displayed) {
      return { frameIndex: best, isExact: false };
    }
    return { frameIndex: displayed >= 0 ? displayed : null, isExact: false };
  }

  if (direction < 0 && (displayed < 0 || displayed >= target)) {
    let best: number | null = null;
    for (const k of keys) {
      if (k < target) continue;
      if (displayed >= 0 && k > displayed) continue;
      if (best === null || k < best) {
        best = k;
      }
    }
    if (best !== null && best !== displayed) {
      return { frameIndex: best, isExact: false };
    }
    return { frameIndex: displayed >= 0 ? displayed : null, isExact: false };
  }

  if (!isSettled && Math.abs(displayed - target) <= 12) {
    return { frameIndex: displayed >= 0 ? displayed : null, isExact: false };
  }

  let bestSameSide: number | null = null;
  let bestSameSideDist = Infinity;
  let bestAny: number | null = null;
  let bestAnyDist = Infinity;

  for (const k of keys) {
    const dist = Math.abs(k - target);
    const onTrailingSide = direction > 0 ? k <= target : k >= target;
    if (onTrailingSide && dist < bestSameSideDist) {
      bestSameSideDist = dist;
      bestSameSide = k;
    }
    if (dist < bestAnyDist) {
      bestAnyDist = dist;
      bestAny = k;
    }
  }

  const chosen = bestSameSide ?? bestAny;
  return { frameIndex: chosen, isExact: false };
}

/**
 * H01 compliant render arbitration:
 * 1. Exact original-quality decoded target frame.
 * 2. Nearest monotonic sharp decoded frame within direction & budget.
 * 3. Hold current sharp frame (null return) while P0 resolves exact target.
 * Coarse 256x144 / 192x108 atlases are excluded from visible rendering on both desktop and mobile.
 */
export function selectBestRenderSource(params: {
  target: number;
  displayed: number;
  displayedIsAtlas: boolean;
  direction: 1 | -1;
  isSettled: boolean;
  cacheKeys: Iterable<number>;
  atlasLoaded?: boolean;
  atlasGrid?: AtlasGridDescriptor;
}): RenderSourceSelection | null {
  const { target, displayed, displayedIsAtlas, direction, isSettled, cacheKeys } = params;
  const cacheSet = new Set(cacheKeys);
  const hi = selectRenderFrame({ target, displayed, direction, isSettled, cacheKeys: cacheSet });

  const hiFrameIndex =
    hi.frameIndex !== null && (cacheSet.has(hi.frameIndex) || (!displayedIsAtlas && hi.frameIndex === displayed))
      ? hi.frameIndex
      : null;

  if (hi.isExact && hiFrameIndex !== null) {
    if (hiFrameIndex === displayed && !displayedIsAtlas) return null;
    return { source: 'cache', frameIndex: hiFrameIndex, isExact: true };
  }

  if (hiFrameIndex === null || !cacheSet.has(hiFrameIndex)) return null;
  if (hiFrameIndex === displayed && !displayedIsAtlas) return null;
  return { source: 'cache', frameIndex: hiFrameIndex, isExact: false };
}

export function selectEvictionCandidate(params: {
  entries: Iterable<[number, number]>; // [frameIndex, lastUsed]
  lruClock: number;
  target: number;
  displayed: number;
  drawing: number;
  direction: 1 | -1;
  profile: HeroTierProfile;
  keyframeSet: Set<number>;
  inFlightSet?: Set<number>;
}): number | null {
  const {
    entries,
    lruClock,
    target,
    displayed,
    drawing,
    direction,
    profile,
    keyframeSet,
    inFlightSet,
  } = params;

  let bestUnprotected: number | null = null;
  let bestUnprotectedScore = -Infinity;

  let bestProtectedFallback: number | null = null;
  let bestProtectedScore = -Infinity;

  for (const [key, lastUsed] of entries) {
    if (key === displayed || key === target || key === drawing) continue;
    if (inFlightSet?.has(key)) continue;

    const signedDiff = (key - target) * direction;
    const dist = Math.abs(key - target);
    const inImmediateLocal = dist <= 5;
    const inRunwayBuffer =
      (signedDiff > 0 && signedDiff <= Math.min(12, profile.forwardWindow)) ||
      (signedDiff < 0 && -signedDiff <= Math.min(8, profile.reverseWindow));
    const isEndpoint = key === 0 || key === LAST_FRAME_INDEX;
    const isSparseKeyframe = keyframeSet.has(key);

    const ageScore = (lruClock - lastUsed) * 0.05;
    const score = dist + ageScore + (signedDiff < 0 ? 15 : 0);

    if (inImmediateLocal || inRunwayBuffer || isSparseKeyframe || isEndpoint) {
      const protectedScore =
        score -
        (inImmediateLocal ? 1000 : isEndpoint ? 800 : inRunwayBuffer ? 500 : 250);
      if (protectedScore > bestProtectedScore) {
        bestProtectedScore = protectedScore;
        bestProtectedFallback = key;
      }
      continue;
    }

    if (score > bestUnprotectedScore) {
      bestUnprotectedScore = score;
      bestUnprotected = key;
    }
  }

  return bestUnprotected ?? bestProtectedFallback;
}
