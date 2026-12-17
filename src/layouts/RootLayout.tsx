import React, { Suspense, useEffect, useState, useRef, createContext, useContext } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import type Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { PageTransition } from '@/components/PageTransition';
import { OfflineState } from '@/components/OfflineState';
import { ScrollManager } from '@/components/ScrollManager';
import { ChunkErrorBoundary } from '@/components/ChunkErrorBoundary';
import { RouteFallback } from '@/components/RouteFallback';
import { FloatingWhatsApp } from '@/components/FloatingWhatsApp';
import { NavbarThemeProvider } from '@/context/NavbarThemeContext';

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true });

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
    let updateLenis: ((time: number) => void) | null = null;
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
      if (updateLenis) {
        gsap.ticker.remove(updateLenis);
        updateLenis = null;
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

        lenis.on('scroll', ScrollTrigger.update);

        updateLenis = (time: number) => {
          lenis?.raf(time * 1000);
        };

        gsap.ticker.add(updateLenis);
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
          <Navbar />
          <OfflineState />
          <main className="flex-grow">
            <ChunkErrorBoundary routeKey={`${location.pathname}${location.search}`}>
              <Suspense fallback={<RouteFallback />}>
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
