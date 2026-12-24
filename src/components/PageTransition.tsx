import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { scheduleScrollSyncRefresh } from '@/utils/scrollSync';

interface PageTransitionProps {
  children: React.ReactNode;
}

/**
 * Restores the original non-blocking 2px #FF4B00 top route progress indicator
 * while preserving instant persistent navigation and ScrollManager scroll restoration.
 */
export const PageTransition: React.FC<PageTransitionProps> = ({ children }) => {
  const { pathname } = useLocation();
  const firstRenderRef = useRef(true);
  const [isProgressVisible, setIsProgressVisible] = useState(false);
  const [scaleProgress, setScaleProgress] = useState(0);

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      scheduleScrollSyncRefresh();
    });

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return () => {
        window.cancelAnimationFrame(rafId);
      };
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
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(midTimer);
      window.clearTimeout(doneTimer);
      window.clearTimeout(hideTimer);
    };
  }, [pathname]);

  return (
    <div className="w-full">
      {isProgressVisible && (
        <div
          aria-hidden="true"
          data-page-transition-bar="true"
          className="fixed top-0 left-0 right-0 h-[2px] z-[9999] pointer-events-none origin-left bg-[#FF4B00] transition-transform duration-200 ease-out"
          style={{ transform: `scaleX(${scaleProgress})` }}
        />
      )}
      {children}
    </div>
  );
};

export default PageTransition;
