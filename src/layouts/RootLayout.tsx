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
    let lenis: Lenis | null = null;
    let updateLenis: ((time: number) => void) | null = null;

    const mountLenis = () => {
      if (reducedMotionQuery.matches || lenis) return;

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

      // Sync Lenis scroll with GSAP ScrollTrigger without blocking native scroll input.
      lenis.on('scroll', ScrollTrigger.update);

      updateLenis = (time: number) => {
        lenis?.raf(time * 1000);
      };

      gsap.ticker.add(updateLenis);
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

    const handleMotionPreferenceChange = () => {
      if (reducedMotionQuery.matches) {
        unmountLenis();
      } else {
        mountLenis();
      }
    };

    mountLenis();
    reducedMotionQuery.addEventListener('change', handleMotionPreferenceChange);

    return () => {
      reducedMotionQuery.removeEventListener('change', handleMotionPreferenceChange);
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
        <div className="min-h-screen flex flex-col bg-tmr-black text-tmr-softblack font-sans selection:bg-tmr-orange selection:text-white">
          <Navbar />
          <main className="flex-grow w-full overflow-x-clip">
            <PageTransition>
              <Outlet />
            </PageTransition>
          </main>
          <Footer />
          <OfflineState />
          <FloatingWhatsApp />
        </div>
      </NavbarThemeProvider>
    </LenisContext.Provider>
  );
};
