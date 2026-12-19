import { useEffect, RefObject } from 'react';

interface VideoPlaybackOptions {
  rootMargin?: string;
  threshold?: number;
  enabled?: boolean;
  resetKey?: string | boolean;
}

/**
 * Shared viewport, page-visibility, and reduced-motion lifecycle gate for decorative background videos.
 */
export function useVideoViewportPlayback(
  videoRef: RefObject<HTMLVideoElement | null>,
  options: VideoPlaybackOptions = {}
): void {
  const { rootMargin = '250px 0px', threshold = 0.05, enabled = true, resetKey } = options;

  useEffect(() => {
    if (!enabled) return;
    const video = videoRef.current;
    if (!video || typeof window === 'undefined') return;

    video.muted = true;
    video.playsInline = true;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let inView = false;

    const syncPlayback = () => {
      if (motionQuery.matches || document.visibilityState === 'hidden' || !inView) {
        if (!video.paused) video.pause();
        return;
      }
      if (video.paused) {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {});
        }
      }
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              inView = entries.some((entry) => entry.isIntersecting);
              syncPlayback();
            },
            { rootMargin, threshold }
          )
        : null;

    if (observer) {
      observer.observe(video);
    } else {
      inView = true;
    }

    motionQuery.addEventListener('change', syncPlayback);
    document.addEventListener('visibilitychange', syncPlayback);
    syncPlayback();

    return () => {
      observer?.disconnect();
      motionQuery.removeEventListener('change', syncPlayback);
      document.removeEventListener('visibilitychange', syncPlayback);
      video.pause();
    };
  }, [videoRef, rootMargin, threshold, enabled, resetKey]);
}
