import { useNavbarTheme } from '@/context/NavbarThemeContext';
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import gsap from 'gsap';
import { MegaMenuConfig } from '@/data/megaMenu';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { getIntentPrefetchHandlers } from '@/utils/routePrefetch';

interface MegaMenuPanelProps {
  config: MegaMenuConfig;
  dockRect: DOMRect | null;
  keyboardTrigger: HTMLAnchorElement | null;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onNavigate?: () => void;
}

export const MegaMenuPanel: React.FC<MegaMenuPanelProps> = ({
  config,
  dockRect,
  keyboardTrigger,
  onMouseEnter,
  onMouseLeave,
  onNavigate,
}) => {
  const { theme } = useNavbarTheme();
  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (keyboardTrigger) panelRef.current?.querySelector('a')?.focus({ preventScroll: true });
  }, [keyboardTrigger]);

  // GSAP Shell Dimension Morphing & Content Crossfade Animation (respecting reduced motion)
  useEffect(() => {
    if (!panelRef.current || !contentRef.current) return;

    const viewportMaxWidth = Math.min(config.targetWidth, window.innerWidth - 32);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      panelRef.current.style.width = `${viewportMaxWidth}px`;
      return;
    }

    const resize = gsap.to(panelRef.current, {
      width: `${viewportMaxWidth}px`,
      duration: 0.32,
      ease: 'power2.out',
    });

    // Content Crossfade & Staggered Entrance Animation
    const ctx = gsap.context(() => {
      // Content Shell Fade-In
      gsap.fromTo(
        contentRef.current,
        { opacity: 0, y: 6 },
        { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out' }
      );

      // Staggered Items Entrance
      const items = contentRef.current?.querySelectorAll('.stagger-item');
      if (items && items.length > 0) {
        gsap.fromTo(
          items,
          { opacity: 0, y: 8 },
          {
            opacity: 1,
            y: 0,
            duration: 0.24,
            stagger: 0.03,
            ease: 'power2.out',
            delay: 0.04,
          }
        );
      }
    }, contentRef);

    return () => {
      resize.kill();
      ctx.revert();
    };
  }, [config.id, config.targetWidth]);

  if (!dockRect) return null;

  const topPos = dockRect.bottom + 8;
  const menuWidth = Math.min(config.targetWidth, window.innerWidth - 32);
  const leftPos = config.id === 'contact' ? dockRect.right - menuWidth / 2 : dockRect.left + dockRect.width / 2;

  return createPortal(
    <div
      ref={panelRef}
      data-lenis-prevent
      onKeyDown={e => {
        if (!keyboardTrigger || e.key !== 'Tab') return;
        const links = e.currentTarget.querySelectorAll('a');
        const boundary = e.shiftKey ? links[0] : links[links.length - 1];
        if (boundary === document.activeElement) {
          // Resume normal header tab order after the portal.
          keyboardTrigger.focus({ preventScroll: true });
          onNavigate?.();
          if (e.shiftKey) e.preventDefault();
        }
      }}
      onBlur={e => {
        if (keyboardTrigger && !e.currentTarget.contains(e.relatedTarget)) onNavigate?.();
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        top: `${topPos}px`,
        left: `${leftPos}px`,
        transform: 'translateX(-50%)',
        width: `${menuWidth}px`,
        maxHeight: `calc(100dvh - ${topPos + 12}px)`,
      }}
      className="fixed z-[2000] pointer-events-auto overflow-y-auto overscroll-contain rounded-[28px]"
    >
      <LiquidGlassSurface
        roundedClassName="rounded-[28px]"
        theme={theme}
        className="p-5 md:p-6 lg:p-7 font-manrope selection:bg-[#FF4B00] selection:text-white"
        contentClassName="relative z-10 w-full"
      >
        <div ref={contentRef} className="space-y-5 w-full relative z-10">
          
          {/* EDITORIAL HEADER SECTION */}
          <div className="border-b border-current/12 pb-3.5 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="stagger-item text-lg md:text-xl font-black uppercase tracking-tight text-inherit leading-tight">
                {config.headline}
              </h3>
              <p className="stagger-item text-xs text-inherit max-w-xl leading-relaxed">
                {config.description}
              </p>
            </div>

            {config.cta && (
              <Link
                to={config.cta.href}
                onClick={onNavigate}
                {...getIntentPrefetchHandlers(config.cta.href)}
                className="stagger-item shrink-0 text-xs font-extrabold text-inherit flex items-center gap-1.5 px-4 py-2 rounded-full bg-current/5 border border-current/20 hover:bg-white hover:text-black uppercase tracking-wider self-start mt-0.5"
              >
                <span>{config.cta.label}</span>
              </Link>
            )}
          </div>

          {/* EDITORIAL COLUMNS GRID SECTION */}
          <div
            className={`grid gap-6 pt-0.5 ${
              config.columns.length === 1
                ? 'grid-cols-1'
                : config.columns.length === 2
                ? 'grid-cols-1 md:grid-cols-2'
                : 'grid-cols-1 md:grid-cols-3'
            }`}
          >
            {config.columns.map((col, colIdx) => (
              <div
                key={colIdx}
                className={`space-y-3 ${
                  colIdx > 0 && config.columns.length > 1
                    ? 'md:border-l md:border-current/10 md:pl-6'
                    : ''
                }`}
              >
                {col.heading && (
                  <span className="stagger-item block text-xs font-extrabold uppercase tracking-widest text-inherit border-b border-current/20 pb-1.5">
                    {col.heading}
                  </span>
                )}
                <div className="space-y-1.5">
                  {col.items.map((item, itemIdx) => (
                    <Link
                      key={itemIdx}
                      to={item.href}
                      onClick={onNavigate}
                      {...getIntentPrefetchHandlers(item.href)}
                      className="stagger-item block p-2.5 rounded-2xl hover:bg-current/5 transition-all group"
                    >
                      <span className="text-xs font-black uppercase text-inherit flex items-center justify-between">
                        <span>{item.title}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-[#FF4B00] group-hover:translate-x-1 transition-transform" />
                      </span>
                      <p className="text-xs text-inherit mt-0.5 leading-relaxed">
                        {item.description}
                      </p>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </LiquidGlassSurface>
    </div>,
    document.body
  );
};
