import React, { useEffect, useState, useRef, createContext, useContext } from 'react';
import { Outlet } from 'react-router-dom';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { PageTransition } from '@/components/PageTransition';
import { OfflineState } from '@/components/OfflineState';
import { ScrollToHash } from '@/components/ScrollToHash';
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
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarseTouchQuery = window.matchMedia('(pointer: coarse)');
    let lenis: Lenis | null = null;
    let updateLenis: ((time: number) => void) | null = null;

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

    const mountLenis = () => {
      if (!shouldUseLenis() || lenis) return;

      lenis = new Lenis({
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
        <ScrollToHash />
        <div className="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans selection:bg-tmr-orange selection:text-white">
          <Navbar />
          <OfflineState />
          <main className="flex-grow">
            <PageTransition>
              <Outlet />
            </PageTransition>
          </main>
          <Footer />
          <FloatingWhatsApp />
        </div>
      </NavbarThemeProvider>
    </LenisContext.Provider>
  );
};
