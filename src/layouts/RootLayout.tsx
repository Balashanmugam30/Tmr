import React, { Suspense, useEffect, useState, useRef, createContext, useContext } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import type Lenis from 'lenis';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { PageTransition } from '@/components/PageTransition';
import { OfflineState } from '@/components/OfflineState';
import { ScrollManager } from '@/components/ScrollManager';
import { ChunkErrorBoundary } from '@/components/ChunkErrorBoundary';
import { RouteFallback } from '@/components/RouteFallback';
import { HomeHeroStaticFallback } from '@/components/HomeHeroStaticFallback';
import { FloatingWhatsApp } from '@/components/FloatingWhatsApp';
import { NavbarThemeProvider } from '@/context/NavbarThemeContext';
import { notifyScrollSyncUpdate } from '@/utils/scrollSync';

export interface LenisContextType {
  lenis: Lenis | null;
}

export const LenisContext = createContext<LenisContextType>({
  lenis: null,
});

export const useLenis = () => useContext(LenisContext);

export const RootLayout: React.FC = () => {
  const [lenisInstance, setLenisInstance] = useState<Lenis | null>(null);
  const location = useLocation();
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarseTouchQuery = window.matchMedia('(pointer: coarse)');
    let lenis: Lenis | null = null;
    let rafId: number | null = null;
    let isMounting = false;
    let disposed = false;

    const shouldUseLenis = (): boolean => {
      if (reducedMotionQuery.matches) return false;
      // Preserve native mobile touch scrolling without continuous rAF ticker overhead
      if (coarseTouchQuery.matches && window.innerWidth < 1024) return false;
      return true;
    };

    const unmountLenis = () => {
      if (!lenis) return;
      delete (window as unknown as Record<string, unknown>).__TMR_LENIS__;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lenis.destroy();
      lenis = null;
      lenisRef.current = null;
      setLenisInstance(null);
    };

    const mountLenis = async () => {
      if (!shouldUseLenis() || lenis || isMounting) return;
      isMounting = true;
      try {
        const { default: LenisCtor } = await import('lenis');
        if (disposed || !shouldUseLenis() || lenis) return;

        lenis = new LenisCtor({
          duration: 1.1,
          easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
          orientation: 'vertical',
          gestureOrientation: 'vertical',
          smoothWheel: true,
          wheelMultiplier: 1,
        });

        lenisRef.current = lenis;
        setLenisInstance(lenis);
        (window as unknown as Record<string, unknown>).__TMR_LENIS__ = lenis;

        lenis.on('scroll', notifyScrollSyncUpdate);

        const tick = (timeMs: number) => {
          if (disposed || !lenis) return;
          lenis.raf(timeMs);
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      } finally {
        isMounting = false;
      }
    };

    const syncMode = () => {
      if (shouldUseLenis()) {
        mountLenis();
      } else {
        unmountLenis();
      }
    };

    const handleVisibilityChange = () => {
      if (!lenis) return;
      if (document.hidden) {
        lenis.stop();
      } else {
        lenis.start();
      }
    };

    syncMode();
    reducedMotionQuery.addEventListener('change', syncMode);
    coarseTouchQuery.addEventListener('change', syncMode);
    window.addEventListener('resize', syncMode, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      disposed = true;
      reducedMotionQuery.removeEventListener('change', syncMode);
      coarseTouchQuery.removeEventListener('change', syncMode);
      window.removeEventListener('resize', syncMode);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unmountLenis();
    };
  }, []);

  return (
    <LenisContext.Provider
      value={{
        lenis: lenisInstance,
      }}
    >
      <NavbarThemeProvider>
        <ScrollManager />
        <div className="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans selection:bg-tmr-orange selection:text-white">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[2000] focus:bg-[#050505] focus:text-white focus:border focus:border-[#FF4B00] focus:px-4 focus:py-2.5 focus:rounded-md focus:font-manrope focus:font-bold focus:text-xs focus:uppercase focus:tracking-widest focus:shadow-lg"
          >
            Skip to main content
          </a>
          <Navbar />
          <OfflineState />
          <main id="main-content" tabIndex={-1} className="flex-grow focus:outline-none">
            <ChunkErrorBoundary routeKey={`${location.pathname}${location.search}`}>
              <Suspense
                fallback={location.pathname === '/' ? <HomeHeroStaticFallback /> : <RouteFallback />}
              >
                <PageTransition>
                  <Outlet />
                </PageTransition>
              </Suspense>
            </ChunkErrorBoundary>
          </main>
          <Footer />
          <FloatingWhatsApp />
        </div>
      </NavbarThemeProvider>
    </LenisContext.Provider>
  );
};
