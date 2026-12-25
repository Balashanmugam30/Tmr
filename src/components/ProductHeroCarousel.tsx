import React, { useState, useEffect, useRef, useCallback } from 'react';
import gsap from 'gsap';
import { ResponsivePicture } from '@/components/ResponsivePicture';

export interface ProductItem {
  id: string;
  name: string;
  category: string;
  image: string;
  fallbackImage?: string;
  slug: string;
}

interface ProductHeroCarouselProps {
  products: ProductItem[];
  onSelectProduct?: (product: ProductItem) => void;
}

export const ProductHeroCarousel: React.FC<ProductHeroCarouselProps> = ({
  products,
  onSelectProduct,
}) => {
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const startXRef = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const didDragRef = useRef<boolean>(false);
  const dragDistanceRef = useRef<number>(0);
  const autoPlayTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isInViewRef = useRef<boolean>(true);
  const isHoveredRef = useRef<boolean>(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setPrefersReducedMotion(mediaQuery.matches);
    handleChange();
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const total = products.length;

  const getRelativeOffset = useCallback(
    (index: number, active: number, count: number) => {
      let diff = index - active;
      if (diff > count / 2) diff -= count;
      if (diff < -count / 2) diff += count;
      return diff;
    },
    []
  );

  const updateLayout = useCallback(
    (activeIdx: number, animate: boolean = true) => {
      if (!itemsRef.current || itemsRef.current.length === 0) return;

      const isMobile = window.innerWidth < 640;
      const isTablet = window.innerWidth >= 640 && window.innerWidth < 1024;

      const radius = isMobile ? 260 : isTablet ? 620 : 880;
      const angleStep = isMobile ? 0.52 : isTablet ? 0.35 : 0.28;

      products.forEach((_, i) => {
        const itemEl = itemsRef.current[i];
        if (!itemEl) return;

        const offset = getRelativeOffset(i, activeIdx, total);
        const absOffset = Math.abs(offset);
        const angle = offset * angleStep;

        const isInteractiveCard = isMobile ? absOffset === 0 : absOffset <= 1;
        const inertTarget = itemEl as HTMLButtonElement & { inert?: boolean };
        if (typeof inertTarget.inert === 'boolean') {
          inertTarget.inert = !isInteractiveCard;
        } else if (!isInteractiveCard) {
          itemEl.setAttribute('inert', '');
        } else {
          itemEl.removeAttribute('inert');
        }
        itemEl.style.pointerEvents = isInteractiveCard ? 'auto' : 'none';

        const x = Math.sin(angle) * radius;
        const z = (Math.cos(angle) - 1) * (radius * 0.48);
        const rotateY = -angle * (180 / Math.PI) * 0.55;

        let scale = Math.cos(angle * 0.75);
        scale = Math.max(isMobile ? 0.5 : 0.65, scale);

        let opacity = Math.cos(angle * 0.85);
        opacity = Math.max(isMobile ? 0.2 : 0.3, opacity);

        const zIndex = 100 - Math.round(absOffset * 15);

        if (prefersReducedMotion || !animate) {
          gsap.set(itemEl, {
            x,
            z: prefersReducedMotion ? 0 : z,
            rotateY: prefersReducedMotion ? 0 : rotateY,
            scale,
            opacity,
            zIndex,
            transformPerspective: 1200,
          });
        } else {
          gsap.to(itemEl, {
            x,
            z,
            rotateY,
            scale,
            opacity,
            zIndex,
            transformPerspective: 1200,
            duration: 0.95,
            ease: 'power2.out',
            overwrite: 'auto',
          });
        }
      });
    },
    [products, total, getRelativeOffset, prefersReducedMotion]
  );

  useEffect(() => {
    // Remember focus before the outgoing card becomes inert.
    const followCard = itemsRef.current.some(item => item === document.activeElement);
    updateLayout(activeIndex, true);
    if (followCard) itemsRef.current[activeIndex]?.focus({ preventScroll: true });
  }, [activeIndex, updateLayout]);

  useEffect(() => {
    let rafId: number | null = null;
    const handleResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateLayout(activeIndex, false);
      });
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, [activeIndex, updateLayout]);

  const stopAutoPlay = useCallback(() => {
    if (autoPlayTimerRef.current) {
      clearInterval(autoPlayTimerRef.current);
      autoPlayTimerRef.current = null;
    }
  }, []);

  const syncAutoPlay = useCallback(() => {
    stopAutoPlay();
    if (
      total <= 1 ||
      prefersReducedMotion ||
      !isInViewRef.current ||
      isHoveredRef.current ||
      document.hidden
    ) {
      return;
    }
    autoPlayTimerRef.current = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % total);
    }, 4200);
  }, [prefersReducedMotion, stopAutoPlay, total]);

  // Viewport + visibility gated autoplay lifecycle
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        isInViewRef.current = entries.some((entry) => entry.isIntersecting);
        syncAutoPlay();
      },
      { threshold: 0.05 }
    );
    observer.observe(el);

    const onVisibilityChange = () => syncAutoPlay();
    document.addEventListener('visibilitychange', onVisibilityChange);
    syncAutoPlay();

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopAutoPlay();
    };
  }, [syncAutoPlay, stopAutoPlay]);

  const handleDragStart = (clientX: number) => {
    isDraggingRef.current = true;
    didDragRef.current = false;
    startXRef.current = clientX;
    dragDistanceRef.current = 0;
    stopAutoPlay();
  };

  const handleDragMove = (clientX: number) => {
    if (!isDraggingRef.current) return;
    const delta = clientX - startXRef.current;
    dragDistanceRef.current = delta;
    if (Math.abs(delta) >= 12) {
      didDragRef.current = true;
    }
  };

  const handleDragEnd = () => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (total <= 1) {
      dragDistanceRef.current = 0;
      didDragRef.current = false;
      return;
    }

    const threshold = 35;
    if (dragDistanceRef.current < -threshold) {
      setActiveIndex((prev) => (prev + 1) % total);
    } else if (dragDistanceRef.current > threshold) {
      setActiveIndex((prev) => (prev - 1 + total) % total);
    }
    dragDistanceRef.current = 0;
    window.setTimeout(() => {
      didDragRef.current = false;
    }, 0);
    syncAutoPlay();
  };

  const handleRegionKeyDown = (e: React.KeyboardEvent) => {
    if (total <= 1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % total);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + total) % total);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full flex flex-col items-center justify-between select-none overflow-hidden"
      onMouseEnter={() => {
        isHoveredRef.current = true;
        stopAutoPlay();
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
        syncAutoPlay();
      }}
      onFocusCapture={() => {
        isHoveredRef.current = true;
        stopAutoPlay();
      }}
      onBlurCapture={() => {
        isHoveredRef.current = false;
        syncAutoPlay();
      }}
      onKeyDown={handleRegionKeyDown}
      role="region"
      aria-roledescription="carousel"
      aria-label="TMR Product Vault Curved Runway"
    >
      {/* Edge Fade Masks */}
      <div className="absolute top-0 bottom-0 left-0 w-24 sm:w-48 bg-gradient-to-r from-[#050505] via-[#050505]/80 to-transparent z-40 pointer-events-none" />
      <div className="absolute top-0 bottom-0 right-0 w-24 sm:w-48 bg-gradient-to-l from-[#050505] via-[#050505]/80 to-transparent z-40 pointer-events-none" />

      {/* 3D Perspective Curved Arc Stage */}
      <div
        className="relative w-full h-[360px] sm:h-[440px] md:h-[500px] flex items-center justify-center cursor-grab active:cursor-grabbing touch-pan-y"
        style={{ perspective: '1200px' }}
        onMouseDown={(e) => handleDragStart(e.clientX)}
        onMouseMove={(e) => handleDragMove(e.clientX)}
        onMouseUp={handleDragEnd}
        onMouseLeave={handleDragEnd}
        onTouchStart={(e) => handleDragStart(e.touches[0].clientX)}
        onTouchMove={(e) => handleDragMove(e.touches[0].clientX)}
        onTouchEnd={handleDragEnd}
      >
        {/* Lightweight Radial Ambient Glow (zero expensive 100px GPU blur) */}
        <div
          aria-hidden="true"
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] sm:w-[560px] aspect-square rounded-full bg-[radial-gradient(circle,rgba(255,75,0,0.14)_0%,transparent_70%)] pointer-events-none z-0"
        />

        {/* Curved Track Items */}
        <div className="relative w-full h-full flex items-center justify-center transform-style-3d">
          {products.map((prod, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={prod.id}
                type="button"
                ref={(el) => (itemsRef.current[idx] = el)}
                aria-pressed={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={(e) => {
                  e.stopPropagation();
                  if (didDragRef.current) {
                    didDragRef.current = false;
                    return;
                  }
                  setActiveIndex(idx);
                  if (onSelectProduct) onSelectProduct(prod);
                }}
                className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center cursor-pointer pointer-events-auto text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4B00] rounded-2xl sm:rounded-3xl ${
                  !isActive ? 'hover:scale-[1.03] hover:brightness-110 transition-transform duration-300' : ''
                }`}
                style={{ transformStyle: 'preserve-3d' }}
              >
                <div
                  className={`relative w-48 sm:w-60 md:w-72 lg:w-80 h-64 sm:h-80 md:h-96 rounded-2xl sm:rounded-3xl p-5 sm:p-6 flex flex-col justify-between overflow-hidden transition-all duration-700 ${
                    isActive
                      ? 'bg-[#141414] border-2 border-[#FF4B00]/60 shadow-[0_25px_50px_rgba(0,0,0,0.9)]'
                      : 'bg-[#111111]/90 border border-white/10 shadow-[0_15px_30px_rgba(0,0,0,0.6)]'
                  }`}
                >
                  <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-widest text-[#B3B3AD] z-10">
                    <span />
                    {isActive && <span aria-hidden="true" className="text-[#FF4B00]">TMR VAULT</span>}
                  </div>

                  <div className="relative w-full h-[65%] my-auto flex items-center justify-center">
                    <ResponsivePicture
                      src={prod.image}
                      alt={prod.name}
                      sizes="(max-width: 768px) 280px, 420px"
                      width={320}
                      height={320}
                      loading={isActive || Math.abs(idx - activeIndex) <= 1 ? 'eager' : 'lazy'}
                      fetchPriority={isActive ? 'high' : undefined}
                      className={`max-h-full w-auto object-contain transition-all duration-700 ${
                        isActive
                          ? 'scale-105 drop-shadow-[0_15px_25px_rgba(0,0,0,0.9)]'
                          : 'drop-shadow-[0_8px_16px_rgba(0,0,0,0.6)] filter brightness-90'
                      }`}
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  </div>

                  <div className="pt-3 border-t border-white/10 z-10">
                    <span
                      className={`block font-manrope font-bold text-xs sm:text-sm uppercase line-clamp-1 ${
                        isActive ? 'text-[#F5F4EF]' : 'text-white/75'
                      }`}
                    >
                      {prod.name}
                    </span>
                    <span className="sr-only"> ({prod.category})</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Accessible Previous / Next Runway Controls */}
      {total > 1 && (
        <div className="relative z-40 flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => setActiveIndex((prev) => (prev - 1 + total) % total)}
            aria-label="Previous featured product"
            className="min-h-[44px] min-w-[44px] px-3 rounded-full border border-white/20 bg-black/60 text-white hover:border-[#FF4B00] hover:text-[#FF4B00] transition-colors flex items-center justify-center text-sm"
          >
            ←
          </button>
          <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-white/60">
            {String(activeIndex + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
          </span>
          <button
            type="button"
            onClick={() => setActiveIndex((prev) => (prev + 1) % total)}
            aria-label="Next featured product"
            className="min-h-[44px] min-w-[44px] px-3 rounded-full border border-white/20 bg-black/60 text-white hover:border-[#FF4B00] hover:text-[#FF4B00] transition-colors flex items-center justify-center text-sm"
          >
            →
          </button>
        </div>
      )}
    </div>
  );
};
