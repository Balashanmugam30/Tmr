import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useLenis } from '@/layouts/RootLayout';

interface PageTransitionProps {
  children: React.ReactNode;
}

export const PageTransition: React.FC<PageTransitionProps> = ({ children }) => {
  const location = useLocation();
  const { lenis } = useLenis();
  const lenisRef = useRef(lenis);
  lenisRef.current = lenis;
  const isInitialMountRef = useRef(true);
  const [isProgressVisible, setIsProgressVisible] = useState(false);
  const [scaleProgress, setScaleProgress] = useState(0);

  useEffect(() => {
    window.scrollTo(0, 0);
    lenisRef.current?.scrollTo(0, { immediate: true });

    // Never block initial page paint/LCP with a transition curtain.
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    setIsProgressVisible(true);
    setScaleProgress(0.35);

    const midTimer = window.setTimeout(() => setScaleProgress(0.85), 90);
    const doneTimer = window.setTimeout(() => setScaleProgress(1), 200);
    const hideTimer = window.setTimeout(() => {
      setIsProgressVisible(false);
      setScaleProgress(0);
    }, 340);

    return () => {
      window.clearTimeout(midTimer);
      window.clearTimeout(doneTimer);
      window.clearTimeout(hideTimer);
    };
  }, [location.pathname]);

  return (
    <>
      {/* Non-blocking top hairline route indicator using compositor transform */}
      {isProgressVisible && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 h-[2px] z-[9999] pointer-events-none origin-left bg-[#FF4B00] transition-transform duration-200 ease-out"
          style={{ transform: `scaleX(${scaleProgress})` }}
        />
      )}
      <div>{children}</div>
    </>
  );
};

export default PageTransition;
