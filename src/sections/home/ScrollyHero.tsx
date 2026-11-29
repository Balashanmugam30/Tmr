import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useLenis } from '@/layouts/RootLayout';

const TOTAL_FRAMES = 960;
const LAST_FRAME_INDEX = TOTAL_FRAMES - 1;
/**
 * Hero container is 600vh tall and ManifestoSection overlaps with -mt-[100vh].
 * ManifestoSection therefore enters the viewport bottom at scrollY = 400vh,
 * which equals 400vh / 500vh = 0.80 of the total sticky travel distance.
 */
const SEQUENCE_END = 0.80;
const ABORT_JUMP_THRESHOLD = 24;
const FAILED_RETRY_COOLDOWN_MS = 4000;

type DecodedFrameMedia = ImageBitmap | HTMLImageElement;

interface CachedFrameEntry {
  media: DecodedFrameMedia;
  lastUsed: number;
}

interface HeroTierProfile {
  useMobileFrames: boolean;
  maxCacheSize: number;
  maxDpr: number;
  concurrency: number;
  forwardWindow: number;
  reverseWindow: number;
  keyframeStride: number;
  allowBackgroundWarmup: boolean;
}

interface QueuedFrameJob {
  index: number;
  priority: number;
  distance: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getFrameUrl(frameIndex: number, useMobileFrames: boolean): string {
  const frameNumber = String(clamp(frameIndex, 0, LAST_FRAME_INDEX) + 1).padStart(4, '0');
  const dir = useMobileFrames ? 'hero-sequence-mobile' : 'hero-sequence';
  return `/${dir}/frame-${frameNumber}.webp`;
}

function detectHeroProfile(): HeroTierProfile {
  if (typeof window === 'undefined') {
    return {
      useMobileFrames: false,
      maxCacheSize: 72,
      maxDpr: 1.5,
      concurrency: 4,
      forwardWindow: 12,
      reverseWindow: 6,
      keyframeStride: 24,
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
  const isSlowNetwork = saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g';
  const useMobileFrames = isMobileViewport || saveData;

  if (isSlowNetwork) {
    return {
      useMobileFrames,
      maxCacheSize: 36,
      maxDpr: isMobileViewport ? 1.2 : 1.35,
      concurrency: 2,
      forwardWindow: 6,
      reverseWindow: 3,
      keyframeStride: 48,
      allowBackgroundWarmup: false,
    };
  }

  if (isMobileViewport || memoryGb <= 3 || cores <= 4) {
    return {
      useMobileFrames,
      maxCacheSize: 44,
      maxDpr: 1.25,
      concurrency: 3,
      forwardWindow: 8,
      reverseWindow: 4,
      keyframeStride: 32,
      allowBackgroundWarmup: true,
    };
  }

  if (memoryGb >= 8 && cores >= 8 && window.innerWidth >= 1024) {
    return {
      useMobileFrames: false,
      maxCacheSize: 112,
      maxDpr: 1.75,
      concurrency: 6,
      forwardWindow: 18,
      reverseWindow: 8,
      keyframeStride: 24,
      allowBackgroundWarmup: true,
    };
  }

  return {
    useMobileFrames,
    maxCacheSize: 72,
    maxDpr: 1.5,
    concurrency: 4,
    forwardWindow: 12,
    reverseWindow: 6,
    keyframeStride: 24,
    allowBackgroundWarmup: true,
  };
}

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

export const ScrollyHero: React.FC = () => {
  const { lenis } = useLenis();
  const containerRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [hasDrawnCanvasFrame, setHasDrawnCanvasFrame] = useState(false);
  const [activeStateIndex, setActiveStateIndex] = useState(0);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [isReducedMotion, setIsReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  // Engine runtime state (all refs keep scroll handling zero-allocation and synchronous)
  const profileRef = useRef<HeroTierProfile>(detectHeroProfile());
  const cacheRef = useRef<Map<number, CachedFrameEntry>>(new Map());
  const inFlightRef = useRef<Map<number, AbortController>>(new Map());
  const failedAtRef = useRef<Map<number, number>>(new Map());
  const queuedSetRef = useRef<Set<number>>(new Set());
  const queueRef = useRef<QueuedFrameJob[]>([]);
  const lruClockRef = useRef(0);

  const targetFrameRef = useRef(0);
  const displayedFrameRef = useRef(-1);
  const scrollDirectionRef = useRef<1 | -1>(1);
  const lastRawProgressRef = useRef(0);
  const lastHeroProgressRef = useRef(0);
  const activeStateRef = useRef(0);
  const hasScrolledRef = useRef(false);
  const hasDrawnRef = useRef(false);
  const drawRafIdRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  // Cached geometry measured only on mount / ResizeObserver so scroll stays reflow-free
  const geometryRef = useRef({
    containerTop: 0,
    totalScrollSpan: 1,
    heroTravelPx: 1,
    canvasCssWidth: 0,
    canvasCssHeight: 0,
    dpr: 1,
  });

  // Telemetry counters for automated verification
  const statsRef = useRef({
    fetchCount: 0,
    decodeCount: 0,
    abortedCount: 0,
    totalDecodeMs: 0,
    cacheHitCount: 0,
    fallbackDrawCount: 0,
    exactDrawCount: 0,
  });

  const drawMediaToCanvas = useCallback((frameIndex: number, isExactMatch: boolean): boolean => {
    const canvas = canvasRef.current;
    const entry = cacheRef.current.get(frameIndex);
    if (!canvas || !entry) return false;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return false;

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

    ctx.drawImage(entry.media, offsetX, offsetY, drawWidth, drawHeight);
    entry.lastUsed = ++lruClockRef.current;
    displayedFrameRef.current = frameIndex;

    if (isExactMatch) {
      statsRef.current.exactDrawCount += 1;
    } else {
      statsRef.current.fallbackDrawCount += 1;
    }

    if (!hasDrawnRef.current) {
      hasDrawnRef.current = true;
      setHasDrawnCanvasFrame(true);
    }

    return true;
  }, []);

  const findNearestReadyFrame = useCallback((target: number): number | null => {
    if (cacheRef.current.has(target)) return target;

    let bestFrame: number | null = null;
    let bestDistance = Infinity;
    const dir = scrollDirectionRef.current;

    for (const key of cacheRef.current.keys()) {
      const diff = key - target;
      const dist = Math.abs(diff);
      // Slight directional bias breaks equidistant ties toward scroll travel direction.
      const weightedDist = (diff * dir < 0 ? dist + 0.25 : dist);
      if (weightedDist < bestDistance) {
        bestDistance = weightedDist;
        bestFrame = key;
      }
    }

    return bestFrame;
  }, []);

  const scheduleDraw = useCallback(() => {
    if (!isMountedRef.current || drawRafIdRef.current !== null) return;

    drawRafIdRef.current = window.requestAnimationFrame(() => {
      drawRafIdRef.current = null;
      if (!isMountedRef.current) return;

      const target = targetFrameRef.current;
      if (cacheRef.current.has(target)) {
        statsRef.current.cacheHitCount += 1;
        if (displayedFrameRef.current !== target) {
          drawMediaToCanvas(target, true);
        }
        return;
      }

      // Draw closest cached frame immediately while exact target frame decodes asynchronously.
      const nearest = findNearestReadyFrame(target);
      if (nearest !== null && nearest !== displayedFrameRef.current) {
        const currentDist =
          displayedFrameRef.current >= 0 ? Math.abs(displayedFrameRef.current - target) : Infinity;
        const candidateDist = Math.abs(nearest - target);
        if (candidateDist < currentDist) {
          drawMediaToCanvas(nearest, false);
        }
      }
    });
  }, [drawMediaToCanvas, findNearestReadyFrame]);

  const evictCacheIfNeeded = useCallback(() => {
    const cache = cacheRef.current;
    const limit = profileRef.current.maxCacheSize;
    if (cache.size < limit) return;

    const target = targetFrameRef.current;
    const displayed = displayedFrameRef.current;

    while (cache.size >= limit) {
      let evictKey: number | null = null;
      let highestScore = -Infinity;

      for (const [key, entry] of cache.entries()) {
        // Protect currently visible frame, target frame, first/last frames, and active target neighborhood.
        if (
          key === displayed ||
          key === target ||
          key === 0 ||
          key === LAST_FRAME_INDEX ||
          Math.abs(key - target) <= 2
        ) {
          continue;
        }

        const distanceScore = Math.abs(key - target);
        const ageScore = (lruClockRef.current - entry.lastUsed) * 0.05;
        const score = distanceScore + ageScore;
        if (score > highestScore) {
          highestScore = score;
          evictKey = key;
        }
      }

      if (evictKey === null) break;

      const doomed = cache.get(evictKey);
      cache.delete(evictKey);
      if (doomed && evictKey !== displayedFrameRef.current) {
        queueMicrotask(() => disposeMedia(doomed.media));
      }
    }
  }, []);

  const loadSingleFrame = useCallback(async (frameIndex: number, signal: AbortSignal): Promise<DecodedFrameMedia> => {
    const url = getFrameUrl(frameIndex, profileRef.current.useMobileFrames);

    if (typeof createImageBitmap === 'function') {
      const response = await fetch(url, {
        signal,
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading frame ${frameIndex}`);
      }
      const blob = await response.blob();
      if (signal.aborted) {
        throw new DOMException('Aborted before decode', 'AbortError');
      }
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
        reject(new Error(`Image load error for frame ${frameIndex}`));
      };
      img.src = url;
    });
  }, []);

  const pumpQueue = useCallback(() => {
    if (!isMountedRef.current) return;

    const maxConcurrency = profileRef.current.concurrency;
    const inFlight = inFlightRef.current;

    while (inFlight.size < maxConcurrency && queueRef.current.length > 0) {
      queueRef.current.sort((a, b) => a.priority - b.priority || a.distance - b.distance);
      const nextJob = queueRef.current.shift();
      if (!nextJob) break;

      const idx = nextJob.index;
      queuedSetRef.current.delete(idx);

      if (cacheRef.current.has(idx) || inFlight.has(idx)) {
        continue;
      }

      const lastFailedAt = failedAtRef.current.get(idx);
      if (lastFailedAt !== undefined && performance.now() - lastFailedAt < FAILED_RETRY_COOLDOWN_MS) {
        continue;
      }

      const controller = new AbortController();
      inFlight.set(idx, controller);
      statsRef.current.fetchCount += 1;

      const decodeStart = performance.now();
      loadSingleFrame(idx, controller.signal)
        .then((media) => {
          if (!isMountedRef.current || controller.signal.aborted) {
            disposeMedia(media);
            return;
          }

          statsRef.current.decodeCount += 1;
          statsRef.current.totalDecodeMs += performance.now() - decodeStart;
          failedAtRef.current.delete(idx);

          evictCacheIfNeeded();
          cacheRef.current.set(idx, {
            media,
            lastUsed: ++lruClockRef.current,
          });

          const currentTarget = targetFrameRef.current;
          const displayed = displayedFrameRef.current;
          const isTarget = idx === currentTarget;
          const isCloserFallback =
            displayed < 0 ||
            Math.abs(idx - currentTarget) < Math.abs(displayed - currentTarget);

          if (isTarget || isCloserFallback) {
            scheduleDraw();
          }
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          failedAtRef.current.set(idx, performance.now());
        })
        .finally(() => {
          if (inFlightRef.current.get(idx) === controller) {
            inFlightRef.current.delete(idx);
          }
          if (isMountedRef.current) {
            pumpQueue();
          }
        });
    }
  }, [evictCacheIfNeeded, loadSingleFrame, scheduleDraw]);

  const abortStaleFetches = useCallback((newTarget: number) => {
    for (const [idx, controller] of inFlightRef.current.entries()) {
      // Protect frame 0 only while canvas has not drawn its first frame yet.
      if (idx === 0 && displayedFrameRef.current < 0) continue;
      if (Math.abs(idx - newTarget) > ABORT_JUMP_THRESHOLD) {
        controller.abort();
        inFlightRef.current.delete(idx);
        statsRef.current.abortedCount += 1;
      }
    }
  }, []);

  const scheduleAroundTarget = useCallback(
    (target: number, includeKeyframes: boolean) => {
      const profile = profileRef.current;
      const dir = scrollDirectionRef.current;
      const aheadCount = dir >= 0 ? profile.forwardWindow : profile.reverseWindow;
      const behindCount = dir >= 0 ? profile.reverseWindow : profile.forwardWindow;

      const jobs: QueuedFrameJob[] = [];
      const seen = new Set<number>();

      const pushJob = (index: number, priority: number) => {
        if (
          index < 0 ||
          index > LAST_FRAME_INDEX ||
          seen.has(index) ||
          cacheRef.current.has(index) ||
          inFlightRef.current.has(index)
        ) {
          return;
        }
        seen.add(index);
        jobs.push({
          index,
          priority,
          distance: Math.abs(index - target),
        });
      };

      // P0: Exact target frame (highest priority)
      pushJob(target, 0);

      // P1: Immediate travel-direction runway (1..4 frames ahead)
      for (let step = 1; step <= Math.min(4, aheadCount); step++) {
        pushJob(target + dir * step, 1);
      }

      // P2: Immediate reverse buffer (1..4 frames behind)
      for (let step = 1; step <= Math.min(4, behindCount); step++) {
        pushJob(target - dir * step, 2);
      }

      // P3: Extended directional window
      for (let step = 5; step <= aheadCount; step++) {
        pushJob(target + dir * step, 3);
      }
      for (let step = 5; step <= behindCount; step++) {
        pushJob(target - dir * step, 4);
      }

      // P5: Sparse structural keyframes for instant scrollbar-jump preview fallback
      if (includeKeyframes && profile.allowBackgroundWarmup) {
        const stride = profile.keyframeStride;
        for (let k = 0; k <= LAST_FRAME_INDEX; k += stride) {
          pushJob(k, 5);
        }
        pushJob(LAST_FRAME_INDEX, 5);
      }

      // Replace pending queue with fresh target-centered jobs so old queue entries don't starve new target
      queueRef.current = jobs;
      queuedSetRef.current = seen;
      pumpQueue();
    },
    [pumpQueue]
  );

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

      if (nextTarget !== prevTarget) {
        scrollDirectionRef.current = nextTarget >= prevTarget ? 1 : -1;
        targetFrameRef.current = nextTarget;

        // Abort any in-flight request left >24 frames behind current target, even on smooth touch swipes.
        if (inFlightRef.current.size > 0) {
          abortStaleFetches(nextTarget);
        }

        if (cacheRef.current.has(nextTarget)) {
          statsRef.current.cacheHitCount += 1;
        }
        scheduleDraw();
        scheduleAroundTarget(nextTarget, false);
      } else if (displayedFrameRef.current !== nextTarget && cacheRef.current.has(nextTarget)) {
        scheduleDraw();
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

      // Direct GPU compositor exit blend once ManifestoSection begins entering viewport (>80% of 500vh runway)
      if (stickyRef.current) {
        if (rawProgress <= SEQUENCE_END) {
          if (stickyRef.current.style.opacity !== '') stickyRef.current.style.opacity = '';
          if (stickyRef.current.style.transform !== '') stickyRef.current.style.transform = '';
        } else {
          const exitProgress = clamp((rawProgress - SEQUENCE_END) / (1 - SEQUENCE_END), 0, 1);
          const opacity = 1 - exitProgress * 0.72;
          const scale = 1 - exitProgress * 0.045;
          stickyRef.current.style.opacity = opacity.toFixed(3);
          stickyRef.current.style.transform = `scale(${scale.toFixed(4)})`;
        }
      }
    },
    [abortStaleFetches, isReducedMotion, scheduleAroundTarget, scheduleDraw]
  );

  // Track reduced-motion changes cleanly
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setIsReducedMotion(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Measure container & resize canvas strictly inside ResizeObserver (zero scroll-time layout thrash)
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const measureAndSizeCanvas = () => {
      profileRef.current = detectHeroProfile();
      const rect = container.getBoundingClientRect();
      const containerTop = rect.top + window.scrollY;
      const viewportHeight = Math.max(1, window.innerHeight);
      const totalScrollSpan = Math.max(1, container.offsetHeight - viewportHeight);
      const heroTravelPx = Math.max(1, totalScrollSpan * SEQUENCE_END);

      const cssW = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
      const cssH = Math.max(1, Math.round(canvas.clientHeight || viewportHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, profileRef.current.maxDpr);

      geometryRef.current = {
        containerTop,
        totalScrollSpan,
        heroTravelPx,
        canvasCssWidth: cssW,
        canvasCssHeight: cssH,
        dpr,
      };

      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        // Re-blit currently visible or nearest cached frame immediately after canvas backing resize
        const currentTarget = targetFrameRef.current;
        if (cacheRef.current.has(currentTarget)) {
          drawMediaToCanvas(currentTarget, true);
        } else {
          const nearest = findNearestReadyFrame(currentTarget);
          if (nearest !== null) {
            drawMediaToCanvas(nearest, false);
          }
        }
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
      window.removeEventListener('resize', measureAndSizeCanvas);
      window.removeEventListener('orientationchange', measureAndSizeCanvas);
    };
  }, [drawMediaToCanvas, findNearestReadyFrame, syncScrollPosition]);

  // Main mount: initial frame bootstrap + non-blocking scroll listeners + telemetry
  useEffect(() => {
    isMountedRef.current = true;
    const cache = cacheRef.current;
    const inFlight = inFlightRef.current;

    if (isReducedMotion) {
      // Static accessible experience: clear sticky blend overrides and draw frame 0 once if cached
      if (stickyRef.current) {
        stickyRef.current.style.opacity = '';
        stickyRef.current.style.transform = '';
      }
      targetFrameRef.current = 0;
      activeStateRef.current = 0;
      setActiveStateIndex(0);
      return;
    }

    // Immediate frame-0 bootstrap first, then staggered background keyframe warmup after boot settles.
    scheduleAroundTarget(0, false);

    let warmupTimer: number | null = window.setTimeout(() => {
      warmupTimer = null;
      if (isMountedRef.current && profileRef.current.allowBackgroundWarmup) {
        scheduleAroundTarget(targetFrameRef.current, true);
      }
    }, 1600);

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

    // Initial sync if loading mid-page (e.g., hash link or scroll restoration)
    syncScrollPosition(lenis ? lenis.scroll : window.scrollY);

    const win = window as unknown as Record<string, unknown>;
    win.__TMR_HERO_TELEMETRY__ = () => ({
      totalFrames: TOTAL_FRAMES,
      sequenceEnd: SEQUENCE_END,
      rawProgress: Number(lastRawProgressRef.current.toFixed(4)),
      heroProgress: Number(lastHeroProgressRef.current.toFixed(4)),
      targetFrame: targetFrameRef.current,
      destinationFrame: targetFrameRef.current,
      displayedFrame: displayedFrameRef.current,
      frameLag: Math.abs(targetFrameRef.current - displayedFrameRef.current),
      activeStateIndex: activeStateRef.current,
      decodedCacheSize: cacheRef.current.size,
      cacheCapacity: profileRef.current.maxCacheSize,
      inFlightRequestCount: inFlightRef.current.size,
      queuedCount: queueRef.current.length,
      fetchCount: statsRef.current.fetchCount,
      decodeCount: statsRef.current.decodeCount,
      abortedCount: statsRef.current.abortedCount,
      avgDecodeMs:
        statsRef.current.decodeCount > 0
          ? Number((statsRef.current.totalDecodeMs / statsRef.current.decodeCount).toFixed(2))
          : 0,
      totalDecodeMs: Number(statsRef.current.totalDecodeMs.toFixed(2)),
      cacheHitCount: statsRef.current.cacheHitCount,
      exactDrawCount: statsRef.current.exactDrawCount,
      fallbackDrawCount: statsRef.current.fallbackDrawCount,
      scrollY: Math.round(window.scrollY),
      lenisCurrent: lenis ? Math.round(lenis.scroll) : Math.round(window.scrollY),
      lenisTarget: lenis ? Math.round(lenis.targetScroll) : Math.round(window.scrollY),
      heroTravelPx: Math.round(geometryRef.current.heroTravelPx),
      totalScrollSpanPx: Math.round(geometryRef.current.totalScrollSpan),
      nextSectionTop: Math.round(
        containerRef.current?.nextElementSibling?.getBoundingClientRect().top ?? 0
      ),
      stickyOpacity: stickyRef.current?.style.opacity || '1',
      stickyTransform: stickyRef.current?.style.transform || 'none',
      usingMobileFrames: profileRef.current.useMobileFrames,
      reducedMotion: isReducedMotion,
    });

    return () => {
      isMountedRef.current = false;
      if (warmupTimer !== null) {
        window.clearTimeout(warmupTimer);
      }
      if (drawRafIdRef.current !== null) {
        window.cancelAnimationFrame(drawRafIdRef.current);
        drawRafIdRef.current = null;
      }
      if (lenis) {
        lenis.off('scroll', onLenisScroll);
      }
      window.removeEventListener('scroll', onNativeScroll);
      delete win.__TMR_HERO_TELEMETRY__;

      for (const controller of inFlight.values()) {
        controller.abort();
      }
      inFlight.clear();
      queueRef.current = [];
      queuedSetRef.current.clear();

      for (const entry of cache.values()) {
        disposeMedia(entry.media);
      }
      cache.clear();
    };
  }, [isReducedMotion, lenis, scheduleAroundTarget, syncScrollPosition]);

  return (
    <section
      ref={containerRef}
      className="relative w-full h-[600vh] bg-tmr-black selection:bg-tmr-orange selection:text-white z-10"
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
