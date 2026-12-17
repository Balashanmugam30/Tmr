import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

interface PageTransitionProps {
  children: React.ReactNode;
}

/**
 * Lightweight route settle wrapper that schedules a single animation-frame ScrollTrigger refresh
 * without forcing synchronous reflows or overriding centralized POP scroll restoration.
 */
export const PageTransition: React.FC<PageTransitionProps> = ({ children }) => {
  const { pathname } = useLocation();
  const firstRenderRef = useRef(true);

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      if (ScrollTrigger.getAll().length > 0) {
        ScrollTrigger.refresh();
      }
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [pathname]);

  return (
    <div className="w-full">
      {children}
    </div>
  );
};

export default PageTransition;
