export const TOTAL_FRAMES = 960;
export const LAST_FRAME_INDEX = TOTAL_FRAMES - 1;
export const portraitQuery = '(max-aspect-ratio: 4/5)';

export function frameIndex(value: number) {
  return Math.max(0, Math.min(LAST_FRAME_INDEX, Math.round(value)));
}

export function getFrameUrl(index: number, portrait: boolean) {
  const folder = portrait ? 'hero-sequence-portrait-v1' : 'hero-sequence';
  return '/' + folder + '/frame-' + String(frameIndex(index) + 1).padStart(4, '0') + '.webp';
}

// Only present frames between the last display and the requested position.
// Completing an older download must never make the car jump backwards.
export function nearestReady(indices: Iterable<number>, displayed: number, target: number) {
  let best = displayed;
  for (const i of indices) {
    if (i === target) return i;
    if (displayed < 0 || (i - displayed) * (target - i) >= 0) {
      if (best < 0 || Math.abs(i - target) < Math.abs(best - target)) best = i;
    }
  }
  return best;
}

export function framePlan(target: number, stride: number, lead: number) {
  const next = target + stride * lead;
  return [...new Set([target, next, next + stride, next + 2 * stride, next + 3 * stride])]
    .filter(i => i >= 0 && i < TOTAL_FRAMES);
}

type Media = ImageBitmap | HTMLImageElement;
function release(image: Media) {
  if ('close' in image) image.close();
}

async function decode(blob: Blob): Promise<Media> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Device = Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };

// A slow first byte on a multiplexed CDN and a saturated link need opposite
// responses. Bound pending transfers independently of the decoded cache.
export function transferLimit(constrained: boolean, lowMemory: boolean, multiplexed: boolean, bodyMs: number, latencyMs: number) {
  if (constrained || bodyMs > 360) return 1;
  if (bodyMs > 170) return 2;
  if (multiplexed && latencyMs > 55) return lowMemory ? 5 : 12;
  return lowMemory ? 3 : 4;
}

// One decoder pool for the current aspect ratio. Resizing within the same
// orientation never resets the canvas. CSS crops its native pixel buffer.
export function createSequence(canvas: HTMLCanvasElement, portrait: boolean) {
  const poster = canvas.parentElement?.querySelector('img');
  const ctx = canvas.getContext('2d', { alpha: false });
  const width = portrait ? 900 : 1920;
  const height = portrait ? 1600 : 1080;
  const bytes = width * height * 4;
  const device = navigator as Device;
  const lowMemory = (device.deviceMemory ?? 8) <= 4;
  const capacity = lowMemory ? 8 : portrait ? 16 : 24;
  // Network Information estimates can reflect an earlier visit. Respect Save Data and measure this origin directly.
  const constrained = !!device.connection?.saveData;
  const cache = new Map<number, Media>();
  const pending = new Map<number, AbortController>();
  const failures = new Map<number, number>();
  let displayed = -1, target = 0, stride = 1, lastChange = 0;
  let paused = false, moving = false, loadMs = 24;
  let multiplexed = false, bodyMs = 0, latencyMs = 0, lastRequest = 0;
  let velocity = 0;
  let drawSeq = 0, abortedCount = 0, retryCount = 0;
  let paintId = 0, settleId = 0, retryId = 0;
  canvas.style.opacity = '0';
  canvas.width = width;
  canvas.height = height;

  function paint() {
    paintId = 0;
    const index = nearestReady(cache.keys(), displayed, target);
    const image = cache.get(index);
    if (!ctx || !image || index === displayed || paused) return;
    ctx.drawImage(image, 0, 0);
    displayed = index;
    drawSeq++;
    if (drawSeq === 1) canvas.style.opacity = '1';
    cache.delete(index);
    cache.set(index, image);
  }

  function cancel(index: number, request: AbortController) {
    pending.delete(index);
    request.abort();
    abortedCount++;
  }

  function observeTransfer(url: string) {
    const entries = performance.getEntriesByName(url, 'resource');
    const timing = entries[entries.length - 1] as PerformanceResourceTiming | undefined;
    if (!timing?.transferSize || timing.responseStart <= 0) return;
    multiplexed = /^h[23]/.test(timing.nextHopProtocol);
    const body = timing.responseEnd - timing.responseStart;
    const wait = timing.responseStart - timing.startTime;
    bodyMs = bodyMs ? bodyMs * .75 + body * .25 : body;
    latencyMs = latencyMs ? latencyMs * .7 + wait * .3 : wait;
  }

  async function load(index: number) {
    const request = new AbortController();
    pending.set(index, request);
    const timeout = window.setTimeout(() => request.abort(), 6000);
    const start = performance.now();
    try {
      let image: Media;
      if (index === 0 && poster && !failures.has(0)) {
        // Opening the same URL through fetch can revalidate the preloaded poster.
        await poster.decode();
        image = poster;
        observeTransfer(poster.currentSrc);
      } else {
        const response = await fetch(getFrameUrl(index, portrait), {
          signal: request.signal, priority: index === target ? 'high' : 'low',
        } as RequestInit);
        if (!response.ok) {
          if (response.status === 404 || response.status === 410) failures.set(index, 3);
          throw new Error('Frame unavailable');
        }
        const blob = await response.blob();
        if (request.signal.aborted) return;
        if (response.url) observeTransfer(response.url);
        image = await decode(blob);
      }
      if (pending.get(index) !== request) {
        release(image);
        return;
      }
      if (('naturalWidth' in image ? image.naturalWidth : image.width) !== width ||
          ('naturalHeight' in image ? image.naturalHeight : image.height) !== height) {
        release(image);
        throw new Error('Unexpected frame dimensions');
      }
      loadMs = loadMs * 0.7 + (performance.now() - start) * 0.3;
      failures.delete(index);
      cache.set(index, image);
      if (cache.size > capacity) {
        for (const [key, old] of cache) {
          if (key === displayed || key === target || key === index) continue;
          release(old);
          cache.delete(key);
          break;
        }
      }
      if (!paintId && displayed !== target) paintId = requestAnimationFrame(paint);
    } catch {
      if (pending.get(index) !== request) return;
      const count = (failures.get(index) ?? 0) + 1;
      failures.set(index, count);
      if (index === target && count <= 2) {
        retryId = window.setTimeout(() => {
          retryId = 0;
          if (target === index && !paused) {
            retryCount++;
            pump();
          }
        }, 200 * count);
      }
    } finally {
      clearTimeout(timeout);
      if (pending.get(index) === request) {
        pending.delete(index);
        if (!moving && target !== index) pump();
      }
    }
  }

  function pump() {
    if (paused || !navigator.onLine || !ctx) return;
    const limit = transferLimit(constrained, lowMemory, multiplexed, bodyMs, latencyMs);
    const slow = limit <= 2 || loadMs > 170;
    if (moving && limit > 4) {
      // Spread one request per step across the latency window. Never fetch
      // every skipped frame. A stop or reversal always supersedes the lead.
      const now = performance.now();
      if (pending.size >= limit || now - lastRequest < Math.min(40, latencyMs / limit * .7)) return;
      const predicted = frameIndex(target + velocity * Math.min(300, latencyMs * .72));
      const candidate = pending.has(predicted) || cache.has(predicted) ? target : predicted;
      if (!pending.has(candidate) && !cache.has(candidate) && !retryId && (failures.get(candidate) ?? 0) <= 2) {
        lastRequest = now;
        void load(candidate);
      }
      return;
    }
    const lead = Math.min(6, Math.max(1, Math.round(loadMs / 16)));
    // Keep a short lookahead. Do not decode a full skipped interval during a fling.
    const plan = moving ? framePlan(target, stride, lead).slice(0, slow ? 1 : 3) : [target];
    for (const index of plan) {
      if (pending.size >= limit) break;
      if (cache.has(index) || pending.has(index) || (failures.get(index) ?? 0) > 2) continue;
      if (retryId && index === target) continue;
      void load(index);
    }
  }

  function settle() {
    moving = false;
    for (const [i, req] of pending) if (i !== target) cancel(i, req);
    pump();
  }

  function seek(next: number) {
    if (next === target || paused) return;
    const now = performance.now();
    const delta = next - target;
    const elapsed = now - lastChange;
    const reverse = delta * stride < 0;
    velocity = elapsed > 100 || reverse || Math.abs(delta) > 60
      ? 0 : velocity * .65 + .35 * delta / Math.max(8, elapsed);
    stride = Math.sign(delta) * (elapsed > 100 ? 1 : Math.max(1, Math.round(Math.abs(delta) * 16.67 / Math.max(8, elapsed))));
    target = next;
    moving = true;
    lastChange = now;
    clearTimeout(retryId);
    retryId = 0;
    clearTimeout(settleId);
    settleId = window.setTimeout(settle, 85);
    if (reverse || Math.abs(delta) > 60) {
      lastRequest = 0;
      for (const [i, req] of pending) if (Math.abs(i - target) > 12) cancel(i, req);
    }
    if (!paintId && cache.size) paintId = requestAnimationFrame(paint);
    pump();
  }

  function pause() {
    paused = true;
    clearTimeout(settleId);
    clearTimeout(retryId);
    cancelAnimationFrame(paintId);
    retryId = paintId = 0;
    for (const [i, req] of pending) cancel(i, req);
  }

  function resume() {
    paused = false;
    failures.clear();
    if (!paintId) paintId = requestAnimationFrame(paint);
    settle();
  }

  function destroy() {
    pause();
    for (const image of cache.values()) release(image);
    cache.clear();
    canvas.style.opacity = '0';
  }

  function metrics() {
    return {
      usingMobileFrames: portrait, targetFrame: target, displayedFrame: displayed, drawSeq,
      exactCacheHit: cache.has(target), inFlightRequestCount: pending.size, retryCount, abortedCount,
      cachedBytes: cache.size * bytes, maxCacheBytes: capacity * bytes,
      cachedMiB: cache.size * bytes / 1048576, maxCacheMiB: capacity * bytes / 1048576,
      latencyMs, bodyMs, transferLimit: transferLimit(constrained, lowMemory, multiplexed, bodyMs, latencyMs),
    };
  }
  pump();
  return { seek, pause, resume, destroy, metrics };
}
