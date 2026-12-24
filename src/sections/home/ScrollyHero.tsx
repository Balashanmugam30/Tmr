import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useLenis } from '@/layouts/RootLayout';
import heroMediaManifest from '@/data/heroMediaManifest.json';
import { scheduleScrollSyncRefresh } from '@/utils/scrollSync';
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
  type AdaptiveRuntimeState,
  clamp,
  estimateFrameByteSize,
  getFrameUrl,
  computeHeroCanvasRect,
  detectHeroProfile,
  createAdaptiveRuntimeState,
  recordAdaptiveRuntimeSample,
  getAdaptiveWindows,
  adaptProfileForRuntime,
  computeHeroGeometry,
  buildKeyframePlan,
  estimateThroughputFramesPerSec,
  computeAdaptiveStride,
  computeVelocityLeadFrames,
  updatePriorityQueue,
  pickNextQueuedJob,
  selectRequestsToCancel,
  selectBestRenderSource,
  selectEvictionCandidate,
} from './heroEngine';

type DecodedFrameMedia = ImageBitmap | HTMLImageElement;

interface CachedFrameEntry {
  media: DecodedFrameMedia;
  byteSize: number;
  lastUsed: number;
}

class PermanentHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

class RecoverableHttpError extends Error {
  status: number;
  retryAfterMs: number | null;
  constructor(status: number, retryAfterMs: number | null, message: string) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

class DecodeFailureError extends Error {
  constructor(message: string) {
    super(message);
  }
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const numericSec = Number(headerValue.trim());
  if (Number.isFinite(numericSec) && numericSec >= 0) {
    return clamp(Math.round(numericSec * 1000), 150, 10000);
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    return clamp(Math.round(dateMs - Date.now()), 150, 10000);
  }
  return null;
}

function computeRetryBackoffMs(attempt: number, retryAfterMs?: number | null): number {
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return clamp(retryAfterMs, 150, 10000);
  }
  const baseMs = attempt <= 1 ? 300 : Math.min(4800, 750 * Math.pow(2, attempt - 2));
  const jitterFactor = 0.85 + Math.random() * 0.3;
  return clamp(Math.round(baseMs * jitterFactor), 180, 6000);
}

interface ActiveRequestRecord {
  requestId: number;
  generationId: number;
  index: number;
  role: JobRole;
  state: RequestState;
  isKeyframe: boolean;
  controller: AbortController;
  enqueuedAt: number;
  startedAt: number;
  responseReceivedAt: number | null;
  transferredAt: number | null;
  decodeStartAt: number | null;
  decodeEndAt: number | null;
  reservedBytes: number;
  reservedReleased: boolean;
  timeoutMs: number;
  timeoutId: number | null;
  cancelReason: 'none' | 'obsolete' | 'timeout' | 'unmount';
}

interface RetryRecord {
  count: number;
  nextRetryAt: number;
  lastFailedAt: number;
  permanent?: boolean;
}

interface DrawTelemetryEvent {
  seq: number;
  ts: number;
  prevFrame: number;
  frameIndex: number;
  targetFrame: number;
  source: 'cache' | 'atlas';
  isExact: boolean;
  kind: 'initial' | 'frame-advance' | 'quality-refinement';
}

const REQUEST_DEDUP_RETRY_WINDOW_MS = 15000;
const MAX_DRAW_EVENT_LOG = 600;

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

function setInertAttribute(el: HTMLDivElement | null, isInert: boolean): void {
  if (!el) return;
  const target: HTMLElement & { inert?: boolean } = el;
  if (typeof target.inert === 'boolean') {
    target.inert = isInert;
  } else if (isInert) {
    target.setAttribute('inert', '');
  } else {
    target.removeAttribute('inert');
  }
}

export const ScrollyHero: React.FC = () => {
  const { lenis } = useLenis();
  const containerRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const posterImgRef = useRef<HTMLImageElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const statePanelRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [hasDrawnCanvasFrame, setHasDrawnCanvasFrame] = useState(false);
  const [activeStateIndex, setActiveStateIndex] = useState(0);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [isReducedMotion, setIsReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  // Engine runtime refs (lazy init once before DOM commit; zero per-render work or post-commit forced reflow)
  const initialBootRef = useRef<{
    profile: HeroTierProfile;
    vw: number;
    vh: number;
  } | null>(null);
  if (initialBootRef.current === null) {
    initialBootRef.current = {
      profile: detectHeroProfile(),
      vw: typeof window !== 'undefined' ? Math.max(1, window.innerWidth) : 1440,
      vh: typeof window !== 'undefined' ? Math.max(1, window.innerHeight) : 900,
    };
  }
  const profileRef = useRef<HeroTierProfile>(initialBootRef.current.profile);
  const keyframePlanRef = useRef<KeyframePlan>(null as unknown as KeyframePlan);
  if (!keyframePlanRef.current) {
    keyframePlanRef.current = buildKeyframePlan(profileRef.current.keyframeStride);
  }
  const cacheRef = useRef<Map<number, CachedFrameEntry>>(new Map());
  const cachedBytesRef = useRef(0);
  const reservedBytesRef = useRef(0);
  const requestGenerationRef = useRef(0);
  const adaptiveStateRef = useRef<AdaptiveRuntimeState>(
    createAdaptiveRuntimeState(initialBootRef.current.profile)
  );
  const startHeroMediaBootRef = useRef<() => void>(() => {});
  const displayedIsAtlasRef = useRef(false);
  const telemetryEnabledRef = useRef(false);
  const drawEventsRef = useRef<DrawTelemetryEvent[]>([]);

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
  const lastSyncScrollYRef = useRef(-9999);
  const activeStateRef = useRef(0);
  const hasScrolledRef = useRef(false);
  const hasDrawnRef = useRef(false);
  const isSettledRef = useRef(true);
  const isNearViewportRef = useRef(true);
  const isMountedRef = useRef(true);
  const isPageHiddenRef = useRef(false);

  const drawRafIdRef = useRef<number | null>(null);
  const drawScheduledAtRef = useRef<number | null>(null);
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
  const slowPipeLatchRef = useRef(false);
  const ewmaLoadMsRef = useRef(
    profileRef.current.isSlowNetwork ? 520 : profileRef.current.useMobileFrames ? 180 : 120
  );

  // Cached geometry measured only in ResizeObserver (zero scroll-time layout reads)
  const geometryRef = useRef<HeroGeometry>({
    containerTop: 0,
    containerHeight: 1,
    viewportHeight: 1,
    totalScrollSpan: 1,
    heroTravelPx: 1,
    exitHoldPx: 1,
    sequenceEnd: 0.88,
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
    totalQueueWaitMs: 0,
    queueSampleCount: 0,
    totalTtfbMs: 0,
    totalTransferMs: 0,
    networkSampleCount: 0,
    totalDrawMs: 0,
    drawSampleCount: 0,
    totalMainThreadDelayMs: 0,
    mainThreadDelaySamples: 0,
    staleRejectCount: 0,
    decodeErrorCount: 0,
    http404Count: 0,
    httpErrorCount: 0,
    cacheHitCount: 0,
    exactDrawCount: 0,
    fallbackDrawCount: 0,
    atlasDrawCount: 0,
    indexChangeCount: 0,
    refinementDrawCount: 0,
    drawSeq: 0,
    lastFallbackFrame: -1,
    fallbackDistance: 0,
    lastDrawDelta: 0,
    lastDrawTimestamp: 0,
    duplicateRequestCount: 0,
    retryCount: 0,
    highestQueuePriority: JobPriority.BACKGROUND as number,
    runtimeConstrained: false,
  });

  // Synchronize native `inert` attribute across the 5 overlay panels so hidden links cannot trap focus
  useEffect(() => {
    const visiblePanel = isReducedMotion ? 0 : activeStateIndex;
    statePanelRefs.current.forEach((panel, idx) => {
      setInertAttribute(panel, idx !== visiblePanel);
    });
  }, [activeStateIndex, isReducedMotion]);

  const canRetryFrame = useCallback((index: number, isTarget: boolean): boolean => {
    const rec = retryMapRef.current.get(index);
    if (!rec) return true;
    if (rec.permanent) return false;
    const now = performance.now();
    if (now - rec.lastFailedAt > REQUEST_DEDUP_RETRY_WINDOW_MS) {
      retryMapRef.current.delete(index);
      return true;
    }
    const cap = isTarget ? MAX_RETRIES_PER_FRAME + 3 : MAX_RETRIES_PER_FRAME;
    if (rec.count > cap) return false;
    if (isTarget && now - rec.lastFailedAt >= 120) {
      return true;
    }
    return now >= rec.nextRetryAt;
  }, []);

  const isRetryExhausted = useCallback((index: number, isTarget = false): boolean => {
    const rec = retryMapRef.current.get(index);
    if (!rec) return false;
    if (rec.permanent) return true;
    if (performance.now() - rec.lastFailedAt > REQUEST_DEDUP_RETRY_WINDOW_MS) {
      retryMapRef.current.delete(index);
      return false;
    }
    const cap = isTarget ? MAX_RETRIES_PER_FRAME + 3 : MAX_RETRIES_PER_FRAME;
    return rec.count > cap;
  }, []);

  const releaseReservedBytes = useCallback((record: ActiveRequestRecord) => {
    if (record.reservedReleased || record.reservedBytes <= 0) return;
    record.reservedReleased = true;
    reservedBytesRef.current = Math.max(0, reservedBytesRef.current - record.reservedBytes);
    record.reservedBytes = 0;
  }, []);

  const drawSourceToCanvas = useCallback(
    (
      source: 'cache' | 'atlas',
      frameIndex: number,
      isExactMatch: boolean
    ): boolean => {
      if (source === 'atlas') return false;
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const ctx = ctxRef.current ?? canvas.getContext('2d', { alpha: false });
      if (!ctx) return false;
      ctxRef.current = ctx;

      const cw = canvas.width;
      const ch = canvas.height;
      if (cw <= 0 || ch <= 0) return false;

      const prevDisp = displayedFrameRef.current;
      drawingFrameRef.current = frameIndex;

      const entry = cacheRef.current.get(frameIndex);
      if (!entry) {
        drawingFrameRef.current = -1;
        return false;
      }
      const { width: mediaW, height: mediaH } = getMediaDimensions(entry.media);
      if (mediaW <= 0 || mediaH <= 0) {
        drawingFrameRef.current = -1;
        return false;
      }

      const { offsetX, offsetY, drawWidth, drawHeight } = computeHeroCanvasRect({
        canvasW: cw,
        canvasH: ch,
        mediaW,
        mediaH,
        isPortraitMobile: false,
        focalX: 0.5,
      });

      const drawStart = performance.now();
      try {
        ctx.drawImage(entry.media, offsetX, offsetY, drawWidth, drawHeight);
      } catch {
        drawingFrameRef.current = -1;
        cacheRef.current.delete(frameIndex);
        cachedBytesRef.current = Math.max(0, cachedBytesRef.current - entry.byteSize);
        disposeMedia(entry.media);
        return false;
      }
      statsRef.current.totalDrawMs += Math.max(0, performance.now() - drawStart);
      statsRef.current.drawSampleCount += 1;

      entry.lastUsed = ++lruClockRef.current;
      displayedIsAtlasRef.current = false;

      drawingFrameRef.current = -1;
      displayedFrameRef.current = frameIndex;
      const drawTs = Number(performance.now().toFixed(2));
      const kind: DrawTelemetryEvent['kind'] =
        prevDisp < 0
          ? 'initial'
          : prevDisp === frameIndex
            ? 'quality-refinement'
            : 'frame-advance';
      statsRef.current.drawSeq += 1;
      if (kind === 'quality-refinement') {
        statsRef.current.refinementDrawCount += 1;
      } else {
        statsRef.current.indexChangeCount += 1;
      }
      statsRef.current.lastDrawDelta = prevDisp >= 0 ? frameIndex - prevDisp : 0;
      statsRef.current.lastDrawTimestamp = drawTs;

      if (telemetryEnabledRef.current) {
        const log = drawEventsRef.current;
        if (log.length >= MAX_DRAW_EVENT_LOG) {
          log.shift();
        }
        log.push({
          seq: statsRef.current.drawSeq,
          ts: drawTs,
          prevFrame: prevDisp,
          frameIndex,
          targetFrame: targetFrameRef.current,
          source,
          isExact: isExactMatch,
          kind,
        });
      }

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
    },
    []
  );

  const scheduleDraw = useCallback(() => {
    if (!isMountedRef.current || drawRafIdRef.current !== null) return;
    drawScheduledAtRef.current = performance.now();

    drawRafIdRef.current = window.requestAnimationFrame(() => {
      const scheduledAt = drawScheduledAtRef.current;
      drawScheduledAtRef.current = null;
      drawRafIdRef.current = null;
      if (!isMountedRef.current) return;

      if (scheduledAt !== null) {
        const delayMs = Math.max(0, performance.now() - scheduledAt - 16.67);
        statsRef.current.totalMainThreadDelayMs += delayMs;
        statsRef.current.mainThreadDelaySamples += 1;
      }

      const selection = selectBestRenderSource({
        target: targetFrameRef.current,
        displayed: displayedFrameRef.current,
        displayedIsAtlas: false,
        direction: scrollDirectionRef.current,
        isSettled: isSettledRef.current,
        cacheKeys: cacheRef.current.keys(),
        atlasLoaded: false,
      });

      if (!selection) {
        return;
      }

      if (selection.isExact && selection.source === 'cache') {
        statsRef.current.cacheHitCount += 1;
      }
      drawSourceToCanvas(selection.source, selection.frameIndex, selection.isExact);
    });
  }, [drawSourceToCanvas]);

  const evictCacheIfNeeded = useCallback((requiredHeadroomBytes = 0) => {
    const cache = cacheRef.current;
    const { maxCacheSize, maxCacheBytes } = profileRef.current;
    if (
      cache.size < maxCacheSize &&
      cachedBytesRef.current + requiredHeadroomBytes <= maxCacheBytes
    ) {
      return;
    }

    const inFlightSet = new Set(inFlightRef.current.keys());
    const lruSnapshot = () => {
      const pairs: Array<[number, number]> = [];
      for (const [k, entry] of cache.entries()) {
        pairs.push([k, entry.lastUsed]);
      }
      return pairs;
    };

    while (
      cache.size >= maxCacheSize ||
      (cachedBytesRef.current + requiredHeadroomBytes > maxCacheBytes && cache.size > 2)
    ) {
      const evictKey = selectEvictionCandidate({
        entries: lruSnapshot(),
        lruClock: lruClockRef.current,
        target: targetFrameRef.current,
        displayed: displayedFrameRef.current,
        drawing: drawingFrameRef.current,
        direction: scrollDirectionRef.current,
        profile: profileRef.current,
        keyframeSet: keyframePlanRef.current.set,
        inFlightSet,
      });

      if (evictKey === null) break;

      const doomed = cache.get(evictKey);
      cache.delete(evictKey);
      if (doomed) {
        cachedBytesRef.current = Math.max(0, cachedBytesRef.current - doomed.byteSize);
        if (evictKey !== displayedFrameRef.current && evictKey !== drawingFrameRef.current) {
          queueMicrotask(() => disposeMedia(doomed.media));
        }
      }
    }
  }, []);

  const loadSingleFrame = useCallback(
    async (record: ActiveRequestRecord, fetchPriority?: 'high' | 'low' | 'auto'): Promise<DecodedFrameMedia> => {
      const { index, controller } = record;
      const signal = controller.signal;
      const url = getFrameUrl(index, profileRef.current.useMobileFrames);
      const minExpectedWidth = profileRef.current.useMobileFrames ? 960 : 1920;

      // Reuse already-decoded full-resolution poster ONLY when it meets the exact frame-0 resolution target (H03)
      const poster = posterImgRef.current;
      if (
        index === 0 &&
        poster &&
        poster.complete &&
        poster.naturalWidth >= minExpectedWidth &&
        typeof createImageBitmap === 'function'
      ) {
        try {
          const now = performance.now();
          record.responseReceivedAt = now;
          record.transferredAt = now;
          record.state = 'DECODING';
          record.decodeStartAt = now;
          statsRef.current.decodeStarted += 1;
          const bmp = await createImageBitmap(poster);
          record.decodeEndAt = performance.now();
          return bmp;
        } catch {
          // Fall through cleanly to fetch path if poster element decode fails
        }
      }

      if (typeof createImageBitmap === 'function') {
        const response = await fetch(url, {
          signal,
          credentials: 'same-origin',
          ...(fetchPriority ? ({ priority: fetchPriority } as RequestInit) : {}),
        });
        if (!response.ok) {
          if (response.status === 404 || response.status === 410) {
            throw new PermanentHttpError(response.status, `Permanent HTTP ${response.status} for frame ${index}`);
          }
          throw new RecoverableHttpError(
            response.status,
            parseRetryAfterMs(response.headers.get('Retry-After')),
            `HTTP ${response.status} loading frame ${index}`
          );
        }
        if (isCancelledOrAborted(record)) {
          throw new DOMException('Aborted after headers', 'AbortError');
        }
        record.state = 'RESPONSE_RECEIVED';
        record.responseReceivedAt = performance.now();

        const blob = await response.blob();
        record.transferredAt = performance.now();
        if (isCancelledOrAborted(record)) {
          throw new DOMException('Aborted before decode', 'AbortError');
        }

        record.state = 'DECODING';
        record.decodeStartAt = performance.now();
        statsRef.current.decodeStarted += 1;
        try {
          const bmp = await createImageBitmap(blob);
          record.decodeEndAt = performance.now();
          return bmp;
        } catch (decodeErr) {
          if (isCancelledOrAborted(record)) {
            throw new DOMException('Aborted during decode', 'AbortError');
          }
          throw new DecodeFailureError(
            decodeErr instanceof Error ? decodeErr.message : `Decode failure on frame ${index}`
          );
        }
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
            record.transferredAt = record.responseReceivedAt;
            record.state = 'DECODING';
            record.decodeStartAt = performance.now();
            statsRef.current.decodeStarted += 1;
            if (typeof img.decode === 'function') {
              await img.decode();
            }
            record.decodeEndAt = performance.now();
            signal.removeEventListener('abort', onAbort);
            resolve(img);
          } catch (err) {
            signal.removeEventListener('abort', onAbort);
            reject(
              err instanceof DOMException && err.name === 'AbortError'
                ? err
                : new DecodeFailureError(`Image element decode error on frame ${index}`)
            );
          }
        };
        img.onerror = () => {
          signal.removeEventListener('abort', onAbort);
          reject(new RecoverableHttpError(0, null, `Image load error for frame ${index}`));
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
        // Protect active payloads once headers/decode begin, while allowing stalled byte-0 requests to timeout and retry
        const decodeGraceMs = rec.state === 'DECODING' || rec.responseReceivedAt !== null ? 3600 : 0;
        if (checkNow - rec.startedAt > rec.timeoutMs + 200 + decodeGraceMs) {
          rec.cancelReason = 'timeout';
          rec.state = 'FAILED';
          if (rec.timeoutId !== null) {
            window.clearTimeout(rec.timeoutId);
            rec.timeoutId = null;
          }
          rec.controller.abort();
          releaseReservedBytes(rec);
          if (inFlightRef.current.get(idx) === rec) {
            inFlightRef.current.delete(idx);
          }
          statsRef.current.fetchTimedOut += 1;
          adaptiveStateRef.current = recordAdaptiveRuntimeSample(
            adaptiveStateRef.current,
            { networkMs: rec.timeoutMs, decodeMs: 0, now: checkNow },
            profileRef.current
          );
          ewmaLoadMsRef.current = adaptiveStateRef.current.ewmaNetworkMs;

          const prevRetry = retryMapRef.current.get(idx);
          const count = (prevRetry?.count ?? 0) + 1;
          statsRef.current.retryCount += 1;
          retryMapRef.current.set(idx, {
            count,
            lastFailedAt: checkNow,
            nextRetryAt: checkNow + computeRetryBackoffMs(count),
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
  }, [releaseReservedBytes]);

  const scheduleCooldownWakeup = useCallback(() => {
    if (retryWakeTimerRef.current !== null) {
      window.clearTimeout(retryWakeTimerRef.current);
      retryWakeTimerRef.current = null;
    }
    if (!isMountedRef.current || isPageHiddenRef.current) return;

    const now = performance.now();
    let minWait = Infinity;
    for (const job of queueMapRef.current.values()) {
      const rec = retryMapRef.current.get(job.index);
      if (rec && !rec.permanent && rec.count <= MAX_RETRIES_PER_FRAME && rec.nextRetryAt > now) {
        minWait = Math.min(minWait, rec.nextRetryAt - now);
      }
    }
    const targetIdx = targetFrameRef.current;
    const targetRec = retryMapRef.current.get(targetIdx);
    if (
      targetRec &&
      !targetRec.permanent &&
      targetRec.count <= MAX_RETRIES_PER_FRAME + 3 &&
      !cacheRef.current.has(targetIdx)
    ) {
      const waitTarget = Math.max(0, (targetRec.count === 1 ? targetRec.lastFailedAt + 120 : targetRec.nextRetryAt) - now);
      minWait = Math.min(minWait, waitTarget);
    }
    if (!cacheRef.current.has(targetIdx) && isSettledRef.current) {
      for (const rec of inFlightRef.current.values()) {
        if (
          rec.index !== targetIdx &&
          Math.abs(rec.index - targetIdx) > 1 &&
          (rec.state === 'FETCHING' || rec.state === 'RESPONSE_RECEIVED')
        ) {
          const protectLeft = Math.max(20, 220 - (now - rec.startedAt));
          minWait = Math.min(minWait, protectLeft);
        }
      }
    }

    if (Number.isFinite(minWait)) {
      retryWakeTimerRef.current = window.setTimeout(() => {
        retryWakeTimerRef.current = null;
        if (!isMountedRef.current || isPageHiddenRef.current) return;
        const t = targetFrameRef.current;
        if (!cacheRef.current.has(t) && !inFlightRef.current.has(t) && !queueMapRef.current.has(t) && canRetryFrame(t, true)) {
          queueMapRef.current.set(t, {
            index: t,
            priority: JobPriority.TARGET,
            role: 'target',
            distance: 0,
            ladderOrder: keyframePlanRef.current.orderMap.get(t) ?? 9999,
            enqueuedAt: performance.now(),
            generationId: requestGenerationRef.current,
          });
        }
        pumpQueueRef.current();
      }, clamp(Math.ceil(minWait) + 20, 120, 2500));
    }
  }, [canRetryFrame]);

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

      releaseReservedBytes(record);
      if (inFlightRef.current.get(record.index) === record) {
        inFlightRef.current.delete(record.index);
      }

      if (reason === 'timeout') {
        slowPipeLatchRef.current = true;
        const now = performance.now();
        const prevRetry = retryMapRef.current.get(record.index);
        const count = (prevRetry?.count ?? 0) + 1;
        statsRef.current.fetchTimedOut += 1;
        statsRef.current.retryCount += 1;
        adaptiveStateRef.current = recordAdaptiveRuntimeSample(
          adaptiveStateRef.current,
          { networkMs: record.timeoutMs, decodeMs: 0, now },
          profileRef.current
        );
        ewmaLoadMsRef.current = adaptiveStateRef.current.ewmaNetworkMs;
        retryMapRef.current.set(record.index, {
          count,
          lastFailedAt: now,
          nextRetryAt: now + computeRetryBackoffMs(count),
        });
      } else {
        if (performance.now() - record.startedAt > 420) {
          slowPipeLatchRef.current = true;
        }
        statsRef.current.fetchAborted += 1;
      }

      record.controller.abort();
    },
    [releaseReservedBytes]
  );

  const pumpQueue = useCallback(() => {
    if (!isMountedRef.current || isPageHiddenRef.current) return;

    const profile = profileRef.current;
    const ewma = ewmaLoadMsRef.current;
    const runtimeWindows = getAdaptiveWindows(profile, adaptiveStateRef.current);
    const avgDecode =
      statsRef.current.decodeCompleted > 0
        ? statsRef.current.totalDecodeMs / statsRef.current.decodeCompleted
        : 0;
    const adapted = adaptProfileForRuntime(profile, {
      ewmaLoadMs: ewma,
      avgDecodeMs: avgDecode,
    });
    statsRef.current.runtimeConstrained =
      runtimeWindows.constrained || adaptiveStateRef.current.constrained;

    const inFlight = inFlightRef.current;
    const queueMap = queueMapRef.current;
    const target = targetFrameRef.current;
    const unmeasuredColdPipe = statsRef.current.networkSampleCount < 3;
    const targetIsUncached = !cacheRef.current.has(target);
    const nowPerf = performance.now();
    let hasSlowActiveTransfer = false;
    for (const rec of inFlight.values()) {
      if ((rec.state === 'FETCHING' || rec.state === 'RESPONSE_RECEIVED') && nowPerf - rec.startedAt > 420) {
        hasSlowActiveTransfer = true;
        break;
      }
    }
    if (hasSlowActiveTransfer) {
      slowPipeLatchRef.current = true;
    } else if (!unmeasuredColdPipe && ewma <= 340) {
      slowPipeLatchRef.current = false;
    }
    const thinPipeDetected =
      profile.isSlowNetwork ||
      slowPipeLatchRef.current ||
      ewma > 420;
    const maxConcurrency = thinPipeDetected
      ? targetIsUncached || ewma > 650
        ? 1
        : 2
      : unmeasuredColdPipe
        ? Math.min(2, runtimeWindows.concurrency)
        : runtimeWindows.concurrency;
    const allowKeyframesNow =
      profile.allowBackgroundWarmup &&
      (isNearViewportRef.current || lastRawProgressRef.current < 1);

    const targetAlreadyReadyOrLoading =
      cacheRef.current.has(target) || inFlight.has(target) || queueMap.get(target)?.priority === JobPriority.TARGET;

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

      if ((targetWaiting || urgentRunwayWaiting || (isSettledRef.current && targetIsUncached && thinPipeDetected)) && canCancelObsoleteNow) {
        const useThinPipeSettledUrgency = thinPipeDetected && isSettledRef.current && targetIsUncached;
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
          minProtectMs: useThinPipeSettledUrgency ? 180 : undefined,
          maxToCancel: isSettledRef.current ? (thinPipeDetected ? 8 : 2) : 1,
          cancelBodyTransferWhenObsolete: useThinPipeSettledUrgency,
          cancelKeyframesWhenSettledThinPipe: useThinPipeSettledUrgency,
          tightSettledRadius: useThinPipeSettledUrgency ? 1 : undefined,
        });
        if (toCancel.length > 0) {
          lastObsoleteCancelAtRef.current = cancelNow;
          for (const cancelIdx of toCancel) {
            const rec = inFlight.get(cancelIdx);
            if (rec) {
              cancelRequestRecord(rec, 'obsolete');
            }
          }
        } else if (isSettledRef.current && targetIsUncached) {
          scheduleCooldownWakeup();
        }
      }
    }

    const canEmergencyThinPipeSlot = () => {
      if (inFlight.size === 0) return true;
      if (!isSettledRef.current || inFlight.size >= 2) return false;
      for (const rec of inFlight.values()) {
        const isProtectedAnchor =
          rec.index === 0 || rec.index === LAST_FRAME_INDEX || rec.index === displayedFrameRef.current;
        if (rec.state !== 'DECODING' && !isProtectedAnchor && Math.abs(rec.index - target) > 1) {
          return false;
        }
      }
      return true;
    };

    const allowEmergencyTargetSlot = () =>
      !cacheRef.current.has(target) &&
      !inFlight.has(target) &&
      queueMap.has(target) &&
      (thinPipeDetected
        ? canEmergencyThinPipeSlot()
        : inFlight.size < Math.max(maxConcurrency, profile.concurrency) + 1);

    const reserveTargetLane =
      profile.isSlowNetwork || profile.useMobileFrames || adapted.constrained;

    const estimatedFrameBytes = estimateFrameByteSize(
      profile.useMobileFrames ? 960 : 1920,
      profile.useMobileFrames ? 540 : 1080
    );

    while ((inFlight.size < maxConcurrency || allowEmergencyTargetSlot()) && queueMap.size > 0) {
      const emergencyTargetOnly = inFlight.size >= maxConcurrency;
      const emergencyCandidate = emergencyTargetOnly ? queueMap.get(target) ?? null : null;
      const nextJob = emergencyTargetOnly
        ? emergencyCandidate && canRetryFrame(target, true)
          ? emergencyCandidate
          : null
        : pickNextQueuedJob({
            queueMap,
            inFlight: inFlight.values(),
            target,
            allowKeyframesNow,
            canRetry: canRetryFrame,
            maxConcurrency,
            reserveTargetLane,
          });

      if (!nextJob) {
        scheduleCooldownWakeup();
        break;
      }

      if (!isNearViewportRef.current && nextJob.priority >= JobPriority.KEYFRAME && targetAlreadyReadyOrLoading) {
        break;
      }

      // On slow/unmeasured pipes, do not dilute bandwidth with background frames while exact target is uncached
      if (
        targetIsUncached &&
        thinPipeDetected &&
        nextJob.index !== target &&
        (inFlight.size >= 1 || nextJob.priority >= JobPriority.KEYFRAME)
      ) {
        break;
      }

      const idx = nextJob.index;
      queueMap.delete(idx);

      if (cacheRef.current.has(idx) || inFlight.has(idx) || isRetryExhausted(idx, idx === target)) {
        continue;
      }

      if (requestedBeforeSetRef.current.has(idx)) {
        statsRef.current.duplicateRequestCount += 1;
      } else {
        requestedBeforeSetRef.current.add(idx);
      }

      // Reserve memory BEFORE scheduling decode work so total decoded + in-flight stays inside H02 budget
      evictCacheIfNeeded(reservedBytesRef.current + estimatedFrameBytes);

      const controller = new AbortController();
      const requestId = ++nextRequestIdRef.current;
      const startedAt = performance.now();
      const generationId = requestGenerationRef.current;
      const enqueuedAt = nextJob.enqueuedAt ?? startedAt;
      const queueWaitMs = Math.max(0, startedAt - enqueuedAt);
      statsRef.current.totalQueueWaitMs += queueWaitMs;
      statsRef.current.queueSampleCount += 1;

      const ewmaScaledTimeout = Math.max(
        profile.requestTimeoutMs,
        thinPipeDetected ? 9500 : 0,
        Math.min(18000, Math.round(ewmaLoadMsRef.current * 4.5))
      );
      const adaptiveTimeout =
        ewmaScaledTimeout + (nextJob.priority >= JobPriority.KEYFRAME ? 1200 : 0);

      reservedBytesRef.current += estimatedFrameBytes;
      const record: ActiveRequestRecord = {
        requestId,
        generationId,
        index: idx,
        role: nextJob.role,
        state: 'FETCHING',
        isKeyframe: keyframePlanRef.current.set.has(idx),
        controller,
        enqueuedAt,
        startedAt,
        responseReceivedAt: null,
        transferredAt: null,
        decodeStartAt: null,
        decodeEndAt: null,
        reservedBytes: estimatedFrameBytes,
        reservedReleased: false,
        timeoutMs: adaptiveTimeout,
        timeoutId: null,
        cancelReason: 'none',
      };

      const transferGraceMs = thinPipeDetected ? 3600 : 1200;
      const initialWaitMs =
        !retryMapRef.current.has(idx) &&
        nextJob.priority <= JobPriority.RUNWAY &&
        (statsRef.current.networkSampleCount >= 2 || thinPipeDetected)
          ? thinPipeDetected
            ? clamp(Math.round(ewmaLoadMsRef.current * 3.5), 3200, adaptiveTimeout)
            : clamp(Math.round(ewmaLoadMsRef.current * 8), 2200, adaptiveTimeout)
          : adaptiveTimeout;
      const armRequestTimeout = (waitMs: number, checkStartedAt = startedAt) => {
        record.timeoutId = window.setTimeout(() => {
          if (!isMountedRef.current || inFlightRef.current.get(idx) !== record) return;
          const elapsed = performance.now() - checkStartedAt;
          if (
            record.state !== 'DECODING' &&
            record.responseReceivedAt === null &&
            elapsed < adaptiveTimeout - 200
          ) {
            if (initialWaitMs < adaptiveTimeout && !retryMapRef.current.has(idx) && elapsed >= initialWaitMs - 50) {
              cancelRequestRecord(record, 'timeout');
              pumpQueueRef.current();
              return;
            }
          }
          if (
            ((record.state === 'DECODING' && elapsed < adaptiveTimeout + 3600) ||
              (record.responseReceivedAt !== null && elapsed < adaptiveTimeout + transferGraceMs))
          ) {
            armRequestTimeout(thinPipeDetected ? 2600 : 1200, checkStartedAt);
            return;
          }
          cancelRequestRecord(record, 'timeout');
          pumpQueueRef.current();
        }, waitMs);
      };
      armRequestTimeout(initialWaitMs);

      inFlight.set(idx, record);
      statsRef.current.fetchStarted += 1;
      statsRef.current.highestQueuePriority = nextJob.priority;

      const fetchPriority: 'high' | 'low' | 'auto' =
        nextJob.priority === JobPriority.TARGET
          ? 'high'
          : nextJob.priority <= JobPriority.REVERSE
            ? 'auto'
            : 'low';
      loadSingleFrame(record, fetchPriority)
        .then((media) => {
          if (
            !isMountedRef.current ||
            isPageHiddenRef.current ||
            record.generationId !== requestGenerationRef.current ||
            inFlightRef.current.get(idx) !== record ||
            record.state === 'CANCELLED' ||
            record.state === 'FAILED' ||
            controller.signal.aborted
          ) {
            statsRef.current.staleRejectCount += 1;
            disposeMedia(media);
            return;
          }

          const completedAt = performance.now();
          const headersAt = record.responseReceivedAt ?? completedAt;
          const transferredAt = record.transferredAt ?? completedAt;
          const decodeStartAt = record.decodeStartAt ?? transferredAt;
          const decodeEndAt = record.decodeEndAt ?? completedAt;

          const ttfbMs = Math.max(0, headersAt - startedAt);
          const transferMs = Math.max(0, transferredAt - headersAt);
          const networkMs = ttfbMs + transferMs;
          const pureDecodeMs = Math.max(0.05, decodeEndAt - decodeStartAt);

          adaptiveStateRef.current = recordAdaptiveRuntimeSample(
            adaptiveStateRef.current,
            { networkMs, decodeMs: pureDecodeMs, now: completedAt },
            profileRef.current
          );
          ewmaLoadMsRef.current = adaptiveStateRef.current.ewmaNetworkMs;

          statsRef.current.totalTtfbMs += ttfbMs;
          statsRef.current.totalTransferMs += transferMs;
          statsRef.current.networkSampleCount += 1;

          const { width, height } = getMediaDimensions(media);
          const byteSize = estimateFrameByteSize(width, height);

          releaseReservedBytes(record);
          record.state = 'READY';
          statsRef.current.fetchCompleted += 1;
          statsRef.current.decodeCompleted += 1;
          statsRef.current.totalDecodeMs += pureDecodeMs;
          retryMapRef.current.delete(idx);

          evictCacheIfNeeded(byteSize);
          cacheRef.current.set(idx, {
            media,
            byteSize,
            lastUsed: ++lruClockRef.current,
          });
          cachedBytesRef.current += byteSize;

          const currentTarget = targetFrameRef.current;
          const displayed = displayedFrameRef.current;
          const alreadyExactOnTarget = displayed === currentTarget;
          if (!alreadyExactOnTarget && (idx === currentTarget || idx !== displayed)) {
            scheduleDraw();
          }
        })
        .catch((err: unknown) => {
          if (
            record.cancelReason === 'obsolete' ||
            record.cancelReason === 'timeout' ||
            record.cancelReason === 'unmount'
          ) {
            return;
          }
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          record.state = 'FAILED';
          const failNow = performance.now();

          if (err instanceof PermanentHttpError) {
            statsRef.current.http404Count += 1;
            retryMapRef.current.set(idx, {
              count: MAX_RETRIES_PER_FRAME + 99,
              lastFailedAt: failNow,
              nextRetryAt: Infinity,
              permanent: true,
            });
            return;
          }

          if (err instanceof DecodeFailureError) {
            statsRef.current.decodeErrorCount += 1;
          } else {
            statsRef.current.httpErrorCount += 1;
            adaptiveStateRef.current = recordAdaptiveRuntimeSample(
              adaptiveStateRef.current,
              { networkMs: Math.max(900, failNow - startedAt), decodeMs: 0, now: failNow },
              profileRef.current
            );
            ewmaLoadMsRef.current = adaptiveStateRef.current.ewmaNetworkMs;
          }

          const retryAfterMs =
            err instanceof RecoverableHttpError ? err.retryAfterMs : null;
          const prevRetry = retryMapRef.current.get(idx);
          const count = (prevRetry?.count ?? 0) + 1;
          statsRef.current.retryCount += 1;
          retryMapRef.current.set(idx, {
            count,
            lastFailedAt: failNow,
            nextRetryAt: failNow + computeRetryBackoffMs(count, retryAfterMs),
          });
        })
        .finally(() => {
          if (record.timeoutId !== null) {
            window.clearTimeout(record.timeoutId);
            record.timeoutId = null;
          }
          releaseReservedBytes(record);
          if (inFlightRef.current.get(idx) === record) {
            inFlightRef.current.delete(idx);
          }
          if (isMountedRef.current && !isPageHiddenRef.current) {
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

    const targetRetryRec = retryMapRef.current.get(target);
    if (
      targetRetryRec &&
      !targetRetryRec.permanent &&
      targetRetryRec.count <= MAX_RETRIES_PER_FRAME + 3 &&
      !cacheRef.current.has(target) &&
      !inFlight.has(target) &&
      !queueMap.has(target)
    ) {
      scheduleCooldownWakeup();
    }
  }, [
    cancelRequestRecord,
    canRetryFrame,
    evictCacheIfNeeded,
    isRetryExhausted,
    loadSingleFrame,
    releaseReservedBytes,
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
      const leadFrames = !options.isSettling
        ? computeVelocityLeadFrames({
            velocityFramesPerSec: velocityFramesPerSecRef.current,
            ewmaLoadMs: ewmaLoadMsRef.current,
            stride,
            isSettling: options.isSettling,
            horizonSeconds: 0.2,
          })
        : 0;

      const runtimeWindows = getAdaptiveWindows(profile, adaptiveStateRef.current);
      const effectiveProfile: HeroTierProfile = {
        ...profile,
        concurrency: runtimeWindows.concurrency,
        forwardWindow: runtimeWindows.forwardWindow,
        reverseWindow: runtimeWindows.reverseWindow,
      };

      updatePriorityQueue({
        queueMap: queueMapRef.current,
        target,
        direction: scrollDirectionRef.current,
        stride,
        leadFrames,
        profile: effectiveProfile,
        keyframePlan: keyframePlanRef.current,
        cacheHas: (idx) => cacheRef.current.has(idx),
        inFlightHas: (idx) => inFlightRef.current.has(idx),
        canRetry: canRetryFrame,
        isRetryExhausted,
        includeKeyframes: options.includeKeyframes && profile.allowBackgroundWarmup,
        isSettling: options.isSettling,
        allowDenseRefinement: options.allowDenseRefinement,
        generationId: requestGenerationRef.current,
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

      const t = targetFrameRef.current;
      // Promote exact settled target above any speculative work immediately on 100ms settle (H06)
      if (!cacheRef.current.has(t)) {
        for (const [k, qJob] of queueMapRef.current.entries()) {
          if (k !== t && qJob.priority >= JobPriority.KEYFRAME) {
            queueMapRef.current.delete(k);
          }
        }
      }

      scheduleDraw();
      const scrolled = t > 0 || hasScrolledRef.current;
      scheduleAroundTarget(t, {
        includeKeyframes: scrolled,
        isSettling: true,
        allowDenseRefinement: scrolled,
      });
    }, 100);
  }, [isReducedMotion, scheduleAroundTarget, scheduleDraw]);

  const syncScrollPosition = useCallback(
    (scrollYInput?: number) => {
      if (isReducedMotion) return;

      const geo = geometryRef.current;
      const scrollY = typeof scrollYInput === 'number' ? scrollYInput : window.scrollY;
      if (
        Math.abs(scrollY - lastSyncScrollYRef.current) < 0.25 &&
        lastRawProgressRef.current > 0 &&
        !(scrollY <= 1 && targetFrameRef.current > 0)
      ) {
        return;
      }
      lastSyncScrollYRef.current = scrollY;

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
      if (scrollY > 4 || nextTarget > 0) {
        startHeroMediaBootRef.current();
      }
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

      let nextState = 0;
      if (heroProgress >= 0.80) nextState = 4;
      else if (heroProgress >= 0.60) nextState = 3;
      else if (heroProgress >= 0.40) nextState = 2;
      else if (heroProgress >= 0.20) nextState = 1;

      if (nextState !== activeStateRef.current) {
        activeStateRef.current = nextState;
        setActiveStateIndex(nextState);
      }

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

  // Track reduced-motion changes dynamically
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setIsReducedMotion(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Dynamically derive geometry and canvas backing store inside ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let measureRafId: number | null = null;
    let hasMeasuredDom = false;

    const applyGeometryAndCanvas = (
      nextProfile: HeroTierProfile,
      sourceChanged: boolean,
      rawGeom: {
        containerTop: number;
        containerHeight: number;
        viewportHeight: number;
        manifestoOverlapPx: number;
        cssW: number;
        cssH: number;
      },
      allowScrollTriggerRefresh: boolean
    ) => {
      const prevGeo = geometryRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, nextProfile.maxDpr);
      const nextGeo = computeHeroGeometry({
        containerTop: rawGeom.containerTop,
        containerHeight: rawGeom.containerHeight,
        viewportHeight: rawGeom.viewportHeight,
        manifestoOverlapPx: rawGeom.manifestoOverlapPx,
        canvasCssWidth: rawGeom.cssW,
        canvasCssHeight: rawGeom.cssH,
        dpr,
      });
      geometryRef.current = nextGeo;

      if (
        allowScrollTriggerRefresh &&
        Math.abs(nextGeo.totalScrollSpan - prevGeo.totalScrollSpan) > 12 &&
        resizeRefreshRafRef.current === null
      ) {
        resizeRefreshRafRef.current = window.requestAnimationFrame(() => {
          resizeRefreshRafRef.current = null;
          scheduleScrollSyncRefresh();
        });
      }

      const targetW = Math.round(rawGeom.cssW * dpr);
      const targetH = Math.round(rawGeom.cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        ctxRef.current = canvas.getContext('2d', { alpha: false });
        // Treat viewport backing-store resize as a fresh initial paint rather than quality-refinement telemetry
        displayedFrameRef.current = -1;
        displayedIsAtlasRef.current = false;

        const selection = selectBestRenderSource({
          target: targetFrameRef.current,
          displayed: -1,
          displayedIsAtlas: false,
          direction: scrollDirectionRef.current,
          isSettled: true,
          cacheKeys: cacheRef.current.keys(),
          atlasLoaded: false,
        });
        if (selection) {
          drawSourceToCanvas(selection.source, selection.frameIndex, selection.isExact);
        }
      }

      if (sourceChanged && !isReducedMotion) {
        const scrolled = targetFrameRef.current > 0 || hasScrolledRef.current;
        scheduleAroundTarget(targetFrameRef.current, {
          includeKeyframes: scrolled,
          isSettling: true,
          allowDenseRefinement: scrolled,
        });
      }
    };

    const syncProfileSwitch = () => {
      const nextProfile = detectHeroProfile();
      const strideChanged = nextProfile.keyframeStride !== profileRef.current.keyframeStride;
      const sourceChanged = nextProfile.useMobileFrames !== profileRef.current.useMobileFrames;
      profileRef.current = nextProfile;

      if (strideChanged) {
        keyframePlanRef.current = buildKeyframePlan(nextProfile.keyframeStride);
      }
      if (sourceChanged) {
        requestGenerationRef.current += 1;
        for (const rec of inFlightRef.current.values()) {
          rec.cancelReason = 'obsolete';
          releaseReservedBytes(rec);
          rec.controller.abort();
          if (rec.timeoutId !== null) window.clearTimeout(rec.timeoutId);
        }
        inFlightRef.current.clear();
        queueMapRef.current.clear();
        retryMapRef.current.clear();
        reservedBytesRef.current = 0;
        adaptiveStateRef.current = createAdaptiveRuntimeState(nextProfile);
        ewmaLoadMsRef.current = adaptiveStateRef.current.ewmaNetworkMs;
        slowPipeLatchRef.current = false;
        const oldCache = cacheRef.current;
        for (const entry of oldCache.values()) {
          disposeMedia(entry.media);
        }
        oldCache.clear();
        cachedBytesRef.current = 0;
        displayedFrameRef.current = -1;
        displayedIsAtlasRef.current = false;
      }
      return { nextProfile, sourceChanged };
    };

    const measureAndSizeCanvas = () => {
        const { nextProfile, sourceChanged } = syncProfileSwitch();
        if (sourceChanged) {
          requestedBeforeSetRef.current.clear();
        }
        const prevGeo = geometryRef.current;
        const viewportHeight = Math.max(1, window.innerHeight);
        const viewportWidth = Math.max(1, window.innerWidth);

        // Batch all DOM layout reads BEFORE mutating canvas width/height to avoid forced synchronous reflow
        const cssW = Math.max(1, Math.round(canvas.clientWidth || viewportWidth));
        if (
          hasMeasuredDom &&
          prevGeo.canvasCssWidth > 0 &&
          viewportWidth < 768 &&
          cssW === prevGeo.canvasCssWidth &&
          Math.abs(viewportHeight - prevGeo.viewportHeight) <= 100
        ) {
          return;
        }

      const rect = container.getBoundingClientRect();
      const containerTop = rect.top + window.scrollY;
      const containerHeight = container.offsetHeight;
      let manifestoOverlapPx = viewportHeight;
      const nextEl = container.nextElementSibling as HTMLElement | null;
      if (nextEl) {
        const parsedMarginTop = parseFloat(window.getComputedStyle(nextEl).marginTop);
        if (Number.isFinite(parsedMarginTop) && parsedMarginTop < 0) {
          manifestoOverlapPx = Math.abs(parsedMarginTop);
        }
      }
      const cssH = Math.max(1, Math.round(canvas.clientHeight || viewportHeight));

      const wasMeasured = hasMeasuredDom;
      hasMeasuredDom = true;
      applyGeometryAndCanvas(
        nextProfile,
        sourceChanged,
        { containerTop, containerHeight, viewportHeight, manifestoOverlapPx, cssW, cssH },
        wasMeasured
      );
    };

    // Synchronous initial estimate using pre-commit viewport metrics ONLY (zero forced layout reads during mount commit),
    // followed by exact DOM measurement and ResizeObserver attachment cleanly after Frame 1 paints.
    let postPaintTimerId: number | null = null;
    let observer: ResizeObserver | null = null;
    let listenersAttached = false;
    {
      const boot = initialBootRef.current ?? {
        profile: profileRef.current,
        vw: 1440,
        vh: 900,
      };
      const estContainerFactor = boot.vw < 768 ? 8.0 : 9.5;
      applyGeometryAndCanvas(
        boot.profile,
        false,
        {
          containerTop: 0,
          containerHeight: Math.round(boot.vh * estContainerFactor),
          viewportHeight: boot.vh,
          manifestoOverlapPx: boot.vh,
          cssW: boot.vw,
          cssH: boot.vh,
        },
        false
      );
    }

    if (isReducedMotion) {
      return () => {};
    }

    measureRafId = window.requestAnimationFrame(() => {
      measureRafId = null;
      postPaintTimerId = window.setTimeout(() => {
        postPaintTimerId = null;
        measureAndSizeCanvas();
        lastSyncScrollYRef.current = -9999;
        syncScrollPosition();
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(() => {
            measureAndSizeCanvas();
            lastSyncScrollYRef.current = -9999;
            syncScrollPosition();
          });
          observer.observe(container);
          observer.observe(canvas);
        }
        window.addEventListener('resize', measureAndSizeCanvas, { passive: true });
        window.addEventListener('orientationchange', measureAndSizeCanvas, { passive: true });
        window.addEventListener('tmr:below-fold-mounted', measureAndSizeCanvas);
        listenersAttached = true;
      }, 0);
    });

    return () => {
      if (observer) observer.disconnect();
      if (measureRafId !== null) {
        window.cancelAnimationFrame(measureRafId);
        measureRafId = null;
      }
      if (postPaintTimerId !== null) {
        window.clearTimeout(postPaintTimerId);
        postPaintTimerId = null;
      }
      if (resizeRefreshRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRefreshRafRef.current);
        resizeRefreshRafRef.current = null;
      }
      if (listenersAttached) {
        window.removeEventListener('resize', measureAndSizeCanvas);
        window.removeEventListener('orientationchange', measureAndSizeCanvas);
        window.removeEventListener('tmr:below-fold-mounted', measureAndSizeCanvas);
      }
    };
  }, [drawSourceToCanvas, isReducedMotion, scheduleAroundTarget, syncScrollPosition]);

  // Effect 1: Hero Loader, Compact 60-Frame Fallback Atlas, & Telemetry Lifecycle
  useEffect(() => {
    isMountedRef.current = true;
    const cache = cacheRef.current;
    const inFlight = inFlightRef.current;

    const win = window as unknown as Record<string, unknown>;
    const telemetryExposed = shouldExposeTelemetry();
    telemetryEnabledRef.current = telemetryExposed;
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
          displayedIsAtlas: displayedIsAtlasRef.current,
          frameLag: Math.abs(targetFrameRef.current - displayedFrameRef.current),
          activeStateIndex: activeStateRef.current,
          scrollVelocity: Number(velocityPxPerSecRef.current.toFixed(1)),
          targetVelocity: Number(velocityFramesPerSecRef.current.toFixed(1)),
          adaptiveStride: adaptiveStrideRef.current,
          direction: scrollDirectionRef.current,
          exactCacheHit: cacheRef.current.has(targetFrameRef.current),
          decodedCacheSize: cacheRef.current.size,
          cacheCapacity: profileRef.current.maxCacheSize,
          cachedBytes: cachedBytesRef.current,
          cachedMiB: Number((cachedBytesRef.current / (1024 * 1024)).toFixed(2)),
          maxCacheBytes: profileRef.current.maxCacheBytes,
          maxCacheMiB: Number((profileRef.current.maxCacheBytes / (1024 * 1024)).toFixed(2)),
          atlasUrl: null,
          atlasLoaded: false,
          atlasBytes: 0,
          atlasDrawCount: 0,
          runtimeConstrained: statsRef.current.runtimeConstrained,
          effectiveConcurrency: adaptiveStateRef.current.concurrency,
          adaptiveTierChanges: adaptiveStateRef.current.tierChanges,
          generationId: requestGenerationRef.current,
          reservedBytes: reservedBytesRef.current,
          reservedMiB: Number((reservedBytesRef.current / (1024 * 1024)).toFixed(2)),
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
          avgQueueWaitMs:
            statsRef.current.queueSampleCount > 0
              ? Number((statsRef.current.totalQueueWaitMs / statsRef.current.queueSampleCount).toFixed(2))
              : 0,
          avgTtfbMs:
            statsRef.current.networkSampleCount > 0
              ? Number((statsRef.current.totalTtfbMs / statsRef.current.networkSampleCount).toFixed(2))
              : 0,
          avgTransferMs:
            statsRef.current.networkSampleCount > 0
              ? Number((statsRef.current.totalTransferMs / statsRef.current.networkSampleCount).toFixed(2))
              : 0,
          avgDrawMs:
            statsRef.current.drawSampleCount > 0
              ? Number((statsRef.current.totalDrawMs / statsRef.current.drawSampleCount).toFixed(2))
              : 0,
          avgMainThreadDelayMs:
            statsRef.current.mainThreadDelaySamples > 0
              ? Number((statsRef.current.totalMainThreadDelayMs / statsRef.current.mainThreadDelaySamples).toFixed(2))
              : 0,
          ewmaNetworkMs: Number(adaptiveStateRef.current.ewmaNetworkMs.toFixed(1)),
          ewmaDecodeMs: Number(adaptiveStateRef.current.ewmaDecodeMs.toFixed(1)),
          staleRejectCount: statsRef.current.staleRejectCount,
          decodeErrorCount: statsRef.current.decodeErrorCount,
          http404Count: statsRef.current.http404Count,
          httpErrorCount: statsRef.current.httpErrorCount,
          cacheHitCount: statsRef.current.cacheHitCount,
          exactDrawCount: statsRef.current.exactDrawCount,
          fallbackDrawCount: statsRef.current.fallbackDrawCount,
          indexChangeCount: statsRef.current.indexChangeCount,
          refinementDrawCount: statsRef.current.refinementDrawCount,
          drawSeq: statsRef.current.drawSeq,
          recentDrawEvents: drawEventsRef.current.slice(-MAX_DRAW_EVENT_LOG),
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
            geometryRef.current.containerTop +
              geometryRef.current.containerHeight -
              geometryRef.current.exitHoldPx -
              window.scrollY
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
      hasDrawnRef.current = false;
      setHasDrawnCanvasFrame(false);
      setActiveStateIndex(0);
      return () => {
        isMountedRef.current = false;
        if (telemetryExposed) {
          delete win.__TMR_HERO_TELEMETRY__;
        }
      };
    }

    const navConnection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    const isSaveData = Boolean(navConnection?.saveData);

    const initialOffset = Math.max(0, window.scrollY - geometryRef.current.containerTop);
    const initialHeroProgress = clamp(initialOffset / geometryRef.current.heroTravelPx, 0, 1);
    const initialTarget = clamp(
      Math.round(initialHeroProgress * LAST_FRAME_INDEX),
      0,
      LAST_FRAME_INDEX
    );
    targetFrameRef.current = initialTarget;

    // Preserve first-frame LCP paint, then immediately start bounded sharp nearby & strategic keyframe prep (H03)
    let bootStarted = false;
    let bootTimerId: number | null = null;
    let bootIdleId: number | null = null;
    const posterEl = posterImgRef.current;

    const enqueueInitialWarmup = () => {
      if (!isMountedRef.current || isPageHiddenRef.current) return;
      const scrolled = targetFrameRef.current > 0 || hasScrolledRef.current;
      scheduleAroundTarget(targetFrameRef.current, {
        includeKeyframes: scrolled && !isSaveData,
        isSettling: true,
        allowDenseRefinement: scrolled,
      });
    };

    const startHeroMediaBoot = () => {
      if (bootStarted || !isMountedRef.current) return;
      bootStarted = true;
      startHeroMediaBootRef.current = () => {};
      if (bootTimerId !== null) {
        window.clearTimeout(bootTimerId);
        bootTimerId = null;
      }
      if (bootIdleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(bootIdleId);
        bootIdleId = null;
      }
      posterEl?.removeEventListener('load', onPosterReadyForBoot);
      posterEl?.removeEventListener('error', onPosterReadyForBoot);

      if (window.scrollY > 4 || targetFrameRef.current > 0 || hasScrolledRef.current) {
        enqueueInitialWarmup();
        return;
      }

      scheduleAroundTarget(0, {
        includeKeyframes: false,
        isSettling: true,
        allowDenseRefinement: false,
      });
      if (!isSaveData) {
        if (typeof window.requestIdleCallback === 'function') {
          bootIdleId = window.requestIdleCallback(
            () => {
              bootIdleId = null;
              enqueueInitialWarmup();
            },
            { timeout: 120 }
          );
        } else {
          bootTimerId = window.setTimeout(() => {
            bootTimerId = null;
            enqueueInitialWarmup();
          }, 16);
        }
      }
    };
    startHeroMediaBootRef.current = startHeroMediaBoot;

    const onPosterReadyForBoot = () => {
      if (bootStarted || !isMountedRef.current) return;
      if (bootTimerId !== null) {
        window.clearTimeout(bootTimerId);
        bootTimerId = null;
      }
      window.requestAnimationFrame(() => {
        if (!bootStarted && isMountedRef.current) {
          startHeroMediaBoot();
        }
      });
    };

    if (initialTarget > 0 || window.scrollY > 4) {
      startHeroMediaBoot();
    } else if (posterEl && posterEl.complete && posterEl.naturalWidth > 0) {
      onPosterReadyForBoot();
    } else {
      posterEl?.addEventListener('load', onPosterReadyForBoot, { once: true });
      posterEl?.addEventListener('error', onPosterReadyForBoot, { once: true });
      bootTimerId = window.setTimeout(startHeroMediaBoot, 150);
    }

    let visObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && containerRef.current) {
      visObserver = new IntersectionObserver(
        (entries) => {
          const isVisible = entries.some((entry) => entry.isIntersecting);
          const wasVisible = isNearViewportRef.current;
          isNearViewportRef.current = isVisible;
          if (isVisible && !wasVisible && isMountedRef.current && bootStarted) {
            const scrolled = targetFrameRef.current > 0 || hasScrolledRef.current;
            scheduleAroundTarget(targetFrameRef.current, {
              includeKeyframes: scrolled && !isSaveData,
              isSettling: isSettledRef.current,
              allowDenseRefinement: scrolled,
            });
          }
        },
        { rootMargin: '450px 0px' }
      );
      visObserver.observe(containerRef.current);
    }

    const clearScheduledTimers = () => {
      if (bootIdleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(bootIdleId);
        bootIdleId = null;
      }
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
    };

    const abortAllPending = () => {
      requestGenerationRef.current += 1;
      clearScheduledTimers();
      for (const rec of inFlight.values()) {
        rec.cancelReason = 'unmount';
        if (rec.timeoutId !== null) {
          window.clearTimeout(rec.timeoutId);
          rec.timeoutId = null;
        }
        releaseReservedBytes(rec);
        rec.controller.abort();
      }
      inFlight.clear();
      reservedBytesRef.current = 0;
    };

    const handlePageHide = () => {
      isPageHiddenRef.current = true;
      abortAllPending();
    };
    const handlePageShow = (ev: PageTransitionEvent) => {
      isPageHiddenRef.current = false;
      if (ev.persisted && isMountedRef.current) {
        scheduleAroundTarget(targetFrameRef.current, {
          includeKeyframes: !isSaveData,
          isSettling: true,
          allowDenseRefinement: true,
        });
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        isPageHiddenRef.current = true;
        abortAllPending();
      } else {
        isPageHiddenRef.current = false;
        if (isMountedRef.current) {
          scheduleAroundTarget(targetFrameRef.current, {
            includeKeyframes: !isSaveData,
            isSettling: isSettledRef.current,
            allowDenseRefinement: true,
          });
        }
      }
    };
    const handleOnline = () => {
      if (!isMountedRef.current || isPageHiddenRef.current) return;
      retryMapRef.current.clear();
      scheduleAroundTarget(targetFrameRef.current, {
        includeKeyframes: !isSaveData,
        isSettling: true,
        allowDenseRefinement: true,
      });
    };
    isPageHiddenRef.current = document.visibilityState === 'hidden';
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      isMountedRef.current = false;
      isPageHiddenRef.current = true;
      if (bootTimerId !== null) {
        window.clearTimeout(bootTimerId);
        bootTimerId = null;
      }
      posterEl?.removeEventListener('load', onPosterReadyForBoot);
      posterEl?.removeEventListener('error', onPosterReadyForBoot);
      startHeroMediaBootRef.current = () => {};
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      visObserver?.disconnect();
      abortAllPending();
      displayedFrameRef.current = -1;
      displayedIsAtlasRef.current = false;
      hasDrawnRef.current = false;
      setHasDrawnCanvasFrame(false);
      telemetryEnabledRef.current = false;
      drawEventsRef.current = [];
      if (telemetryExposed) {
        delete win.__TMR_HERO_TELEMETRY__;
      }

      queueMapRef.current.clear();
      retryMapRef.current.clear();
      requestedBeforeSetRef.current.clear();

      for (const entry of cache.values()) {
        disposeMedia(entry.media);
      }
      cache.clear();
      cachedBytesRef.current = 0;
    };
  }, [isReducedMotion, releaseReservedBytes, scheduleAroundTarget, scheduleDraw]);

  // Effect 2: Deduplicated Scroll Listener Lifecycle (Lenis when active on desktop, native scroll otherwise)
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
      syncScrollPosition(lenis.scroll);
    } else {
      window.addEventListener('scroll', onNativeScroll, { passive: true });
      syncScrollPosition(window.scrollY);
    }

    return () => {
      if (lenis) {
        lenis.off('scroll', onLenisScroll);
      } else {
        window.removeEventListener('scroll', onNativeScroll);
      }
    };
  }, [lenis, isReducedMotion, syncScrollPosition]);

  const effectiveStateIndex = isReducedMotion ? 0 : activeStateIndex;

  return (
    <section
      ref={containerRef}
      data-navbar-theme="dark"
      className={`relative w-full bg-tmr-black selection:bg-tmr-orange selection:text-white z-10 ${
        isReducedMotion
          ? 'min-h-[100svh] h-auto'
          : 'h-[800vh] supports-[height:800svh]:h-[800svh] md:h-[950vh]'
      }`}
    >
      {/* FULL-VIEWPORT STICKY CONTAINER */}
      <div
        ref={stickyRef}
        className={`${
          isReducedMotion ? 'relative h-[100svh] min-h-[100svh]' : 'sticky top-0 left-0 h-[100svh] min-h-[100svh]'
        } w-full overflow-hidden flex flex-col justify-between origin-center bg-[#050505]`}
      >
        {/* IMMEDIATE LCP BACKDROP */}
        <picture className="contents pointer-events-none">
          <source
            media="(max-width: 767px)"
            type="image/avif"
            srcSet={heroMediaManifest.posters['poster-mobile-720'].avif}
          />
          <source
            media="(max-width: 767px)"
            type="image/webp"
            srcSet={heroMediaManifest.posters['poster-mobile-720'].webp}
          />
          <source
            media="(min-width: 1600px)"
            type="image/avif"
            srcSet={heroMediaManifest.posters['poster-desktop-1920'].avif}
          />
          <source
            media="(min-width: 1600px)"
            type="image/webp"
            srcSet={heroMediaManifest.posters['poster-desktop-1920'].webp}
          />
          <source
            type="image/avif"
            srcSet={heroMediaManifest.posters['poster-desktop-1440'].avif}
          />
          <img
            ref={posterImgRef}
            src={heroMediaManifest.posters['poster-desktop-1440'].webp}
            alt="Luxury automotive detailing inside the TMR AI Car Care studio"
            width={1920}
            height={1080}
            fetchPriority="high"
            decoding="sync"
            className="hero-stage-media pointer-events-none z-0"
          />
        </picture>

        {/* FULL-VIEWPORT SCRUBBING CANVAS LAYER */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`absolute inset-0 w-full h-full pointer-events-none z-0 ${
            hasDrawnCanvasFrame && !isReducedMotion ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* ORIGINAL FULL-BLEED CINEMATIC VIGNETTE OVERLAY (H05) */}
        <div className="absolute inset-0 bg-gradient-to-t from-tmr-black/70 via-tmr-black/20 to-transparent pointer-events-none z-[1]" />

        {/* CINEMATIC SPATIAL EDITORIAL OVERLAY (SAFE MOBILE LOWER BAND / PRESERVED DESKTOP CORNERS) */}
        <div className="relative z-10 w-full flex-1 min-h-0 pointer-events-none">

          {/* STATE 01 — SURFACE */}
          <div
            ref={(el) => {
              statePanelRefs.current[0] = el;
            }}
            aria-hidden={effectiveStateIndex !== 0}
            className={`hero-overlay-panel absolute left-[6vw] lg:left-[8vw] top-[28vh] sm:top-[36vh] md:top-[44vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-xl transition-all duration-500 ease-out ${
              effectiveStateIndex === 0
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h1 className="hero-overlay-title font-intertight font-extrabold text-[clamp(2rem,8.4vw,5.25rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3 md:mb-4">
              THE ART OF CAR CARE.
            </h1>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-4 md:mb-6 leading-tight">
              Precision begins with the surface.
            </p>
            <div>
              <Link
                to="/services"
                tabIndex={effectiveStateIndex === 0 ? 0 : -1}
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

          {/* STATE 02 — REVEAL */}
          <div
            ref={(el) => {
              statePanelRefs.current[1] = el;
            }}
            aria-hidden={effectiveStateIndex !== 1}
            className={`hero-overlay-panel absolute left-[6vw] lg:left-[8vw] top-[16vh] md:top-[22vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-lg transition-all duration-500 ease-out ${
              effectiveStateIndex === 1
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(1.75rem,7.2vw,4.5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-2 md:mb-3">
              EVERY SURFACE MATTERS.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Paint. Reflection. Finish.
            </p>
          </div>

          {/* STATE 03 — APPROACH */}
          <div
            ref={(el) => {
              statePanelRefs.current[2] = el;
            }}
            aria-hidden={effectiveStateIndex !== 2}
            className={`hero-overlay-panel absolute right-[6vw] lg:right-[8vw] top-[32vh] sm:top-[40vh] md:top-[48vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-md text-left transition-all duration-500 ease-out ${
              effectiveStateIndex === 2
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(1.75rem,7.2vw,4.5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-2 md:mb-3">
              PRECISION IN MOTION.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Measured work. Controlled finish.
            </p>
          </div>

          {/* STATE 04 — CRAFT */}
          <div
            ref={(el) => {
              statePanelRefs.current[3] = el;
            }}
            aria-hidden={effectiveStateIndex !== 3}
            className={`hero-overlay-panel absolute right-[6vw] lg:right-[8vw] top-[16vh] md:top-[20vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-md text-left transition-all duration-500 ease-out ${
              effectiveStateIndex === 3
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(1.75rem,7.2vw,4.5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-2 md:mb-3">
              CRAFT, NOT COMMERCE.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Every pass is intentional.
            </p>
          </div>

          {/* STATE 05 — FINISH */}
          <div
            ref={(el) => {
              statePanelRefs.current[4] = el;
            }}
            aria-hidden={effectiveStateIndex !== 4}
            className={`hero-overlay-panel absolute left-[6vw] lg:left-[8vw] top-[28vh] sm:top-[36vh] md:top-[44vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-xl transition-all duration-500 ease-out ${
              effectiveStateIndex === 4
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-4 scale-[0.98] pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(2rem,8.4vw,5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3 md:mb-4">
              FINISHED WITH INTENT.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-4 md:mb-6 leading-tight">
              The final surface is the standard.
            </p>
            <div>
              <Link
                to="/services"
                tabIndex={effectiveStateIndex === 4 ? 0 : -1}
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

        {/* MINIMAL SUBTLE BOTTOM INDICATOR, SKIP LINK & INITIAL SCROLL CUE */}
        <div className="relative z-20 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] px-5 sm:px-6 md:px-12 flex items-center justify-between font-intertight pointer-events-none">
          <div className="flex items-center gap-4 pointer-events-auto">
            {/* Scroll Cue */}
            <div
              className={`flex items-center gap-2 transition-opacity duration-500 ${
                hasScrolled || isReducedMotion ? 'hidden' : 'opacity-100'
              }`}
            >
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/75">SCROLL</span>
              <span className="text-[#FF4B00] text-xs font-bold motion-safe:animate-bounce">↓</span>
            </div>

            {!isReducedMotion && (
              <a
                href="#manifesto"
                aria-label="SKIP INTRO — jump past hero animation to manifesto"
                className="min-h-[44px] px-2 -mx-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-white/75 hover:text-[#FF4B00] transition-colors"
              >
                <span>SKIP INTRO</span>
                <span className="text-[#FF4B00]" aria-hidden="true">↓</span>
              </a>
            )}
          </div>

          {!isReducedMotion && (
            <div className="flex items-center gap-3 text-xs font-bold text-white/70 tracking-widest uppercase">
              <span className="text-[#FF4B00]">0{Math.min(5, activeStateIndex + 1)}</span>
              <span className="w-6 h-[1.5px] bg-[#FF4B00]/60 inline-block" />
              <span>05</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
