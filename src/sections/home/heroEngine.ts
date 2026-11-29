export const TOTAL_FRAMES = 960;
export const LAST_FRAME_INDEX = TOTAL_FRAMES - 1;
export const MAX_RETRIES_PER_FRAME = 2;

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

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function getFrameUrl(frameIndex: number, useMobileFrames: boolean): string {
  const frameNumber = String(clamp(frameIndex, 0, LAST_FRAME_INDEX) + 1).padStart(4, '0');
  const dir = useMobileFrames ? 'hero-sequence-mobile' : 'hero-sequence';
  return `/${dir}/frame-${frameNumber}.webp`;
}

export function detectHeroProfile(): HeroTierProfile {
  if (typeof window === 'undefined') {
    return {
      tierName: 'standard-desktop',
      useMobileFrames: false,
      isSlowNetwork: false,
      maxCacheSize: 96,
      maxDpr: 1.5,
      concurrency: 4,
      forwardWindow: 14,
      reverseWindow: 8,
      keyframeStride: 24,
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
      useMobileFrames,
      isSlowNetwork: true,
      maxCacheSize: 48,
      maxDpr: isMobileViewport ? 1.2 : 1.35,
      concurrency: 2,
      forwardWindow: 8,
      reverseWindow: 4,
      keyframeStride: 48,
      requestTimeoutMs: 6500,
      allowBackgroundWarmup: true,
    };
  }

  if (isMobileViewport && (memoryGb <= 3 || cores <= 2)) {
    return {
      tierName: 'low-memory-mobile',
      useMobileFrames: true,
      isSlowNetwork: false,
      maxCacheSize: 52,
      maxDpr: 1.25,
      concurrency: 3,
      forwardWindow: 10,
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
      maxCacheSize: 72,
      maxDpr: 1.25,
      concurrency: 4,
      forwardWindow: 12,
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
      maxCacheSize: 120,
      maxDpr: 1.75,
      concurrency: 6,
      forwardWindow: 20,
      reverseWindow: 10,
      keyframeStride: 20,
      requestTimeoutMs: 3800,
      allowBackgroundWarmup: true,
    };
  }

  return {
    tierName: 'standard-desktop',
    useMobileFrames: false,
    isSlowNetwork: false,
    maxCacheSize: 96,
    maxDpr: 1.5,
    concurrency: 4,
    forwardWindow: 14,
    reverseWindow: 8,
    keyframeStride: 24,
    requestTimeoutMs: 4200,
    allowBackgroundWarmup: true,
  };
}

/**
 * Derive total scroll span, active frame travel, exit hold, and normalized sequenceEnd
 * dynamically from DOM heights and ManifestoSection overlap (-mt-[100vh]).
 * Keeps frame 959 completion aligned right as ManifestoSection enters the viewport bottom.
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
 * Build a full-range sparse keyframe ladder ordered via binary midpoint bisection so
 * 25%/12.5%/6.25% bands populate evenly across 0..959 within hundreds of milliseconds.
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

  // Endpoints first (0 and 959), followed by recursive midpoints across all remaining indices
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
 * Non-destructively update the persistent priority queue map:
 * - Preserves sparse keyframe jobs across scroll events
 * - Merges/promotes existing queued jobs cleanly
 * - Prunes only out-of-window transient local jobs
 * - Adapts ahead runway stride and velocity lead to current scroll speed & throughput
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
  isRetryExhausted: (idx: number) => boolean;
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
  const maxLocalRetentionRadius = Math.max(profile.forwardWindow * Math.max(1, Math.min(stride, 4)), 36);

  // Prune stale or already satisfied transient jobs, preserving any keyframe membership across promotions
  for (const [idx, job] of queueMap.entries()) {
    if (cacheHas(idx) || inFlightHas(idx) || isRetryExhausted(idx)) {
      queueMap.delete(idx);
      continue;
    }

    if (keyframePlan.set.has(idx)) {
      job.priority = JobPriority.KEYFRAME;
      job.role = 'keyframe';
      job.distance = Math.abs(idx - target);
      continue;
    }

    if (!canRetry(idx, idx === target)) {
      queueMap.delete(idx);
      continue;
    }

    const dist = Math.abs(idx - target);
    if (dist > maxLocalRetentionRadius) {
      queueMap.delete(idx);
      continue;
    }

    // Demote previously urgent non-target jobs so the new target cleanly takes P0
    job.distance = dist;
    job.priority = JobPriority.REFINE;
    job.role = 'refine';
  }

  const upsert = (index: number, priority: JobPriority, role: JobRole) => {
    if (index < 0 || index > LAST_FRAME_INDEX) return;
    const isTarget = index === target;
    if (cacheHas(index) || inFlightHas(index) || isRetryExhausted(index)) return;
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

  // P0: Exact current target frame when idle/slow, OR predictive lead anchor during sustained fast scroll
  // so downloaded frames land at/just behind target when they finish RTT ms later instead of behind it.
  const effectiveLead = !isSettling && leadFrames > 0 ? clamp(target + direction * leadFrames, 0, LAST_FRAME_INDEX) : target;
  upsert(effectiveLead, JobPriority.TARGET, 'target');
  if (effectiveLead !== target) {
    // Keep exact target at RUNWAY priority so pauses/short scrolls never miss it
    upsert(target, JobPriority.RUNWAY, 'runway');
  }

  // P1: Immediate travel-direction runway using adaptive stride ahead of lead anchor
  if (stride === 1) {
    const immediateAhead = Math.min(4, aheadSlots);
    for (let s = 1; s <= immediateAhead; s++) {
      upsert(target + direction * s, JobPriority.RUNWAY, 'runway');
    }
    for (let s = immediateAhead + 1; s <= aheadSlots; s++) {
      upsert(target + direction * s, JobPriority.REFINE, 'refine');
    }
  } else {
    const runwayOrigin = effectiveLead;
    const alignedStart =
      direction > 0
        ? Math.ceil((runwayOrigin + 1) / stride) * stride
        : Math.floor((runwayOrigin - 1) / stride) * stride;
    for (let step = 0; step < aheadSlots; step++) {
      const candidate = alignedStart + direction * step * stride;
      if (candidate < 0 || candidate > LAST_FRAME_INDEX) break;
      upsert(candidate, step < 3 ? JobPriority.RUNWAY : JobPriority.REFINE, step < 3 ? 'runway' : 'refine');
    }
  }

  // P2: Reverse-direction buffer supports instant upward/downward reversals
  const immediateReverse = Math.min(4, reverseSlots);
  for (let s = 1; s <= immediateReverse; s++) {
    upsert(target - direction * s, JobPriority.REVERSE, 'reverse');
  }
  for (let s = immediateReverse + 1; s <= reverseSlots; s++) {
    upsert(target - direction * s, JobPriority.REFINE, 'refine');
  }

  // P3: Sparse global keyframe ladder (seeded immediately, preserved non-destructively)
  if (includeKeyframes && profile.allowBackgroundWarmup) {
    for (const k of keyframePlan.bisected) {
      upsert(k, JobPriority.KEYFRAME, 'keyframe');
    }
  }

  // P4 / P5: Dense local neighborhood backfill on slow scroll or settle
  if (isSettling || allowDenseRefinement || stride === 1) {
    const backfillRadius = isSettling ? 8 : 4;
    for (let d = 1; d <= backfillRadius; d++) {
      upsert(target + direction * d, JobPriority.REFINE, 'refine');
      upsert(target - direction * d, JobPriority.BACKGROUND, 'background');
    }
  }
}

/**
 * Pick next queued job fairly:
 * - P0 (TARGET) and urgent P1 (RUNWAY within <= 3 frames) always go first.
 * - Allow 1 concurrent background keyframe slot when keyframes are incomplete,
 *   concurrency >= 3, and no urgent uncached P0 target is blocked waiting.
 */
export function pickNextQueuedJob(params: {
  queueMap: Map<number, QueuedFrameJob>;
  inFlight: Iterable<InFlightSnapshot>;
  target: number;
  allowKeyframesNow: boolean;
  canRetry: (idx: number, isTarget: boolean) => boolean;
}): QueuedFrameJob | null {
  const { queueMap, inFlight, target, allowKeyframesNow, canRetry } = params;
  if (queueMap.size === 0) return null;

  let activeKeyframeCount = 0;
  let targetInFlight = false;
  for (const req of inFlight) {
    if (req.role === 'keyframe' || req.isKeyframe) activeKeyframeCount += 1;
    if (req.index === target) targetInFlight = true;
  }

  const urgentJob = queueMap.get(target);
  if (urgentJob && !targetInFlight && canRetry(target, true)) {
    return urgentJob;
  }

  let bestUrgent: QueuedFrameJob | null = null;
  let bestKeyframe: QueuedFrameJob | null = null;

  for (const job of queueMap.values()) {
    if (!canRetry(job.index, job.index === target)) continue;

    if (job.role === 'keyframe') {
      if (!allowKeyframesNow) continue;
      if (
        !bestKeyframe ||
        job.ladderOrder < bestKeyframe.ladderOrder ||
        (job.ladderOrder === bestKeyframe.ladderOrder && job.distance < bestKeyframe.distance)
      ) {
        bestKeyframe = job;
      }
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

  // P1 urgent landing frames (distance <= 4) take precedence; beyond that, reserve 1 slot for sparse keyframes
  if (
    allowKeyframesNow &&
    bestKeyframe &&
    activeKeyframeCount === 0 &&
    (!bestUrgent || bestUrgent.priority >= JobPriority.REVERSE || bestUrgent.distance > 4)
  ) {
    return bestKeyframe;
  }

  // True priority enforcement: P3 sparse keyframes always outrank P4 refine and P5 background work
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

/**
 * Intelligent velocity- and state-aware cancellation selector:
 * Only cancels genuinely obsolete unresponded FETCHING requests outside an expanded horizon
 * when concurrency slots are full and urgent work needs a slot.
 * Never cancels RESPONSE_RECEIVED, DECODING, sparse keyframes, target neighbors, or young requests.
 */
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
    minProtectMs ?? (isSettled ? 380 : Math.max(600, Math.round(clamp(ewmaLoadMs, 150, 1200) * 0.95)));
  const ewmaSec = clamp(ewmaLoadMs / 1000, 0.1, 1.0);
  const behindHorizon = Math.max(
    48,
    profile.reverseWindow * 3 + Math.round(velocityFramesPerSec * ewmaSec * 1.15)
  );
  const aheadHorizon = Math.max(
    64,
    Math.round(profile.forwardWindow * 2 + velocityFramesPerSec * Math.max(0.55, ewmaSec))
  );
  const candidates: Array<{ index: number; obsolescenceScore: number }> = [];

  for (const req of inFlight) {
    // Only cancel raw FETCHING requests before HTTP headers/body arrive
    if (req.state !== 'FETCHING' || req.responseReceivedAt !== null) continue;
    // Never abort protected structural keyframes, active target neighborhood, or displayed frame
    if (req.isKeyframe || req.role === 'keyframe') continue;
    if (req.index === target || req.index === displayed || Math.abs(req.index - target) <= 3) continue;
    if (req.index === 0 && displayed < 0) continue;

    // Protect healthy in-flight requests until realistic network RTT has elapsed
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
 * Directional monotonic fallback selector:
 * - Exact cached match always wins.
 * - While scrolling monotonically forward (displayed <= target), only selects k in [displayed, target].
 * - While scrolling monotonically reverse (displayed >= target), only selects k in [target, displayed].
 * - Safely recovers when displayed lags on the opposite side of target after a direction reversal.
 */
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

  // Monotonic forward progression: [displayed, target]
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

  // Monotonic reverse progression: [target, displayed]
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

  // Cross-direction recovery:
  // Hold briefly only for tight <=12-frame crossovers so micro-reversals stay smooth;
  // for larger jumps (reloads, hash resets, fast jumps past displayed) or settled states,
  // recover onto the trailing side of target immediately.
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
 * Intelligent cache eviction:
 * - HARD protects displayed, target, and currently-drawing frame
 * - Strongly protects active local/runway buffers and sparse keyframes
 * - Does not permanently pin endpoints (0 / 959) above active playback needs
 */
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

  let bestKeyframeFallback: number | null = null;
  let bestKeyframeScore = -Infinity;

  for (const [key, lastUsed] of entries) {
    // Hard render safety protections
    if (key === displayed || key === target || key === drawing) continue;

    const signedDiff = (key - target) * direction;
    const dist = Math.abs(key - target);
    const inImmediateLocal = dist <= 6;
    const inRunwayBuffer =
      (signedDiff > 0 && signedDiff <= Math.min(12, profile.forwardWindow)) ||
      (signedDiff < 0 && -signedDiff <= Math.min(8, profile.reverseWindow));
    const isSparseKeyframe = keyframeSet.has(key);

    const ageScore = (lruClock - lastUsed) * 0.05;
    const score = dist + ageScore + (signedDiff < 0 ? 15 : 0);

    if (inImmediateLocal || inRunwayBuffer || isSparseKeyframe) {
      // Reserve as fallback only if cache is completely saturated with protected entries
      const protectedScore = score - (inImmediateLocal ? 1000 : inRunwayBuffer ? 500 : 250);
      if (protectedScore > bestKeyframeScore) {
        bestKeyframeScore = protectedScore;
        bestKeyframeFallback = key;
      }
      continue;
    }

    if (score > bestUnprotectedScore) {
      bestUnprotectedScore = score;
      bestUnprotected = key;
    }
  }

  return bestUnprotected ?? bestKeyframeFallback;
}
