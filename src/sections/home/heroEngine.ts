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
  keyframeStride: number;
  requestTimeoutMs: number;
  allowBackgroundWarmup: boolean;
}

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
  return Math.min(max, Math.max(min, value));
}

export function estimateFrameByteSize(width: number, height: number): number {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  return safeW * safeH * 4;
}

export function getFrameUrl(frameIndex: number, useMobileFrames: boolean): string {
  const frameNumber = String(clamp(frameIndex, 0, LAST_FRAME_INDEX) + 1).padStart(4, '0');
  const dir = useMobileFrames ? 'hero-sequence-mobile' : 'hero-sequence';
  return `/${dir}/frame-${frameNumber}.webp`;
}

const FOCAL_ANCHORS: Array<[number, number]> = [
  [0, 0.50],
  [60, 0.45],
  [180, 0.43],
  [620, 0.44],
  [760, 0.37],
  [860, 0.48],
  [959, 0.48],
];

/**
 * Piecewise-linear horizontal focal coordinate (0..1) tracking the vehicle subject,
 * DRL headlights, and rotary polisher across the 960-frame sequence on portrait mobile screens.
 */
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
 * Computes drawImage destination rect for both desktop/landscape cover fill and portrait mobile
 * studio-blended framing (preserving ~2.4x more horizontal vehicle silhouette on narrow viewports).
 */
export function computeHeroCanvasRect(params: {
  canvasW: number;
  canvasH: number;
  mediaW: number;
  mediaH: number;
  isPortraitMobile: boolean;
  focalX: number;
}): { offsetX: number; offsetY: number; drawWidth: number; drawHeight: number } {
  const { canvasW, canvasH, mediaW, mediaH, isPortraitMobile, focalX } = params;
  const imgRatio = mediaW / Math.max(1, mediaH);

  if (isPortraitMobile) {
    // Frame the 16:9 vehicle horizontally (~60-66% visible width) centered around the active focal subject
    const stageTop = canvasH * 0.11;
    const stageHeight = Math.max(canvasW * 0.96, canvasH * 0.54);
    const drawHeight = stageHeight;
    const drawWidth = Math.max(canvasW * 1.56, drawHeight * imgRatio);
    const maxOverflowX = Math.max(0, drawWidth - canvasW);
    const clampedFocal = clamp(focalX, 0.25, 0.75);
    const offsetX = -maxOverflowX * clampedFocal;
    const offsetY = stageTop;
    return { offsetX, offsetY, drawWidth, drawHeight };
  }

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

export function detectHeroProfile(): HeroTierProfile {
  if (typeof window === 'undefined') {
    return {
      tierName: 'standard-desktop',
      useMobileFrames: false,
      isSlowNetwork: false,
      maxCacheSize: 32,
      maxCacheBytes: 160 * 1024 * 1024,
      maxDpr: 1.5,
      concurrency: 4,
      forwardWindow: 12,
      reverseWindow: 8,
      keyframeStride: 32,
      requestTimeoutMs: 4200,
      allowBackgroundWarmup: false,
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
  const useMobileFrames = isMobileViewport || saveData;

  if (isSlowNetwork) {
    return {
      tierName: 'slow-network',
      useMobileFrames: true,
      isSlowNetwork: true,
      maxCacheSize: 24,
      maxCacheBytes: 36 * 1024 * 1024,
      maxDpr: isMobileViewport ? 1.15 : 1.25,
      concurrency: 2,
      forwardWindow: 6,
      reverseWindow: 4,
      keyframeStride: 64,
      requestTimeoutMs: 6500,
      allowBackgroundWarmup: true,
    };
  }

  if (isMobileViewport && (memoryGb <= 3 || cores <= 2)) {
    return {
      tierName: 'low-memory-mobile',
      useMobileFrames: true,
      isSlowNetwork: false,
      maxCacheSize: 28,
      maxCacheBytes: 40 * 1024 * 1024,
      maxDpr: 1.25,
      concurrency: 3,
      forwardWindow: 8,
      reverseWindow: 5,
      keyframeStride: 48,
      requestTimeoutMs: 5500,
      allowBackgroundWarmup: true,
    };
  }

  if (isMobileViewport) {
    return {
      tierName: 'standard-mobile',
      useMobileFrames: true,
      isSlowNetwork: false,
      maxCacheSize: 40,
      maxCacheBytes: 64 * 1024 * 1024,
      maxDpr: 1.35,
      concurrency: 4,
      forwardWindow: 10,
      reverseWindow: 6,
      keyframeStride: 32,
      requestTimeoutMs: 4800,
      allowBackgroundWarmup: true,
    };
  }

  if (memoryGb >= 8 && cores >= 8 && window.innerWidth >= 1024) {
    return {
      tierName: 'high-desktop',
      useMobileFrames: false,
      isSlowNetwork: false,
      maxCacheSize: 40,
      maxCacheBytes: 240 * 1024 * 1024,
      maxDpr: 1.75,
      concurrency: 6,
      forwardWindow: 16,
      reverseWindow: 10,
      keyframeStride: 24,
      requestTimeoutMs: 4200,
      allowBackgroundWarmup: true,
    };
  }

  return {
    tierName: 'standard-desktop',
    useMobileFrames: false,
    isSlowNetwork: false,
    maxCacheSize: 32,
    maxCacheBytes: 160 * 1024 * 1024,
    maxDpr: 1.5,
    concurrency: 4,
    forwardWindow: 12,
    reverseWindow: 8,
    keyframeStride: 32,
    requestTimeoutMs: 4400,
    allowBackgroundWarmup: true,
  };
}

/**
 * Smoothly adapts effective fetch windows and concurrency from measured runtime load & decode latency
 * without oscillating aggressively when capabilities stabilize.
 */
export function adaptProfileForRuntime(
  base: HeroTierProfile,
  metrics: { ewmaLoadMs: number; avgDecodeMs: number }
): { concurrency: number; forwardWindow: number; reverseWindow: number; constrained: boolean } {
  const { ewmaLoadMs, avgDecodeMs } = metrics;
  const severelyConstrained = ewmaLoadMs > 750 || avgDecodeMs > 180;
  const moderatelyConstrained = ewmaLoadMs > 420 || avgDecodeMs > 110;

  if (severelyConstrained) {
    const extremelySlow = ewmaLoadMs > 1200;
    return {
      concurrency: Math.max(2, Math.min(base.concurrency, 3)),
      forwardWindow: Math.max(3, Math.floor(base.forwardWindow * (extremelySlow ? 0.38 : 0.55))),
      reverseWindow: Math.max(2, Math.floor(base.reverseWindow * (extremelySlow ? 0.4 : 0.5))),
      constrained: true,
    };
  }
  if (moderatelyConstrained) {
    return {
      concurrency: Math.max(3, Math.min(base.concurrency, 4)),
      forwardWindow: Math.max(5, Math.floor(base.forwardWindow * 0.75)),
      reverseWindow: Math.max(4, Math.floor(base.reverseWindow * 0.75)),
      constrained: true,
    };
  }
  return {
    concurrency: base.concurrency,
    forwardWindow: base.forwardWindow,
    reverseWindow: base.reverseWindow,
    constrained: false,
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
  const pushed = new Set<number>();
  const addFrame = (idx: number) => {
    if (!pushed.has(idx)) {
      pushed.add(idx);
      bisected.push(idx);
    }
  };

  addFrame(raw[0]);
  addFrame(raw[raw.length - 1]);

  if (raw.length > 2) {
    const segments: Array<[number, number]> = [[1, raw.length - 2]];
    while (segments.length > 0) {
      const nextRound: Array<[number, number]> = [];
      for (const [lo, hi] of segments) {
        if (lo > hi) continue;
        const mid = (lo + hi) >> 1;
        addFrame(raw[mid]);
        if (lo <= mid - 1) nextRound.push([lo, mid - 1]);
        if (mid + 1 <= hi) nextRound.push([mid + 1, hi]);
      }
      segments.length = 0;
      for (const seg of nextRound) {
        segments.push(seg);
      }
    }
  }

  const orderMap = new Map<number, number>();
  bisected.forEach((frameIndex, pos) => {
    orderMap.set(frameIndex, pos);
  });

  return {
    sorted: raw,
    bisected,
    set: new Set(raw),
    orderMap,
  };
}

export function estimateThroughputFramesPerSec(profile: HeroTierProfile, ewmaLoadMs: number): number {
  const safeLatency = clamp(ewmaLoadMs, 35, 2000);
  return (profile.concurrency * 1000) / safeLatency;
}

export function computeAdaptiveStride(
  velocityFramesPerSec: number,
  throughputFramesPerSec: number
): 1 | 2 | 4 | 8 {
  const cap = Math.max(8, throughputFramesPerSec);
  if (velocityFramesPerSec <= cap * 0.9) return 1;
  if (velocityFramesPerSec <= cap * 2.0) return 2;
  if (velocityFramesPerSec <= cap * 4.2) return 4;
  return 8;
}

export function computeVelocityLeadFrames(params: {
  velocityFramesPerSec: number;
  ewmaLoadMs: number;
  stride: 1 | 2 | 4 | 8;
  isSettling: boolean;
}): number {
  const { velocityFramesPerSec, ewmaLoadMs, stride, isSettling } = params;
  if (isSettling || stride === 1 || velocityFramesPerSec < 16) {
    return 0;
  }
  const ewmaSec = clamp(ewmaLoadMs / 1000, 0.05, 0.9);
  const rawLead = Math.round(velocityFramesPerSec * ewmaSec * 0.55);
  return clamp(rawLead, 2, 18);
}

/**
 * Non-destructively update the persistent priority queue map.
 */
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
  } = params;

  const aheadSlots = stride === 1 ? profile.forwardWindow : Math.min(8, Math.ceil(profile.forwardWindow / 2));
  const reverseSlots = stride >= 4 ? Math.min(4, profile.reverseWindow) : profile.reverseWindow;
  const maxLocalRetentionRadius = isSettling
    ? Math.max(4, Math.min(aheadSlots, 4))
    : Math.max(profile.forwardWindow * Math.max(1, Math.min(stride, 4)), 32);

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
    const isTrailingOverBudget = isSettling && !isTarget && signedOffset < -2;
    if (!isTarget && (dist > maxLocalRetentionRadius || isTrailingOverBudget)) {
      queueMap.delete(idx);
      continue;
    }

    job.distance = dist;
    job.priority = JobPriority.REFINE;
    job.role = 'refine';
  }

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
      return;
    }

    queueMap.set(index, {
      index,
      priority,
      role,
      distance: dist,
      ladderOrder,
    });
  };

  const effectiveLead =
    !isSettling && leadFrames > 0 ? clamp(target + direction * leadFrames, 0, LAST_FRAME_INDEX) : target;
  upsert(effectiveLead, JobPriority.TARGET, 'target');
  if (effectiveLead !== target) {
    upsert(target, JobPriority.RUNWAY, 'runway');
  }

  // On slow/mobile or throttled runtime while settling an uncached target, prioritize target + 1 neighbor first
  // so scarce HTTP concurrency isn't saturated with surrounding frames ahead of exact convergence.
  const deferNeighborsForSlowTarget =
    isSettling &&
    (profile.isSlowNetwork || profile.useMobileFrames || profile.concurrency <= 4) &&
    !cacheHas(target);
  if (deferNeighborsForSlowTarget) {
    for (const [k, existingJob] of queueMap.entries()) {
      if (
        k !== target &&
        k !== target + direction &&
        existingJob.priority >= JobPriority.REVERSE
      ) {
        queueMap.delete(k);
      }
    }
    upsert(target + direction, JobPriority.RUNWAY, 'runway');
    return;
  }

  // Compact idle/minimal warmup pre-scroll: avoid eager 15-19 frame bursts at initial paint
  if (!allowDenseRefinement && isSettling) {
    const idleAhead = profile.useMobileFrames ? 1 : 2;
    for (let s = 1; s <= idleAhead; s++) {
      upsert(target + direction * s, JobPriority.RUNWAY, 'runway');
    }
    return;
  }

  // Keep post-settle buffer compact across tiers so lingering background prefetches drain in a single batch
  const boundedAhead = isSettling
    ? Math.min(4, aheadSlots)
    : aheadSlots;
  const boundedReverse = isSettling
    ? Math.min(profile.isSlowNetwork || profile.useMobileFrames ? 2 : 2, reverseSlots)
    : reverseSlots;

  if (stride === 1) {
    const immediateAhead = Math.min(4, boundedAhead);
    for (let s = 1; s <= immediateAhead; s++) {
      upsert(target + direction * s, JobPriority.RUNWAY, 'runway');
    }
    for (let s = immediateAhead + 1; s <= boundedAhead; s++) {
      upsert(target + direction * s, JobPriority.REFINE, 'refine');
    }
  } else {
    const runwayOrigin = effectiveLead;
    const alignedStart =
      direction > 0
        ? Math.ceil((runwayOrigin + 1) / stride) * stride
        : Math.floor((runwayOrigin - 1) / stride) * stride;
    for (let step = 0; step < boundedAhead; step++) {
      const candidate = alignedStart + direction * step * stride;
      if (candidate < 0 || candidate > LAST_FRAME_INDEX) break;
      upsert(candidate, step < 3 ? JobPriority.RUNWAY : JobPriority.REFINE, step < 3 ? 'runway' : 'refine');
    }
  }

  const immediateReverse = Math.min(4, boundedReverse);
  for (let s = 1; s <= immediateReverse; s++) {
    upsert(target - direction * s, JobPriority.REVERSE, 'reverse');
  }
  for (let s = immediateReverse + 1; s <= boundedReverse; s++) {
    upsert(target - direction * s, JobPriority.REFINE, 'refine');
  }

  // Only queue individual sparse keyframes when fallback atlas is absent/unloaded
  if (includeKeyframes && profile.allowBackgroundWarmup) {
    for (const k of keyframePlan.bisected) {
      upsert(k, JobPriority.KEYFRAME, 'keyframe');
    }
  }

  if (isSettling || allowDenseRefinement || stride === 1) {
    const aheadBackfillRadius = isSettling ? Math.min(3, boundedAhead) : 4;
    const reverseBackfillRadius = isSettling ? Math.min(2, boundedReverse) : 4;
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
  let activeKeyframeCount = 0;
  let targetInFlight = false;
  for (const req of inFlight) {
    activeCount += 1;
    if (req.role === 'keyframe' || req.isKeyframe) activeKeyframeCount += 1;
    if (req.index === target) targetInFlight = true;
  }

  const urgentJob = queueMap.get(target);
  if (urgentJob && urgentJob.priority <= JobPriority.TARGET && !targetInFlight && canRetry(target, true)) {
    return urgentJob;
  }

  // Keep 1 fast-lane concurrency slot clear of background/refinement churn on constrained links
  const backgroundSlotCap =
    reserveTargetLane && Number.isFinite(maxConcurrency) && maxConcurrency >= 2
      ? maxConcurrency - 1
      : maxConcurrency;
  const allowNonImmediateBackground = activeCount < backgroundSlotCap;

  let bestUrgent: QueuedFrameJob | null = null;
  let bestKeyframe: QueuedFrameJob | null = null;

  for (const job of queueMap.values()) {
    if (!canRetry(job.index, job.index === target)) continue;

    if (job.role === 'keyframe') {
      if (!allowKeyframesNow || !allowNonImmediateBackground) continue;
      if (
        !bestKeyframe ||
        job.ladderOrder < bestKeyframe.ladderOrder ||
        (job.ladderOrder === bestKeyframe.ladderOrder && job.distance < bestKeyframe.distance)
      ) {
        bestKeyframe = job;
      }
      continue;
    }

    if (job.priority >= JobPriority.REVERSE && job.distance > 1 && !allowNonImmediateBackground) {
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

  if (
    allowKeyframesNow &&
    bestKeyframe &&
    activeKeyframeCount === 0 &&
    (!bestUrgent || bestUrgent.priority >= JobPriority.REVERSE || bestUrgent.distance > 4)
  ) {
    return bestKeyframe;
  }

  if (
    allowKeyframesNow &&
    bestKeyframe &&
    (!bestUrgent || bestKeyframe.priority < bestUrgent.priority)
  ) {
    return bestKeyframe;
  }

  if (bestUrgent) return bestUrgent;
  return allowKeyframesNow ? bestKeyframe : null;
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
  } = params;

  if (!hasUrgentQueued) return [];

  const effectiveProtectMs =
    minProtectMs ?? (isSettled ? 450 : Math.max(700, Math.round(clamp(ewmaLoadMs, 150, 1400) * 1.05)));
  const ewmaSec = clamp(ewmaLoadMs / 1000, 0.1, 1.0);
  const behindHorizon = Math.max(
    56,
    profile.reverseWindow * 3 + Math.round(velocityFramesPerSec * ewmaSec * 1.25)
  );
  const aheadHorizon = Math.max(
    72,
    Math.round(profile.forwardWindow * 2.2 + velocityFramesPerSec * Math.max(0.6, ewmaSec))
  );
  const candidates: Array<{ index: number; obsolescenceScore: number }> = [];

  for (const req of inFlight) {
    if (req.state !== 'FETCHING' || req.responseReceivedAt !== null) continue;
    if (req.isKeyframe || req.role === 'keyframe') continue;
    if (req.index === target || req.index === displayed || Math.abs(req.index - target) <= 8) continue;
    if (req.index === 0 && displayed < 0) continue;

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
 * Resolve nearest tile from a fallback sprite atlas matching directional progression.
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
  let chosenSlot = -1;

  if (direction > 0 && (displayed < 0 || displayed <= target)) {
    for (let i = 0; i < indices.length; i++) {
      const f = indices[i];
      if (f > target) continue;
      if (displayed >= 0 && f < displayed) continue;
      chosenSlot = i;
    }
  } else if (direction < 0 && (displayed < 0 || displayed >= target)) {
    for (let i = indices.length - 1; i >= 0; i--) {
      const f = indices[i];
      if (f < target) continue;
      if (displayed >= 0 && f > displayed) continue;
      chosenSlot = i;
    }
  } else if (isSettled || Math.abs(displayed - target) > 12) {
    let bestDist = Infinity;
    for (let i = 0; i < indices.length; i++) {
      const f = indices[i];
      const d = Math.abs(f - target);
      if (d < bestDist) {
        bestDist = d;
        chosenSlot = i;
      }
    }
  }

  if (isSettled) {
    // Only allow settling across target onto the overshoot side when displayed is either unset or >55 frames stale;
    // when already within 55 frames on the approaching side, keep progression monotonic toward target so exact settle never backtracks.
    const approachingMonotonic =
      displayed >= 0 &&
      Math.abs(target - displayed) <= 55 &&
      ((direction > 0 && displayed <= target) || (direction < 0 && displayed >= target));

    let bestNearestSlot = chosenSlot;
    let bestNearestDist =
      chosenSlot >= 0 ? Math.abs(indices[chosenSlot] - target) : Infinity;
    for (let i = 0; i < indices.length; i++) {
      const f = indices[i];
      if (approachingMonotonic && (f - target) * direction > 0) {
        continue;
      }
      if (approachingMonotonic && displayed >= 0 && (f - displayed) * direction < 0) {
        continue;
      }
      const d = Math.abs(f - target);
      if (d < bestNearestDist) {
        bestNearestDist = d;
        bestNearestSlot = i;
      }
    }
    if (
      chosenSlot < 0 ||
      bestNearestDist < Math.abs(indices[chosenSlot] - target)
    ) {
      chosenSlot = bestNearestSlot;
    }
  }

  if (chosenSlot < 0) return null;
  const col = chosenSlot % grid.cols;
  const row = Math.floor(chosenSlot / grid.cols);
  return {
    atlasSlot: chosenSlot,
    frameIndex: indices[chosenSlot],
    sx: col * grid.tileW,
    sy: row * grid.tileH,
    sw: grid.tileW,
    sh: grid.tileH,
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
 * Arbitrate between full/mobile high-resolution cache and compact fallback atlas:
 * - Exact cached frame ALWAYS wins immediately.
 * - During active scrub misses, pick whichever monotonic candidate (high-res cache vs atlas tile)
 *   is closer to `target`. High-res wins ties cleanly with zero downgrade flicker.
 */
export function selectBestRenderSource(params: {
  target: number;
  displayed: number;
  displayedIsAtlas: boolean;
  direction: 1 | -1;
  isSettled: boolean;
  cacheKeys: Iterable<number>;
  atlasLoaded: boolean;
  atlasGrid?: AtlasGridDescriptor;
}): RenderSourceSelection | null {
  const { target, displayed, displayedIsAtlas, direction, isSettled, cacheKeys, atlasLoaded, atlasGrid } = params;
  const cacheSet = new Set(cacheKeys);
  const hi = selectRenderFrame({ target, displayed, direction, isSettled, cacheKeys: cacheSet });

  // Prevent selectRenderFrame's displayed echo from impersonating a high-res cache hit when displayed came from the atlas
  const hiFrameIndex =
    hi.frameIndex !== null && (cacheSet.has(hi.frameIndex) || (!displayedIsAtlas && hi.frameIndex === displayed))
      ? hi.frameIndex
      : null;

  if (hi.isExact && hiFrameIndex !== null) {
    if (hiFrameIndex === displayed && !displayedIsAtlas) return null;
    return { source: 'cache', frameIndex: hiFrameIndex, isExact: true };
  }

  if (!atlasLoaded) {
    if (hiFrameIndex === null || !cacheSet.has(hiFrameIndex)) return null;
    if (hiFrameIndex === displayed && !displayedIsAtlas) return null;
    return { source: 'cache', frameIndex: hiFrameIndex, isExact: false };
  }

  const atlas = findNearestAtlasTile({ target, displayed, direction, isSettled, grid: atlasGrid });
  if (hiFrameIndex === null && !atlas) return null;

  const isSparseBootstrapAtlas = (atlasGrid?.indices.length ?? 60) < 40;
  const displayedHighResClose =
    displayed >= 0 && !displayedIsAtlas && cacheSet.has(displayed) && Math.abs(target - displayed) <= 8;

  if (hiFrameIndex !== null && cacheSet.has(hiFrameIndex) && atlas) {
    const hiDist = Math.abs(target - hiFrameIndex);
    const atlasDist = Math.abs(target - atlas.frameIndex);

    // Only use atlas when it is meaningfully closer to target than any available high-res frame
    const atlasWorthDowngrade = isSparseBootstrapAtlas
      ? atlasDist * 2 < hiDist && hiDist > 12
      : atlasDist < hiDist && (!displayedHighResClose || atlasDist + 3 < hiDist);
    if (atlasWorthDowngrade) {
      if (atlas.frameIndex === displayed && displayedIsAtlas) return null;
      return { source: 'atlas', frameIndex: atlas.frameIndex, isExact: false, atlasTile: atlas };
    }
    if (hiFrameIndex === displayed && !displayedIsAtlas) return null;
    return { source: 'cache', frameIndex: hiFrameIndex, isExact: false };
  }

  if (hiFrameIndex !== null && cacheSet.has(hiFrameIndex)) {
    if (hiFrameIndex === displayed && !displayedIsAtlas) return null;
    return { source: 'cache', frameIndex: hiFrameIndex, isExact: false };
  }

  if (atlas) {
    // Do not downgrade an already close high-res frame into a distant coarse atlas tile when settling
    if (displayedHighResClose && Math.abs(target - atlas.frameIndex) >= Math.abs(target - displayed)) {
      return null;
    }
    if (atlas.frameIndex === displayed && displayedIsAtlas) return null;
    return { source: 'atlas', frameIndex: atlas.frameIndex, isExact: false, atlasTile: atlas };
  }

  return null;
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
}): number | null {
  const { entries, lruClock, target, displayed, drawing, direction, profile, keyframeSet } = params;

  let bestUnprotected: number | null = null;
  let bestUnprotectedScore = -Infinity;

  let bestProtectedFallback: number | null = null;
  let bestProtectedScore = -Infinity;

  for (const [key, lastUsed] of entries) {
    if (key === displayed || key === target || key === drawing) continue;

    const signedDiff = (key - target) * direction;
    const dist = Math.abs(key - target);
    const inImmediateLocal = dist <= 5;
    const inRunwayBuffer =
      (signedDiff > 0 && signedDiff <= Math.min(10, profile.forwardWindow)) ||
      (signedDiff < 0 && -signedDiff <= Math.min(6, profile.reverseWindow));
    const isSparseKeyframe = keyframeSet.has(key);

    const ageScore = (lruClock - lastUsed) * 0.05;
    const score = dist + ageScore + (signedDiff < 0 ? 15 : 0);

    if (inImmediateLocal || inRunwayBuffer || isSparseKeyframe) {
      const protectedScore = score - (inImmediateLocal ? 1000 : inRunwayBuffer ? 500 : 250);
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
