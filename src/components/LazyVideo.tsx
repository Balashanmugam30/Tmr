import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { getVideoManifestEntry, isConstrainedNetwork } from '@/utils/media';
import { useVideoViewportPlayback } from '@/hooks/useVideoViewportPlayback';

export interface LazyVideoProps
  extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src: string;
  posterFallback?: string;
  posterAlt?: string;
  rootMargin?: string;
  threshold?: number;
}

/**
 * Viewport-gated video component backed by optimized desktop/mobile faststart MP4 variants.
 * Renders only a lightweight WebP/AVIF poster offscreen or under Save-Data / prefers-reduced-motion.
 */
export const LazyVideo = React.forwardRef<HTMLVideoElement, LazyVideoProps>(
  (
    {
      src,
      posterFallback,
      posterAlt = '',
      rootMargin = '600px 0px',
      threshold = 0.05,
      className = '',
      autoPlay = true,
      loop = true,
      muted = true,
      playsInline = true,
      preload = 'none',
      ...videoProps
    },
    forwardedRef
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const [isMobileViewport, setIsMobileViewport] = useState(() =>
      typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
    );
    const [isConstrained, setIsConstrained] = useState(() => isConstrainedNetwork());

    const [shouldLoadVideo, setShouldLoadVideo] = useState(false);
    const [videoFailed, setVideoFailed] = useState(false);
    const [isReducedMotion, setIsReducedMotion] = useState(() =>
      typeof window !== 'undefined'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false
    );

    const entry = getVideoManifestEntry(src);
    const posterUrl = entry?.posterWebp || posterFallback || '';

    useEffect(() => {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const sync = () => setIsReducedMotion(mq.matches);
      sync();
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }, []);

    useEffect(() => {
      if (isReducedMotion || isConstrained || shouldLoadVideo) return;
      const el = containerRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        setShouldLoadVideo(true);
        return;
      }

      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setShouldLoadVideo(true);
            io.disconnect();
          }
        },
        { rootMargin }
      );
      io.observe(el);
      return () => io.disconnect();
    }, [isConstrained, isReducedMotion, rootMargin, shouldLoadVideo]);

    const showFallbackPoster = isReducedMotion || (isConstrained && Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)) || videoFailed || !shouldLoadVideo;
    useImperativeHandle(
      forwardedRef,
      () => videoRef.current as HTMLVideoElement,
      [showFallbackPoster, isMobileViewport]
    );

    useEffect(() => {
      if (typeof window === 'undefined') return;
      const mq = window.matchMedia('(max-width: 767px)');
      const onMediaChange = () => setIsMobileViewport(mq.matches);
      onMediaChange();
      mq.addEventListener('change', onMediaChange);

      const conn = (navigator as Navigator & {
        connection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
      }).connection;
      const onConnectionChange = () => setIsConstrained(isConstrainedNetwork());
      conn?.addEventListener?.('change', onConnectionChange);

      return () => {
        mq.removeEventListener('change', onMediaChange);
        conn?.removeEventListener?.('change', onConnectionChange);
      };
    }, []);

    const activeVideoSrc = entry
      ? isMobileViewport
        ? entry.mobile
        : entry.desktop
      : src;

    useVideoViewportPlayback(videoRef, {
      rootMargin: '250px 0px',
      threshold,
      enabled: !showFallbackPoster,
      resetKey: activeVideoSrc,
    });

    if (showFallbackPoster) {
      const hasExplicitPosition = /\b(absolute|fixed|sticky|static|relative)\b/.test(className);
      return (
        <div
          ref={containerRef}
          className={`${hasExplicitPosition ? '' : 'relative '}w-full h-full ${className}`.trim()}
        >
          {entry?.posterAvif ? (
            <picture className="contents">
              <source type="image/avif" srcSet={entry.posterAvif} />
              <source type="image/webp" srcSet={entry.posterWebp} />
              <img
                src={posterUrl}
                alt={posterAlt}
                width={entry?.posterWidth}
                height={entry?.posterHeight}
                aria-hidden={!posterAlt || undefined}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
            </picture>
          ) : posterUrl ? (
            <img
              src={posterUrl}
              alt={posterAlt}
              width={entry?.posterWidth}
              height={entry?.posterHeight}
              aria-hidden={!posterAlt || undefined}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          ) : null}
        </div>
      );
    }

    return (
      <div ref={containerRef} className="contents">
        <video
          key={isMobileViewport ? 'mobile' : 'desktop'}
          ref={videoRef}
          src={activeVideoSrc}
          poster={posterUrl || undefined}
          autoPlay={autoPlay}
          loop={loop}
          muted={muted}
          playsInline={playsInline}
          preload={preload}
          className={className}
          onError={() => setVideoFailed(true)}
          {...videoProps}
        />
      </div>
    );
  }
);

LazyVideo.displayName = 'LazyVideo';
