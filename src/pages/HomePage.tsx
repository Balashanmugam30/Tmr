import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ScrollyHero } from '@/sections/home/ScrollyHero';
import { useRouteSeo } from '@/utils/seo';

const loadBelowFoldModule = () => import('@/sections/home/HomeBelowFold');
const HomeBelowFold = lazy(() => loadBelowFoldModule());

function hasSavedDeepScrollPosition(): boolean {
  try {
    const raw = sessionStorage.getItem('tmr_scroll_positions_v1');
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, unknown>;
    const key = (window.history.state && (window.history.state as { key?: string }).key) || window.location.pathname;
    const saved = map?.[key];
    if (typeof saved === 'number' && saved > 40) return true;
    const pathSaved = map?.[window.location.pathname];
    return typeof pathSaved === 'number' && pathSaved > 40;
  } catch {
    return false;
  }
}

export const HomePage: React.FC = () => {
  useRouteSeo({ path: '/' });

  const [mountBelowFold, setMountBelowFold] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return (
      window.scrollY > 40 ||
      window.location.hash.length > 0 ||
      hasSavedDeepScrollPosition()
    );
  });

  const activateBelowFold = useCallback(() => {
    setMountBelowFold(true);
  }, []);

  useEffect(() => {
    if (mountBelowFold) return;

    const triggerImmediate = () => {
      void loadBelowFoldModule();
      activateBelowFold();
    };

    window.addEventListener('scroll', triggerImmediate, { passive: true, once: true });
    window.addEventListener('wheel', triggerImmediate, { passive: true, once: true });
    window.addEventListener('touchstart', triggerImmediate, { passive: true, once: true });
    window.addEventListener('pointerdown', triggerImmediate, { passive: true, once: true });
    window.addEventListener('mousemove', triggerImmediate, { passive: true, once: true });
    window.addEventListener('keydown', triggerImmediate, { once: true });
    window.addEventListener('hashchange', triggerImmediate, { once: true });

    let cancelled = false;
    // Let the only above-fold image finish before competing for bandwidth.
    // Intent, keyboard input and deep links always bypass the idle path.
    const poster = document.querySelector<HTMLImageElement>('img.hero-stage-media');
    let idleId: number | undefined;
    const schedule = () => {
      if (cancelled) return;
      if ('requestIdleCallback' in window) {
        idleId = window.requestIdleCallback(triggerImmediate, { timeout: 800 });
      } else {
        triggerImmediate();
      }
    };
    if (poster) void poster.decode().then(schedule, schedule);
    else schedule();

    return () => {
      cancelled = true;
      window.removeEventListener('scroll', triggerImmediate);
      window.removeEventListener('wheel', triggerImmediate);
      window.removeEventListener('touchstart', triggerImmediate);
      window.removeEventListener('pointerdown', triggerImmediate);
      window.removeEventListener('mousemove', triggerImmediate);
      window.removeEventListener('keydown', triggerImmediate);
      window.removeEventListener('hashchange', triggerImmediate);
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
    };
  }, [mountBelowFold, activateBelowFold]);

  return (
    <div className="w-full bg-tmr-black">
      {/* 1. Cinematic Scroll-Driven Hero */}
      <ScrollyHero />

      {/* Below-the-fold sections split out of critical initial Hero paint bundle */}
      {mountBelowFold ? (
        <Suspense
          fallback={
            <div
              id="manifesto"
              aria-hidden="true"
              className="relative z-20 motion-safe:-mt-[100vh] supports-[margin-top:-100svh]:motion-safe:-mt-[100svh] min-h-[100vh] supports-[min-height:100svh]:min-h-[100svh] bg-tmr-warmwhite scroll-mt-16"
            />
          }
        >
          <HomeBelowFold />
        </Suspense>
      ) : (
        <div
          id="manifesto"
          aria-hidden="true"
          className="relative z-20 motion-safe:-mt-[100vh] supports-[margin-top:-100svh]:motion-safe:-mt-[100svh] min-h-[100vh] supports-[min-height:100svh]:min-h-[100svh] bg-tmr-warmwhite scroll-mt-16"
        />
      )}
    </div>
  );
};
