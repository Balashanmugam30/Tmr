import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useLenis } from '@/layouts/RootLayout';
import {
  TOTAL_FRAMES,
  LAST_FRAME_INDEX,
  MAX_RETRIES_PER_FRAME,
  JobPriority,
  type RequestState,
  type JobRole,
  type QueuedFrameJob,
  type HeroTierProfile,
  type HeroGeometry,
  type KeyframePlan,
  clamp,
  getFrameUrl,
  detectHeroProfile,
  computeHeroGeometry,
  buildKeyframePlan,
  estimateThroughputFramesPerSec,
  computeAdaptiveStride,
  computeVelocityLeadFrames,
  updatePriorityQueue,
  pickNextQueuedJob,
  selectRequestsToCancel,
  selectRenderFrame,
  selectEvictionCandidate,
} from './heroEngine';

type DecodedFrameMedia = ImageBitmap | HTMLImageElement;

interface CachedFrameEntry {
  media: DecodedFrameMedia;
  lastUsed: number;
}

interface ActiveRequestRecord {
  requestId: number;
  index: number;
  role: JobRole;
  state: RequestState;
  isKeyframe: boolean;
  controller: AbortController;
  startedAt: number;
  responseReceivedAt: number | null;
  timeoutMs: number;
  timeoutId: number | null;
  cancelReason: 'none' | 'obsolete' | 'timeout' | 'unmount';
}

interface RetryRecord {
  count: number;
  nextRetryAt: number;
  lastFailedAt: number;
}

const REQUEST_DEDUP_RETRY_WINDOW_MS = 15000;

function getMediaDimensions(media: DecodedFrameMedia): { width: number; height: number } {
  if ('naturalWidth' in media) {
    return { width: media.naturalWidth, height: media.naturalHeight };
  }
  return { width: media.width, height: media.height };
}

function disposeMedia(media: DecodedFrameMedia): void {
  if ('close' in media && typeof media.close === 'function') {
    try {
      media.close();
    } catch {
      // Ignore already-closed bitmaps during unmount or rapid scrub eviction.
    }
  }
}

function isCancelledOrAborted(record: ActiveRequestRecord): boolean {
  return record.cancelReason !== 'none' || record.controller.signal.aborted;
}

function shouldExposeTelemetry(): boolean {
  const metaEnv = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
  if (metaEnv?.DEV) return true;
  if (typeof window === 'undefined') return false;
  const win = window as unknown as Record<string, unknown>;
  if (Boolean(win.__TMR_HERO_DEBUG__)) return true;
  try {
    return new URLSearchParams(window.location.search).get('heroDebug') === '1';
  } catch {
    return false;
  }
}

export const ScrollyHero: React.FC = () => {
  const { lenis } = useLenis();
  const containerRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);

  const [hasDrawnCanvasFrame, setHasDrawnCanvasFrame] = useState(false);
  const [activeStateIndex, setActiveStateIndex] = useState(0);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [isReducedMotion, setIsReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  // Engine runtime refs (zero React re-renders per scroll frame)
  const profileRef = useRef<HeroTierProfile>(detectHeroProfile());
  const keyframePlanRef = useRef<KeyframePlan>(buildKeyframePlan(profileRef.current.keyframeStride));
  const cacheRef = useRef<Map<number, CachedFrameEntry>>(new Map());
  const inFlightRef = useRef<Map<number, ActiveRequestRecord>>(new Map());
  const queueMapRef = useRef<Map<number, QueuedFrameJob>>(new Map());
  const retryMapRef = useRef<Map<number, RetryRecord>>(new Map());
  const requestedBeforeSetRef = useRef<Set<number>>(new Set());

  const lruClockRef = useRef(0);
  const nextRequestIdRef = useRef(0);
  const targetFrameRef = useRef(0);
  const displayedFrameRef = useRef(-1);
  const drawingFrameRef = useRef(-1);
  const scrollDirectionRef = useRef<1 | -1>(1);
  const lastRawProgressRef = useRef(0);
  const lastHeroProgressRef = useRef(0);
  const activeStateRef = useRef(0);
  const hasScrolledRef = useRef(false);
  const hasDrawnRef = useRef(false);
  const isSettledRef = useRef(true);
  const isNearViewportRef = useRef(true);
  const isMountedRef = useRef(true);

  const drawRafIdRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const watchdogTimerRef = useRef<number | null>(null);
  const retryWakeTimerRef = useRef<number | null>(null);
  const resizeRefreshRafRef = useRef<number | null>(null);

  // Scroll velocity & EWMA loader throughput estimators
  const velocityFramesPerSecRef = useRef(0);
  const velocityPxPerSecRef = useRef(0);
  const adaptiveStrideRef = useRef<1 | 2 | 4 | 8>(1);
  const lastVelocitySampleRef = useRef({ at: 0, scrollY: 0, target: 0 });
  const lastObsoleteCancelAtRef = useRef(0);
  const ewmaLoadMsRef = useRef(profileRef.current.isSlowNetwork ? 650 : profileRef.current.useMobileFrames ? 280 : 140);

  // Cached geometry measured only in ResizeObserver (zero scroll-time layout reads)
  const geometryRef = useRef<HeroGeometry>({
    containerTop: 0,
    containerHeight: 1,
    viewportHeight: 1,
    totalScrollSpan: 1,
    heroTravelPx: 1,
    exitHoldPx: 1,
    sequenceEnd: 0.85,
    canvasCssWidth: 0,
    canvasCssHeight: 0,
    dpr: 1,
  });

  // Lightweight instrumentation counters
  const statsRef = useRef({
    fetchStarted: 0,
    fetchCompleted: 0,
    fetchTimedOut: 0,
    fetchAborted: 0,
    decodeStarted: 0,
    decodeCompleted: 0,
    totalDecodeMs: 0,
    cacheHitCount: 0,
    exactDrawCount: 0,
    fallbackDrawCount: 0,
    lastFallbackFrame: -1,
    fallbackDistance: 0,
    lastDrawDelta: 0,
    lastDrawTimestamp: 0,
    duplicateRequestCount: 0,
    retryCount: 0,
    highestQueuePriority: JobPriority.BACKGROUND as number,
  });

  const canRetryFrame = useCallback((index: number, isTarget: boolean): boolean => {
    const rec = retryMapRef.current.get(index);
    if (!rec) return true;
    const now = performance.now();
    if (now - rec.lastFailedAt > REQUEST_DEDUP_RETRY_WINDOW_MS) {
      retryMapRef.current.delete(index);
      return true;
    }
    if (rec.count > MAX_RETRIES_PER_FRAME) return false;
    // Allow immediate recovery attempt if frame is currently the exact target on first failure
    if (isTarget && rec.count === 1 && now - rec.lastFailedAt >= 120) {
      return true;
    }
    return now >= rec.nextRetryAt;
  }, []);

  const isRetryExhausted = useCallback((index: number): boolean => {
    const rec = retryMapRef.current.get(index);
    if (!rec) return false;
    if (performance.now() - rec.lastFailedAt > REQUEST_DEDUP_RETRY_WINDOW_MS) {
      retryMapRef.current.delete(index);
      return false;
    }
    return rec.count > MAX_RETRIES_PER_FRAME;
  }, []);

  const drawMediaToCanvas = useCallback((frameIndex: number, isExactMatch: boolean): boolean => {
    const canvas = canvasRef.current;
    const entry = cacheRef.current.get(frameIndex);
    if (!canvas || !entry) return false;

    const ctx = ctxRef.current ?? canvas.getContext('2d', { alpha: false });
    if (!ctx) return false;
    ctxRef.current = ctx;

    const { width: mediaW, height: mediaH } = getMediaDimensions(entry.media);
    if (mediaW <= 0 || mediaH <= 0) return false;

    const cw = canvas.width;
    const ch = canvas.height;
    if (cw <= 0 || ch <= 0) return false;

    const canvasRatio = cw / ch;
    const imgRatio = mediaW / mediaH;
    let drawWidth: number;
    let drawHeight: number;
    let offsetX: number;
    let offsetY: number;

    if (canvasRatio > imgRatio) {
      drawWidth = cw;
      drawHeight = cw / imgRatio;
      offsetX = 0;
      offsetY = (ch - drawHeight) * 0.5;
    } else {
      drawHeight = ch;
      drawWidth = ch * imgRatio;
      offsetX = (cw - drawWidth) * 0.5;
      offsetY = 0;
    }

    const prevDisp = displayedFrameRef.current;
    drawingFrameRef.current = frameIndex;
    try {
      ctx.drawImage(entry.media, offsetX, offsetY, drawWidth, drawHeight);
    } catch {
      // Defensive recovery if a bitmap ever became invalid externally
      drawingFrameRef.current = -1;
      cacheRef.current.delete(frameIndex);
      disposeMedia(entry.media);
      return false;
    }
    drawingFrameRef.current = -1;

    entry.lastUsed = ++lruClockRef.current;
    displayedFrameRef.current = frameIndex;
    statsRef.current.lastDrawDelta = prevDisp >= 0 ? frameIndex - prevDisp : 0;
    statsRef.current.lastDrawTimestamp = Number(performance.now().toFixed(2));

    if (isExactMatch) {
      statsRef.current.exactDrawCount += 1;
      statsRef.current.fallbackDistance = 0;
    } else {
      statsRef.current.fallbackDrawCount += 1;
      statsRef.current.lastFallbackFrame = frameIndex;
      statsRef.current.fallbackDistance = Math.abs(targetFrameRef.current - frameIndex);
    }

    if (!hasDrawnRef.current) {
      hasDrawnRef.current = true;
      setHasDrawnCanvasFrame(true);
    }

    return true;
  }, []);

  const scheduleDraw = useCallback(() => {
    if (!isMountedRef.current || drawRafIdRef.current !== null) return;

    drawRafIdRef.current = window.requestAnimationFrame(() => {
      drawRafIdRef.current = null;
      if (!isMountedRef.current) return;

      const target = targetFrameRef.current;
      const displayed = displayedFrameRef.current;
      const { frameIndex, isExact } = selectRenderFrame({
        target,
        displayed,
        direction: scrollDirectionRef.current,
        isSettled: isSettledRef.current,
        cacheKeys: cacheRef.current.keys(),
      });

      if (frameIndex === null || frameIndex === displayed) {
        return;
      }

      if (isExact) {
        statsRef.current.cacheHitCount += 1;
      }
      drawMediaToCanvas(frameIndex, isExact);
    });
  }, [drawMediaToCanvas]);

  const evictCacheIfNeeded = useCallback(() => {
    const cache = cacheRef.current;
    const limit = profileRef.current.maxCacheSize;
    if (cache.size < limit) return;

    const lruSnapshot = () => {
      const pairs: Array<[number, number]> = [];
      for (const [k, entry] of cache.entries()) {
        pairs.push([k, entry.lastUsed]);
      }
      return pairs;
    };

    while (cache.size >= limit) {
      const evictKey = selectEvictionCandidate({
        entries: lruSnapshot(),
        lruClock: lruClockRef.current,
        target: targetFrameRef.current,
        displayed: displayedFrameRef.current,
        drawing: drawingFrameRef.current,
        direction: scrollDirectionRef.current,
        profile: profileRef.current,
        keyframeSet: keyframePlanRef.current.set,
      });

      if (evictKey === null) break;

      const doomed = cache.get(evictKey);
      cache.delete(evictKey);
      if (
        doomed &&
        evictKey !== displayedFrameRef.current &&
        evictKey !== drawingFrameRef.current
      ) {
        queueMicrotask(() => disposeMedia(doomed.media));
      }
    }
  }, []);

  const loadSingleFrame = useCallback(
    async (record: ActiveRequestRecord): Promise<DecodedFrameMedia> => {
      const { index, controller } = record;
      const signal = controller.signal;
      const url = getFrameUrl(index, profileRef.current.useMobileFrames);

      if (typeof createImageBitmap === 'function') {
        const response = await fetch(url, {
          signal,
          credentials: 'same-origin',
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} loading frame ${index}`);
        }
        if (isCancelledOrAborted(record)) {
          throw new DOMException('Aborted after headers', 'AbortError');
        }
        record.state = 'RESPONSE_RECEIVED';
        record.responseReceivedAt = performance.now();

        const blob = await response.blob();
        if (isCancelledOrAborted(record)) {
          throw new DOMException('Aborted before decode', 'AbortError');
        }

        record.state = 'DECODING';
        statsRef.current.decodeStarted += 1;
        return await createImageBitmap(blob);
      }

      return await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';

        const onAbort = () => {
          img.src = '';
          reject(new DOMException('Aborted image decode', 'AbortError'));
        };

        if (signal.aborted) {
          onAbort();
          return;
        }

        signal.addEventListener('abort', onAbort, { once: true });
        img.onload = async () => {
          try {
            record.state = 'RESPONSE_RECEIVED';
            record.responseReceivedAt = performance.now();
            record.state = 'DECODING';
            statsRef.current.decodeStarted += 1;
            if (typeof img.decode === 'function') {
              await img.decode();
            }
            signal.removeEventListener('abort', onAbort);
            resolve(img);
          } catch (err) {
            signal.removeEventListener('abort', onAbort);
            reject(err);
          }
        };
        img.onerror = () => {
          signal.removeEventListener('abort', onAbort);
          reject(new Error(`Image load error for frame ${index}`));
        };
        img.src = url;
      });
    },
    []
  );

  const pumpQueueRef = useRef<() => void>(() => {});

  const scheduleWatchdog = useCallback(() => {
    if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
    if (!isMountedRef.current || inFlightRef.current.size === 0) return;

    const now = performance.now();
    let earliestRemaining = Infinity;
    for (const rec of inFlightRef.current.values()) {
      const deadline = rec.startedAt + rec.timeoutMs + 250;
      const rem = deadline - now;
      if (rem < earliestRemaining) {
        earliestRemaining = rem;
      }
    }

    const delay = clamp(Math.ceil(earliestRemaining), 150, 7500);
    watchdogTimerRef.current = window.setTimeout(() => {
      watchdogTimerRef.current = null;
      if (!isMountedRef.current) return;

      const checkNow = performance.now();
      let recovered = false;
      for (const [idx, rec] of inFlightRef.current.entries()) {
        if (checkNow - rec.startedAt > rec.timeoutMs + 200) {
          rec.cancelReason = 'timeout';
          rec.state = 'FAILED';
          if (rec.timeoutId !== null) {
            window.clearTimeout(rec.timeoutId);
            rec.timeoutId = null;
          }
          rec.controller.abort();
          inFlightRef.current.delete(idx);
          statsRef.current.fetchTimedOut += 1;

          const prevRetry = retryMapRef.current.get(idx);
          const count = (prevRetry?.count ?? 0) + 1;
          statsRef.current.retryCount += 1;
          retryMapRef.current.set(idx, {
            count,
            lastFailedAt: checkNow,
            nextRetryAt: checkNow + (count === 1 ? 450 : 1800),
          });
          recovered = true;
        }
      }

      if (recovered) {
        pumpQueueRef.current();
      } else if (inFlightRef.current.size > 0) {
        scheduleWatchdog();
      }
    }, delay);
  }, []);

  const scheduleCooldownWakeup = useCallback(() => {
    if (retryWakeTimerRef.current !== null) {
      window.clearTimeout(retryWakeTimerRef.current);
      retryWakeTimerRef.current = null;
    }
    if (!isMountedRef.current || queueMapRef.current.size === 0) return;

    const now = performance.now();
    let minWait = Infinity;
    for (const job of queueMapRef.current.values()) {
      const rec = retryMapRef.current.get(job.index);
      if (rec && rec.count <= MAX_RETRIES_PER_FRAME && rec.nextRetryAt > now) {
        minWait = Math.min(minWait, rec.nextRetryAt - now);
      }
    }

    if (Number.isFinite(minWait)) {
      retryWakeTimerRef.current = window.setTimeout(() => {
        retryWakeTimerRef.current = null;
        pumpQueueRef.current();
      }, clamp(Math.ceil(minWait) + 20, 120, 2500));
    }
  }, []);

  const cancelRequestRecord = useCallback(
    (record: ActiveRequestRecord, reason: 'obsolete' | 'timeout') => {
      if (record.state === 'CANCELLED' || record.state === 'READY' || record.state === 'FAILED') {
        return;
      }
      record.cancelReason = reason;
      record.state = reason === 'timeout' ? 'FAILED' : 'CANCELLED';

      if (record.timeoutId !== null) {
        window.clearTimeout(record.timeoutId);
        record.timeoutId = null;
      }

      if (inFlightRef.current.get(record.index) === record) {
        inFlightRef.current.delete(record.index);
      }

      if (reason === 'timeout') {
        const now = performance.now();
        const prevRetry = retryMapRef.current.get(record.index);
        const count = (prevRetry?.count ?? 0) + 1;
        statsRef.current.fetchTimedOut += 1;
        statsRef.current.retryCount += 1;
        retryMapRef.current.set(record.index, {
          count,
          lastFailedAt: now,
          nextRetryAt: now + (count === 1 ? 450 : 1800),
        });
      } else {
        statsRef.current.fetchAborted += 1;
      }

      record.controller.abort();
    },
    []
  );

  const pumpQueue = useCallback(() => {
    if (!isMountedRef.current) return;

    const profile = profileRef.current;
    // Dynamically adapt concurrency on genuinely constrained pipes/CPUs so active frames land faster
    const ewma = ewmaLoadMsRef.current;
    const maxConcurrency = profile.useMobileFrames
      ? ewma > 650
        ? Math.min(profile.concurrency, 3)
        : profile.concurrency
      : ewma > 950
        ? Math.min(profile.concurrency, 4)
        : profile.concurrency;
    const inFlight = inFlightRef.current;
    const queueMap = queueMapRef.current;
    const target = targetFrameRef.current;
    const allowKeyframesNow =
      profile.allowBackgroundWarmup && (isNearViewportRef.current || lastRawProgressRef.current < 1);

    // Pause idle background warmup only once section is completely offscreen below fold and target is ready
    const targetAlreadyReadyOrLoading =
      cacheRef.current.has(target) || inFlight.has(target) || queueMap.get(target)?.priority === JobPriority.TARGET;

    // Velocity- and latency-aware cancellation ONLY when all slots are occupied AND urgent work needs a slot,
    // rate-limited during active motion to avoid HTTP/2 RST_STREAM congestion against edge servers.
    if (inFlight.size >= maxConcurrency) {
      const targetWaiting =
        !cacheRef.current.has(target) && !inFlight.has(target) && queueMap.has(target);
      let urgentRunwayWaiting = false;
      if (!targetWaiting) {
        for (const job of queueMap.values()) {
          if (job.priority <= JobPriority.RUNWAY && job.distance <= 3) {
            urgentRunwayWaiting = true;
            break;
          }
        }
      }

      const cancelNow = performance.now();
      const canCancelObsoleteNow =
        isSettledRef.current || cancelNow - lastObsoleteCancelAtRef.current >= 240;

      if ((targetWaiting || urgentRunwayWaiting) && canCancelObsoleteNow) {
        const toCancel = selectRequestsToCancel({
          inFlight: inFlight.values(),
          target,
          displayed: displayedFrameRef.current,
          direction: scrollDirectionRef.current,
          velocityFramesPerSec: velocityFramesPerSecRef.current,
          ewmaLoadMs: ewma,
          isSettled: isSettledRef.current,
          hasUrgentQueued: true,
          profile,
          now: cancelNow,
          maxToCancel: isSettledRef.current ? 2 : 1,
        });
        if (toCancel.length > 0) {
          lastObsoleteCancelAtRef.current = cancelNow;
          for (const cancelIdx of toCancel) {
            const rec = inFlight.get(cancelIdx);
            if (rec) {
              cancelRequestRecord(rec, 'obsolete');
            }
          }
        }
      }
    }

    while (inFlight.size < maxConcurrency && queueMap.size > 0) {
      const nextJob = pickNextQueuedJob({
        queueMap,
        inFlight: inFlight.values(),
        target,
        allowKeyframesNow,
        canRetry: canRetryFrame,
      });

      if (!nextJob) {
        scheduleCooldownWakeup();
        break;
      }

      if (!isNearViewportRef.current && nextJob.priority >= JobPriority.KEYFRAME && targetAlreadyReadyOrLoading) {
        break;
      }

      const idx = nextJob.index;
      queueMap.delete(idx);

      if (cacheRef.current.has(idx) || inFlight.has(idx) || isRetryExhausted(idx)) {
        continue;
      }

      if (requestedBeforeSetRef.current.has(idx)) {
        statsRef.current.duplicateRequestCount += 1;
      } else {
        requestedBeforeSetRef.current.add(idx);
      }

      const controller = new AbortController();
      const requestId = ++nextRequestIdRef.current;
      const startedAt = performance.now();
      const adaptiveTimeout =
        profile.requestTimeoutMs + (nextJob.priority >= JobPriority.KEYFRAME ? 1200 : 0);

      const record: ActiveRequestRecord = {
        requestId,
        index: idx,
        role: nextJob.role,
        state: 'FETCHING',
        isKeyframe: keyframePlanRef.current.set.has(idx),
        controller,
        startedAt,
        responseReceivedAt: null,
        timeoutMs: adaptiveTimeout,
        timeoutId: null,
        cancelReason: 'none',
      };

      record.timeoutId = window.setTimeout(() => {
        if (!isMountedRef.current || inFlightRef.current.get(idx) !== record) return;
        cancelRequestRecord(record, 'timeout');
        pumpQueueRef.current();
      }, adaptiveTimeout);

      inFlight.set(idx, record);
      statsRef.current.fetchStarted += 1;
      statsRef.current.highestQueuePriority = nextJob.priority;

      const decodeStart = performance.now();
      loadSingleFrame(record)
        .then((media) => {
          if (
            !isMountedRef.current ||
            record.state === 'CANCELLED' ||
            record.state === 'FAILED' ||
            controller.signal.aborted
          ) {
            disposeMedia(media);
            return;
          }

          const completedAt = performance.now();
          const loadDuration = completedAt - startedAt;
          ewmaLoadMsRef.current = ewmaLoadMsRef.current * 0.78 + loadDuration * 0.22;

          record.state = 'READY';
          statsRef.current.fetchCompleted += 1;
          statsRef.current.decodeCompleted += 1;
          statsRef.current.totalDecodeMs += completedAt - decodeStart;
          retryMapRef.current.delete(idx);

          evictCacheIfNeeded();
          cacheRef.current.set(idx, {
            media,
            lastUsed: ++lruClockRef.current,
          });

          const currentTarget = targetFrameRef.current;
          const displayed = displayedFrameRef.current;
          if (idx === currentTarget || idx !== displayed) {
            scheduleDraw();
          }
        })
        .catch((err: unknown) => {
          if (record.cancelReason === 'obsolete' || record.cancelReason === 'timeout' || record.cancelReason === 'unmount') {
            return;
          }
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          record.state = 'FAILED';
          const failNow = performance.now();
          const prevRetry = retryMapRef.current.get(idx);
          const count = (prevRetry?.count ?? 0) + 1;
          statsRef.current.retryCount += 1;
          retryMapRef.current.set(idx, {
            count,
            lastFailedAt: failNow,
            nextRetryAt: failNow + (count === 1 ? 450 : 1800),
          });
        })
        .finally(() => {
          if (record.timeoutId !== null) {
            window.clearTimeout(record.timeoutId);
            record.timeoutId = null;
          }
          if (inFlightRef.current.get(idx) === record) {
            inFlightRef.current.delete(idx);
          }
          if (isMountedRef.current) {
            pumpQueueRef.current();
          }
        });
    }

    if (inFlight.size > 0) {
      scheduleWatchdog();
    } else if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, [
    cancelRequestRecord,
    canRetryFrame,
    evictCacheIfNeeded,
    isRetryExhausted,
    loadSingleFrame,
    scheduleCooldownWakeup,
    scheduleDraw,
    scheduleWatchdog,
  ]);

  pumpQueueRef.current = pumpQueue;

  const scheduleAroundTarget = useCallback(
    (
      target: number,
      options: { includeKeyframes: boolean; isSettling: boolean; allowDenseRefinement: boolean }
    ) => {
      const profile = profileRef.current;
      const throughput = estimateThroughputFramesPerSec(profile, ewmaLoadMsRef.current);
      const stride = options.isSettling
        ? 1
        : computeAdaptiveStride(velocityFramesPerSecRef.current, throughput);
      adaptiveStrideRef.current = stride;
      const leadFrames = computeVelocityLeadFrames({
        velocityFramesPerSec: velocityFramesPerSecRef.current,
        ewmaLoadMs: ewmaLoadMsRef.current,
        stride,
        isSettling: options.isSettling,
      });

      updatePriorityQueue({
        queueMap: queueMapRef.current,
        target,
        direction: scrollDirectionRef.current,
        stride,
        leadFrames,
        profile,
        keyframePlan: keyframePlanRef.current,
        cacheHas: (idx) => cacheRef.current.has(idx),
        inFlightHas: (idx) => inFlightRef.current.has(idx),
        canRetry: canRetryFrame,
        isRetryExhausted,
        includeKeyframes: options.includeKeyframes,
        isSettling: options.isSettling,
        allowDenseRefinement: options.allowDenseRefinement,
      });

      pumpQueue();
    },
    [canRetryFrame, isRetryExhausted, pumpQueue]
  );

  const scheduleSettlePass = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      if (!isMountedRef.current || isReducedMotion) return;

      isSettledRef.current = true;
      velocityFramesPerSecRef.current = 0;
      velocityPxPerSecRef.current = 0;
      adaptiveStrideRef.current = 1;

      scheduleDraw();
      scheduleAroundTarget(targetFrameRef.current, {
        includeKeyframes: true,
        isSettling: true,
        allowDenseRefinement: true,
      });
    }, 115);
  }, [isReducedMotion, scheduleAroundTarget, scheduleDraw]);

  const syncScrollPosition = useCallback(
    (scrollYInput?: number) => {
      if (isReducedMotion) return;

      const geo = geometryRef.current;
      const scrollY = typeof scrollYInput === 'number' ? scrollYInput : window.scrollY;
      const offsetY = scrollY - geo.containerTop;

      const rawProgress = clamp(offsetY / geo.totalScrollSpan, 0, 1);
      const heroProgress = clamp(offsetY / geo.heroTravelPx, 0, 1);

      lastRawProgressRef.current = rawProgress;
      lastHeroProgressRef.current = heroProgress;

      if (!hasScrolledRef.current && scrollY > 40) {
        hasScrolledRef.current = true;
        setHasScrolled(true);
      }

      const nextTarget = clamp(Math.round(heroProgress * LAST_FRAME_INDEX), 0, LAST_FRAME_INDEX);
      const prevTarget = targetFrameRef.current;

      const now = performance.now();
      const prevSample = lastVelocitySampleRef.current;
      const dtMs = now - prevSample.at;

      if (dtMs >= 4) {
        if (prevSample.at > 0 && dtMs < 240) {
          const dtSec = Math.max(0.016, dtMs / 1000);
          const instPx = Math.abs(scrollY - prevSample.scrollY) / dtSec;
          const instFrames = Math.abs(nextTarget - prevSample.target) / dtSec;
          velocityPxPerSecRef.current = velocityPxPerSecRef.current * 0.55 + instPx * 0.45;
          velocityFramesPerSecRef.current = velocityFramesPerSecRef.current * 0.55 + instFrames * 0.45;
        } else if (dtMs >= 240) {
          velocityPxPerSecRef.current = 0;
          velocityFramesPerSecRef.current = 0;
        }
        lastVelocitySampleRef.current = { at: now, scrollY, target: nextTarget };
      }

      if (nextTarget !== prevTarget) {
        const nextDir: 1 | -1 = nextTarget > prevTarget ? 1 : -1;
        const directionChanged = nextDir !== scrollDirectionRef.current;
        scrollDirectionRef.current = nextDir;
        targetFrameRef.current = nextTarget;
        isSettledRef.current = false;

        if (cacheRef.current.has(nextTarget)) {
          statsRef.current.cacheHitCount += 1;
        }

        scheduleDraw();
        scheduleAroundTarget(nextTarget, {
          includeKeyframes: directionChanged,
          isSettling: false,
          allowDenseRefinement: adaptiveStrideRef.current === 1,
        });
        scheduleSettlePass();
      } else if (displayedFrameRef.current !== nextTarget) {
        if (cacheRef.current.has(nextTarget)) {
          scheduleDraw();
        }
        scheduleSettlePass();
      }

      // Update active editorial overlay state (01..05) across 0..1 of heroProgress
      let nextState = 0;
      if (heroProgress >= 0.80) nextState = 4;
      else if (heroProgress >= 0.60) nextState = 3;
      else if (heroProgress >= 0.40) nextState = 2;
      else if (heroProgress >= 0.20) nextState = 1;

      if (nextState !== activeStateRef.current) {
        activeStateRef.current = nextState;
        setActiveStateIndex(nextState);
      }

      // Direct GPU compositor exit blend once ManifestoSection begins entering viewport (>sequenceEnd of totalSpan)
      if (stickyRef.current) {
        const seqEnd = geo.sequenceEnd;
        if (rawProgress <= seqEnd) {
          if (stickyRef.current.style.opacity !== '') stickyRef.current.style.opacity = '';
          if (stickyRef.current.style.transform !== '') stickyRef.current.style.transform = '';
        } else {
          const exitProgress = clamp((rawProgress - seqEnd) / Math.max(0.01, 1 - seqEnd), 0, 1);
          const opacity = 1 - exitProgress * 0.72;
          const scale = 1 - exitProgress * 0.045;
          stickyRef.current.style.opacity = opacity.toFixed(3);
          stickyRef.current.style.transform = `scale(${scale.toFixed(4)})`;
        }
      }
    },
    [isReducedMotion, scheduleAroundTarget, scheduleDraw, scheduleSettlePass]
  );

  // Track reduced-motion changes cleanly
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setIsReducedMotion(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Dynamically derive geometry and canvas backing store inside ResizeObserver (zero scroll-time layout thrash)
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const measureAndSizeCanvas = () => {
      const nextProfile = detectHeroProfile();
      const strideChanged = nextProfile.keyframeStride !== profileRef.current.keyframeStride;
      const sourceChanged = nextProfile.useMobileFrames !== profileRef.current.useMobileFrames;
      profileRef.current = nextProfile;

      if (strideChanged) {
        keyframePlanRef.current = buildKeyframePlan(nextProfile.keyframeStride);
      }
      if (sourceChanged) {
        for (const rec of inFlightRef.current.values()) {
          rec.cancelReason = 'obsolete';
          rec.controller.abort();
          if (rec.timeoutId !== null) window.clearTimeout(rec.timeoutId);
        }
        inFlightRef.current.clear();
        queueMapRef.current.clear();
        retryMapRef.current.clear();
        const oldCache = cacheRef.current;
        for (const entry of oldCache.values()) {
          disposeMedia(entry.media);
        }
        oldCache.clear();
        displayedFrameRef.current = -1;
      }

      const rect = container.getBoundingClientRect();
      const containerTop = rect.top + window.scrollY;
      const viewportHeight = Math.max(1, window.innerHeight);
      const containerHeight = container.offsetHeight;

      let manifestoOverlapPx = viewportHeight;
      const nextEl = container.nextElementSibling as HTMLElement | null;
      if (nextEl) {
        const parsedMarginTop = parseFloat(window.getComputedStyle(nextEl).marginTop);
        if (Number.isFinite(parsedMarginTop) && parsedMarginTop < 0) {
          manifestoOverlapPx = Math.abs(parsedMarginTop);
        }
      }

      const cssW = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
      const cssH = Math.max(1, Math.round(canvas.clientHeight || viewportHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, nextProfile.maxDpr);

      const prevTotalSpan = geometryRef.current.totalScrollSpan;
      const nextGeo = computeHeroGeometry({
        containerTop,
        containerHeight,
        viewportHeight,
        manifestoOverlapPx,
        canvasCssWidth: cssW,
        canvasCssHeight: cssH,
        dpr,
      });
      geometryRef.current = nextGeo;

      if (Math.abs(nextGeo.totalScrollSpan - prevTotalSpan) > 4 && resizeRefreshRafRef.current === null) {
        resizeRefreshRafRef.current = window.requestAnimationFrame(() => {
          resizeRefreshRafRef.current = null;
          ScrollTrigger.refresh();
        });
      }

      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        ctxRef.current = canvas.getContext('2d', { alpha: false });

        const { frameIndex, isExact } = selectRenderFrame({
          target: targetFrameRef.current,
          displayed: -1,
          direction: scrollDirectionRef.current,
          isSettled: true,
          cacheKeys: cacheRef.current.keys(),
        });
        if (frameIndex !== null) {
          drawMediaToCanvas(frameIndex, isExact);
        }
      }

      if (sourceChanged && !isReducedMotion) {
        scheduleAroundTarget(targetFrameRef.current, {
          includeKeyframes: true,
          isSettling: true,
          allowDenseRefinement: true,
        });
      }
    };

    measureAndSizeCanvas();

    const observer = new ResizeObserver(() => {
      measureAndSizeCanvas();
      syncScrollPosition();
    });
    observer.observe(container);
    observer.observe(canvas);
    window.addEventListener('resize', measureAndSizeCanvas, { passive: true });
    window.addEventListener('orientationchange', measureAndSizeCanvas, { passive: true });

    return () => {
      observer.disconnect();
      if (resizeRefreshRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRefreshRafRef.current);
        resizeRefreshRafRef.current = null;
      }
      window.removeEventListener('resize', measureAndSizeCanvas);
      window.removeEventListener('orientationchange', measureAndSizeCanvas);
    };
  }, [drawMediaToCanvas, isReducedMotion, scheduleAroundTarget, syncScrollPosition]);

  // Effect 1: Hero Loader, Immediate Sparse Keyframe Ladder & Telemetry Lifecycle
  // Decoupled from `lenis` so Lenis initialization never aborts frames or clears the cache.
  useEffect(() => {
    isMountedRef.current = true;
    const cache = cacheRef.current;
    const inFlight = inFlightRef.current;

    const win = window as unknown as Record<string, unknown>;
    const telemetryExposed = shouldExposeTelemetry();
    if (telemetryExposed) {
      win.__TMR_HERO_TELEMETRY__ = () => {
        const keyframes = keyframePlanRef.current.sorted;
        let readyKeyframes = 0;
        for (const k of keyframes) {
          if (cacheRef.current.has(k)) readyKeyframes += 1;
        }
        return {
          totalFrames: TOTAL_FRAMES,
          sequenceEnd: Number(geometryRef.current.sequenceEnd.toFixed(4)),
          tierName: profileRef.current.tierName,
          rawProgress: Number(lastRawProgressRef.current.toFixed(4)),
          heroProgress: Number(lastHeroProgressRef.current.toFixed(4)),
          targetFrame: targetFrameRef.current,
          destinationFrame: targetFrameRef.current,
          displayedFrame: displayedFrameRef.current,
          frameLag: Math.abs(targetFrameRef.current - displayedFrameRef.current),
          activeStateIndex: activeStateRef.current,
          scrollVelocity: Number(velocityPxPerSecRef.current.toFixed(1)),
          targetVelocity: Number(velocityFramesPerSecRef.current.toFixed(1)),
          adaptiveStride: adaptiveStrideRef.current,
          direction: scrollDirectionRef.current,
          exactCacheHit: cacheRef.current.has(targetFrameRef.current),
          decodedCacheSize: cacheRef.current.size,
          cacheCapacity: profileRef.current.maxCacheSize,
          readyKeyframeCount: readyKeyframes,
          totalKeyframeCount: keyframes.length,
          keyframeCoveragePct:
            keyframes.length > 0 ? Number(((readyKeyframes / keyframes.length) * 100).toFixed(1)) : 0,
          inFlightRequestCount: inFlightRef.current.size,
          queuedCount: queueMapRef.current.size,
          highestQueuePriority: statsRef.current.highestQueuePriority,
          fetchCount: statsRef.current.fetchStarted,
          fetchStarted: statsRef.current.fetchStarted,
          fetchCompleted: statsRef.current.fetchCompleted,
          fetchTimedOut: statsRef.current.fetchTimedOut,
          abortedCount: statsRef.current.fetchAborted,
          fetchAborted: statsRef.current.fetchAborted,
          decodeCount: statsRef.current.decodeCompleted,
          decodeStarted: statsRef.current.decodeStarted,
          decodeCompleted: statsRef.current.decodeCompleted,
          avgDecodeMs:
            statsRef.current.decodeCompleted > 0
              ? Number((statsRef.current.totalDecodeMs / statsRef.current.decodeCompleted).toFixed(2))
              : 0,
          totalDecodeMs: Number(statsRef.current.totalDecodeMs.toFixed(2)),
          cacheHitCount: statsRef.current.cacheHitCount,
          exactDrawCount: statsRef.current.exactDrawCount,
          fallbackDrawCount: statsRef.current.fallbackDrawCount,
          fallbackFrame: statsRef.current.lastFallbackFrame,
          fallbackDistance: statsRef.current.fallbackDistance,
          drawDelta: statsRef.current.lastDrawDelta,
          drawTimestamp: statsRef.current.lastDrawTimestamp,
          duplicateRequestCount: statsRef.current.duplicateRequestCount,
          retryCount: statsRef.current.retryCount,
          ewmaLoadMs: Number(ewmaLoadMsRef.current.toFixed(1)),
          scrollY: Math.round(window.scrollY),
          heroTravelPx: Math.round(geometryRef.current.heroTravelPx),
          totalScrollSpanPx: Math.round(geometryRef.current.totalScrollSpan),
          exitHoldPx: Math.round(geometryRef.current.exitHoldPx),
          containerHeightPx: Math.round(geometryRef.current.containerHeight),
          nextSectionTop: Math.round(
            containerRef.current?.nextElementSibling?.getBoundingClientRect().top ?? 0
          ),
          stickyOpacity: stickyRef.current?.style.opacity || '1',
          stickyTransform: stickyRef.current?.style.transform || 'none',
          usingMobileFrames: profileRef.current.useMobileFrames,
          reducedMotion: isReducedMotion,
        };
      };
    }

    if (isReducedMotion) {
      if (stickyRef.current) {
        stickyRef.current.style.opacity = '';
        stickyRef.current.style.transform = '';
      }
      for (const rec of inFlight.values()) {
        rec.cancelReason = 'unmount';
        if (rec.timeoutId !== null) window.clearTimeout(rec.timeoutId);
        rec.controller.abort();
      }
      inFlight.clear();
      queueMapRef.current.clear();
      targetFrameRef.current = 0;
      activeStateRef.current = 0;
      setActiveStateIndex(0);
      return () => {
        isMountedRef.current = false;
        if (telemetryExposed) {
          delete win.__TMR_HERO_TELEMETRY__;
        }
      };
    }

    // Immediate frame-0 + initial sparse keyframe ladder bootstrap (0ms wait — no 1600ms delay)
    const initialOffset = Math.max(0, window.scrollY - geometryRef.current.containerTop);
    const initialHeroProgress = clamp(initialOffset / geometryRef.current.heroTravelPx, 0, 1);
    const initialTarget = clamp(
      Math.round(initialHeroProgress * LAST_FRAME_INDEX),
      0,
      LAST_FRAME_INDEX
    );
    targetFrameRef.current = initialTarget;
    scheduleAroundTarget(initialTarget, {
      includeKeyframes: true,
      isSettling: true,
      allowDenseRefinement: true,
    });

    let visObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && containerRef.current) {
      visObserver = new IntersectionObserver(
        (entries) => {
          const isVisible = entries.some((entry) => entry.isIntersecting);
          const wasVisible = isNearViewportRef.current;
          isNearViewportRef.current = isVisible;
          if (isVisible && !wasVisible && isMountedRef.current) {
            scheduleAroundTarget(targetFrameRef.current, {
              includeKeyframes: true,
              isSettling: isSettledRef.current,
              allowDenseRefinement: true,
            });
          }
        },
        { rootMargin: '450px 0px' }
      );
      visObserver.observe(containerRef.current);
    }

    return () => {
      isMountedRef.current = false;
      visObserver?.disconnect();

      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      if (watchdogTimerRef.current !== null) {
        window.clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }
      if (retryWakeTimerRef.current !== null) {
        window.clearTimeout(retryWakeTimerRef.current);
        retryWakeTimerRef.current = null;
      }
      if (drawRafIdRef.current !== null) {
        window.cancelAnimationFrame(drawRafIdRef.current);
        drawRafIdRef.current = null;
      }
      if (telemetryExposed) {
        delete win.__TMR_HERO_TELEMETRY__;
      }

      for (const rec of inFlight.values()) {
        rec.cancelReason = 'unmount';
        if (rec.timeoutId !== null) {
          window.clearTimeout(rec.timeoutId);
          rec.timeoutId = null;
        }
        rec.controller.abort();
      }
      inFlight.clear();
      queueMapRef.current.clear();
      retryMapRef.current.clear();
      requestedBeforeSetRef.current.clear();

      for (const entry of cache.values()) {
        disposeMedia(entry.media);
      }
      cache.clear();
    };
  }, [isReducedMotion, scheduleAroundTarget]);

  // Effect 2: Scroll Listener Lifecycle (attaches/detaches cleanly when `lenis` starts)
  useEffect(() => {
    if (isReducedMotion) return;

    const onLenisScroll = ({ scroll }: { scroll: number }) => {
      syncScrollPosition(scroll);
    };
    const onNativeScroll = () => {
      syncScrollPosition(window.scrollY);
    };

    if (lenis) {
      lenis.on('scroll', onLenisScroll);
    }
    window.addEventListener('scroll', onNativeScroll, { passive: true });

    syncScrollPosition(lenis ? lenis.scroll : window.scrollY);

    return () => {
      if (lenis) {
        lenis.off('scroll', onLenisScroll);
      }
      window.removeEventListener('scroll', onNativeScroll);
    };
  }, [lenis, isReducedMotion, syncScrollPosition]);

  return (
    <section
      ref={containerRef}
      className="relative w-full h-[800vh] md:h-[950vh] bg-tmr-black selection:bg-tmr-orange selection:text-white z-10"
    >
      {/* FULL-VIEWPORT STICKY CONTAINER */}
      <div
        ref={stickyRef}
        className="sticky top-0 left-0 w-full h-screen min-h-screen overflow-hidden flex flex-col justify-between origin-center"
      >
        {/* IMMEDIATE LCP BACKDROP (Non-blocking responsive first frame, visible immediately under canvas) */}
        <picture className="contents pointer-events-none">
          <source media="(max-width: 767px)" srcSet="/hero-sequence-mobile/frame-0001.webp" />
          <img
            src="/hero-sequence/frame-0001.webp"
            alt="Luxury automotive detailing inside the TMR AI Car Care studio"
            width={1920}
            height={1080}
            fetchPriority="high"
            decoding="sync"
            className="absolute inset-0 w-full h-full object-cover pointer-events-none z-0"
          />
        </picture>

        {/* FULL-VIEWPORT SCRUBBING CANVAS LAYER */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`absolute inset-0 w-full h-full object-cover pointer-events-none z-0 ${
            hasDrawnCanvasFrame && !isReducedMotion ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* CONTROLLABLE ATMOSPHERIC GRADIENT (Preserves vehicle paint reflections & text contrast) */}
        <div className="absolute inset-0 bg-gradient-to-t from-tmr-black/70 via-tmr-black/20 to-transparent pointer-events-none z-[1]" />

        {/* CINEMATIC SPATIAL EDITORIAL OVERLAY (FRAME-AWARE POSITIONS) */}
        <div className="relative z-10 w-full h-full pointer-events-none">

          {/* STATE 01 — SURFACE (BOTTOM-LEFT / LOWER-LEFT ANCHOR: left 8vw, top 44vh) */}
          <div
            className={`absolute left-[6vw] lg:left-[8vw] top-[28vh] sm:top-[36vh] md:top-[44vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-xl transition-all duration-500 ease-out ${
              activeStateIndex === 0
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h1 className="font-intertight font-extrabold text-3xl sm:text-5xl md:text-7xl lg:text-[84px] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-4">
              THE ART OF CAR CARE.
            </h1>
            <p className="font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-6 leading-tight">
              Precision begins with the surface.
            </p>
            <div>
              <Link
                to="/services"
                aria-label="EXPLORE SERVICES — TMR AI Car Care detailing services in Tiruppur"
                className="group inline-flex flex-col gap-1 text-xs font-intertight font-extrabold uppercase tracking-widest text-white hover:text-[#FF4B00] transition-colors py-2 min-h-[44px] justify-center"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>EXPLORE SERVICES</span>
                  <span className="text-[#FF4B00] group-hover:translate-x-1 group-hover:-translate-y-0.5 transition-transform">↗</span>
                </span>
                <span className="h-[1.5px] w-12 group-hover:w-full bg-[#FF4B00] transition-all duration-300" />
              </Link>
            </div>
          </div>

          {/* STATE 02 — REVEAL (TOP-LEFT / UPPER THIRD: left 8vw, top 22vh) */}
          <div
            className={`absolute left-[6vw] lg:left-[8vw] top-[16vh] md:top-[22vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-lg transition-all duration-500 ease-out ${
              activeStateIndex === 1
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="font-intertight font-extrabold text-2xl sm:text-4xl md:text-6xl lg:text-7xl text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3">
              EVERY SURFACE MATTERS.
            </h2>
            <p className="font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Paint. Reflection. Finish.
            </p>
          </div>

          {/* STATE 03 — APPROACH (RIGHT SIDE / MID-LOW: right 8vw, top 48vh) */}
          <div
            className={`absolute right-[6vw] lg:right-[8vw] top-[32vh] sm:top-[40vh] md:top-[48vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-md text-left transition-all duration-500 ease-out ${
              activeStateIndex === 2
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="font-intertight font-extrabold text-2xl sm:text-4xl md:text-6xl lg:text-7xl text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3">
              PRECISION IN MOTION.
            </h2>
            <p className="font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Measured work. Controlled finish.
            </p>
          </div>

          {/* STATE 04 — CRAFT (UPPER-RIGHT CAPTION: right 8vw, top 20vh) */}
          <div
            className={`absolute right-[6vw] lg:right-[8vw] top-[16vh] md:top-[20vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-md text-left transition-all duration-500 ease-out ${
              activeStateIndex === 3
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="font-intertight font-extrabold text-2xl sm:text-4xl md:text-6xl lg:text-7xl text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3">
              CRAFT, NOT COMMERCE.
            </h2>
            <p className="font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Every pass is intentional.
            </p>
          </div>

          {/* STATE 05 — FINISH (EDITORIAL BOOKEND: LOWER-LEFT ANCHOR MATCHING STATE 01) */}
          <div
            className={`absolute left-[6vw] lg:left-[8vw] top-[28vh] sm:top-[36vh] md:top-[44vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-xl transition-all duration-500 ease-out ${
              activeStateIndex === 4
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="font-intertight font-extrabold text-3xl sm:text-5xl md:text-7xl lg:text-[80px] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-4">
              FINISHED WITH INTENT.
            </h2>
            <p className="font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-6 leading-tight">
              The final surface is the standard.
            </p>
            <div>
              <Link
                to="/services"
                aria-label="BOOK YOUR DETAIL — schedule car detailing at TMR Tiruppur"
                className="group inline-flex flex-col gap-1 text-xs font-intertight font-extrabold uppercase tracking-widest text-white hover:text-[#FF4B00] transition-colors py-2 min-h-[44px] justify-center"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>BOOK YOUR DETAIL</span>
                  <span className="text-[#FF4B00] group-hover:translate-x-1 group-hover:-translate-y-0.5 transition-transform">↗</span>
                </span>
                <span className="h-[1.5px] w-12 group-hover:w-full bg-[#FF4B00] transition-all duration-300" />
              </Link>
            </div>
          </div>

        </div>

        {/* MINIMAL SUBTLE BOTTOM INDICATOR & INITIAL SCROLL CUE */}
        <div className="relative z-10 pb-8 px-6 md:px-12 flex items-end justify-between font-intertight pointer-events-none">
          {/* Scroll Cue (Fades out when scrolling begins) */}
          <div
            className={`flex items-center gap-2.5 transition-opacity duration-500 ${
              hasScrolled || isReducedMotion ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/70">SCROLL</span>
            <span className="text-[#FF4B00] text-xs font-bold motion-safe:animate-bounce">↓</span>
          </div>

          {/* Minimal Phase Indicator */}
          <div className="flex items-center gap-3 text-xs font-bold text-white/60 tracking-widest uppercase">
            <span className="text-[#FF4B00]">0{Math.min(5, activeStateIndex + 1)}</span>
            <span className="w-6 h-[1.5px] bg-[#FF4B00]/60 inline-block" />
            <span>05</span>
          </div>
        </div>
      </div>
    </section>
  );
};
