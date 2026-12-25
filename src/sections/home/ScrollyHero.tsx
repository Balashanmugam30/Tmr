import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { HeroPoster } from '@/components/HeroPoster';
import { createSequence, frameIndex, LAST_FRAME_INDEX, portraitQuery } from './heroEngine';

export const ScrollyHero: React.FC = () => {
  const containerRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statePanelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [activeStateIndex, setActiveStateIndex] = useState(0);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [isReducedMotion, setIsReducedMotion] = useState(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setIsReducedMotion(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    statePanelRefs.current.forEach((panel, i) => {
      if (panel) panel.inert = i !== (isReducedMotion ? 0 : activeStateIndex);
    });
  }, [activeStateIndex, isReducedMotion]);

  useEffect(() => {
    const container = containerRef.current!;
    const sticky = stickyRef.current!;
    const canvas = canvasRef.current!;
    const portrait = window.matchMedia(portraitQuery);
    const debug = new URLSearchParams(location.search).get('heroDebug') === '1';
    const win = window as unknown as Record<string, unknown>;
    let lastExit = 0;
    let sequence: ReturnType<typeof createSequence> | undefined;
    let travel = 1, top = 0, height = 0, overlap = 0, panel = -1, scrolled = false;
    if (debug) win.__TMR_HERO_TELEMETRY__ = () => ({
      ...sequence?.metrics(), reducedMotion: isReducedMotion, heroTravelPx: travel,
      scrollY: window.scrollY, containerHeightPx: height, exitHoldPx: overlap, activeStateIndex: panel,
    });

    // Native scroll position is authoritative for Lenis, touch, keyboard and history.
    // Only resize measures layout. Decoders never schedule an animation loop.
    function sync() {
      const offset = window.scrollY - top;
      const index = frameIndex(offset / travel * LAST_FRAME_INDEX);
      sequence?.seek(index);
      const next = Math.floor(index / 192);
      if (next !== panel) {
        panel = next;
        setActiveStateIndex(panel);
      }
      if (scrolled !== (offset > 40)) {
        scrolled = offset > 40;
        setHasScrolled(scrolled);
      }
      const exit = Math.min(1, Math.max(0, (offset - travel) / overlap));
      if (exit !== lastExit) {
        lastExit = exit;
        sticky.style.opacity = exit ? String(1 - exit * .55) : '';
        sticky.style.transform = exit ? 'scale(' + (1 - exit * .035) + ')' : '';
        sticky.style.setProperty('--caption-opacity', String(Math.max(0, 1 - exit * 5)));
      }
    }
    function measure() {
      top = container.getBoundingClientRect().top + window.scrollY;
      height = container.offsetHeight;
      overlap = Math.max(1, sticky.offsetHeight);
      travel = Math.max(1, height - overlap * 2);
      sync();
    }
    function select() {
      sequence?.destroy();
      sequence = createSequence(canvas, portrait.matches);
      measure();
    }
    function suspend() { sequence?.pause(); }
    function restore() {
      if (document.hidden) return suspend();
      sequence?.resume();
      measure();
    }
    const observer = new ResizeObserver(measure);
    if (!isReducedMotion) {
      select();
      observer.observe(container);
      observer.observe(sticky);
      portrait.addEventListener('change', select);
      window.addEventListener('scroll', sync, { passive: true });
      window.addEventListener('pagehide', suspend);
      window.addEventListener('pageshow', restore);
      document.addEventListener('visibilitychange', restore);
      window.addEventListener('online', restore);
      window.addEventListener('offline', suspend);
    }
    return () => {
      sequence?.destroy();
      observer.disconnect();
      portrait.removeEventListener('change', select);
      window.removeEventListener('scroll', sync);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', restore);
      window.removeEventListener('online', restore);
      window.removeEventListener('offline', suspend);
      sticky.style.removeProperty('--caption-opacity');
      sticky.style.opacity = sticky.style.transform = '';
      if (debug) delete win.__TMR_HERO_TELEMETRY__;
    };
  }, [isReducedMotion]);

  const effectiveStateIndex = isReducedMotion ? 0 : activeStateIndex;

  return (
    <section
      ref={containerRef}
      data-navbar-theme="dark"
      className={`relative w-full bg-tmr-black selection:bg-tmr-orange selection:text-white z-10 ${
        isReducedMotion
          ? 'min-h-[100svh] h-auto'
          : 'h-[800vh] supports-[height:800svh]:h-[800svh] md:h-[950vh]'
      }`}
    >
      {/* FULL-VIEWPORT STICKY CONTAINER */}
      <div
        ref={stickyRef}
        className={`${
          isReducedMotion ? 'relative h-[100svh] min-h-[100svh]' : 'sticky top-0 left-0 h-[100svh] min-h-[100svh]'
        } hero-sticky w-full overflow-hidden flex flex-col justify-between origin-center bg-[#050505]`}
      >
        <HeroPoster />
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="hero-stage-media pointer-events-none z-0 opacity-0"
        />
        <div className="hero-shade absolute inset-0 pointer-events-none z-[1]" />

        {/* CINEMATIC SPATIAL EDITORIAL OVERLAY (SAFE MOBILE LOWER BAND / PRESERVED DESKTOP CORNERS) */}
        <div className="hero-caption relative z-10 w-full flex-1 min-h-0 pointer-events-none">

          {/* STATE 01 — SURFACE */}
          <div
            ref={(el) => {
              statePanelRefs.current[0] = el;
            }}
            aria-hidden={effectiveStateIndex !== 0}
            className={`hero-overlay-panel absolute left-[6vw] lg:left-[8vw] top-[28vh] sm:top-[36vh] md:top-[44vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-xl motion-safe:transition-[opacity,transform] motion-safe:duration-300 ease-out ${
              effectiveStateIndex === 0
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-2 pointer-events-none z-0'
            }`}
          >
            <h1 className="hero-overlay-title font-intertight font-extrabold text-[clamp(2rem,8.4vw,5.25rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3 md:mb-4">
              THE ART OF CAR CARE.
            </h1>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-4 md:mb-6 leading-tight">
              Precision begins with the surface.
            </p>
            <div>
              <Link
                to="/services"
                tabIndex={effectiveStateIndex === 0 ? 0 : -1}
                aria-label="EXPLORE SERVICES — TMR AI Car Care detailing services in Tiruppur"
                className="group inline-flex flex-col gap-1 text-xs font-intertight font-extrabold uppercase tracking-widest text-white hover:text-[#FF4B00] transition-colors py-2 min-h-[44px] justify-center"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>EXPLORE SERVICES</span>
                  <span className="text-[#FF4B00] group-hover:translate-x-1 group-hover:-translate-y-0.5 transition-transform">↗</span>
                </span>
                <span className="h-[1.5px] w-12 group-hover:w-full bg-[#FF4B00] transition-all duration-300" />
              </Link>
            </div>
          </div>

          {/* STATE 02 — REVEAL */}
          <div
            ref={(el) => {
              statePanelRefs.current[1] = el;
            }}
            aria-hidden={effectiveStateIndex !== 1}
            className={`hero-overlay-panel absolute left-[6vw] lg:left-[8vw] top-[16vh] md:top-[22vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-lg motion-safe:transition-[opacity,transform] motion-safe:duration-300 ease-out ${
              effectiveStateIndex === 1
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-2 pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(1.75rem,7.2vw,4.5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-2 md:mb-3">
              EVERY SURFACE MATTERS.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Paint. Reflection. Finish.
            </p>
          </div>

          {/* STATE 03 — APPROACH */}
          <div
            ref={(el) => {
              statePanelRefs.current[2] = el;
            }}
            aria-hidden={effectiveStateIndex !== 2}
            className={`hero-overlay-panel absolute right-[6vw] lg:right-[8vw] top-[32vh] sm:top-[40vh] md:top-[48vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-md text-left motion-safe:transition-[opacity,transform] motion-safe:duration-300 ease-out ${
              effectiveStateIndex === 2
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-2 pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(1.75rem,7.2vw,4.5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-2 md:mb-3">
              PRECISION IN MOTION.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Measured work. Controlled finish.
            </p>
          </div>

          {/* STATE 04 — CRAFT */}
          <div
            ref={(el) => {
              statePanelRefs.current[3] = el;
            }}
            aria-hidden={effectiveStateIndex !== 3}
            className={`hero-overlay-panel absolute right-[6vw] lg:right-[8vw] top-[16vh] md:top-[20vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-md text-left motion-safe:transition-[opacity,transform] motion-safe:duration-300 ease-out ${
              effectiveStateIndex === 3
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-2 pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(1.75rem,7.2vw,4.5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-2 md:mb-3">
              THE FINAL PASS.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic leading-tight">
              Polishing brings the reflection into focus.
            </p>
          </div>

          {/* STATE 05 — FINISH */}
          <div
            ref={(el) => {
              statePanelRefs.current[4] = el;
            }}
            aria-hidden={effectiveStateIndex !== 4}
            className={`hero-overlay-panel absolute left-[6vw] lg:left-[8vw] top-[28vh] sm:top-[36vh] md:top-[44vh] w-[88vw] max-w-[calc(100vw-3rem)] sm:max-w-xl motion-safe:transition-[opacity,transform] motion-safe:duration-300 ease-out ${
              effectiveStateIndex === 4
                ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto z-20'
                : 'opacity-0 -translate-y-2 pointer-events-none z-0'
            }`}
          >
            <h2 className="hero-overlay-title font-intertight font-extrabold text-[clamp(2rem,8.4vw,5rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3 md:mb-4">
              FINISHED WITH INTENT.
            </h2>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-4 md:mb-6 leading-tight">
              See the finish under studio light.
            </p>
            <div>
              <Link
                to="/services"
                tabIndex={effectiveStateIndex === 4 ? 0 : -1}
                aria-label="BOOK YOUR DETAIL — schedule car detailing at TMR Tiruppur"
                className="group inline-flex flex-col gap-1 text-xs font-intertight font-extrabold uppercase tracking-widest text-white hover:text-[#FF4B00] transition-colors py-2 min-h-[44px] justify-center"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>BOOK YOUR DETAIL</span>
                  <span className="text-[#FF4B00] group-hover:translate-x-1 group-hover:-translate-y-0.5 transition-transform">↗</span>
                </span>
                <span className="h-[1.5px] w-12 group-hover:w-full bg-[#FF4B00] transition-all duration-300" />
              </Link>
            </div>
          </div>

        </div>

        {/* MINIMAL SUBTLE BOTTOM INDICATOR, SKIP LINK & INITIAL SCROLL CUE */}
        <div className="hero-controls relative z-20 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] px-5 sm:px-6 md:px-12 flex items-center justify-between font-intertight pointer-events-none">
          <div className="flex items-center gap-4 pointer-events-auto">
            {/* Scroll Cue */}
            <div
              className={`flex items-center gap-2 transition-opacity duration-500 ${
                hasScrolled || isReducedMotion ? 'hidden' : 'opacity-100'
              }`}
            >
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/75">SCROLL</span>
              <span className="text-[#FF4B00] text-xs font-bold motion-safe:animate-bounce">↓</span>
            </div>

            {!isReducedMotion && (
              <a
                href="#manifesto"
                aria-label="SKIP INTRO — jump past hero animation to manifesto"
                className="min-h-[44px] px-2 -mx-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-white/75 hover:text-[#FF4B00] transition-colors"
              >
                <span>SKIP INTRO</span>
                <span className="text-[#FF4B00]" aria-hidden="true">↓</span>
              </a>
            )}
          </div>

          {!isReducedMotion && (
            <div className="flex items-center gap-3 text-xs font-bold text-white/70 tracking-widest uppercase">
              <span className="text-[#FF4B00]">0{Math.min(5, activeStateIndex + 1)}</span>
              <span className="w-6 h-[1.5px] bg-[#FF4B00]/60 inline-block" />
              <span>05</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
