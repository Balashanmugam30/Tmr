import React from 'react';
import heroMediaManifest from '@/data/heroMediaManifest.json';

/**
 * Route-isolated Suspense fallback for `/` mirroring ScrollyHero Frame 0 pixel-for-pixel
 * so pre-rendered HTML Hero poster transitions cleanly without a blank flash or CLS.
 */
export const HomeHeroStaticFallback: React.FC = () => {
  return (
    <section
      aria-label="Hero showcase loading"
      className="relative w-full bg-tmr-black z-10 h-[420svh] sm:h-[480svh] md:h-[950vh]"
    >
      <div className="sticky top-0 left-0 h-[100svh] min-h-[100svh] w-full overflow-hidden flex flex-col justify-between origin-center bg-[#050505]">
        <picture className="contents pointer-events-none">
          <source
            media="(max-width: 767px)"
            type="image/avif"
            srcSet={heroMediaManifest.posters['poster-mobile-720'].avif}
          />
          <source
            media="(max-width: 767px)"
            type="image/webp"
            srcSet={heroMediaManifest.posters['poster-mobile-720'].webp}
          />
          <source
            media="(min-width: 1600px)"
            type="image/avif"
            srcSet={heroMediaManifest.posters['poster-desktop-1920'].avif}
          />
          <source
            media="(min-width: 1600px)"
            type="image/webp"
            srcSet={heroMediaManifest.posters['poster-desktop-1920'].webp}
          />
          <source
            type="image/avif"
            srcSet={heroMediaManifest.posters['poster-desktop-1440'].avif}
          />
          <img
            src={heroMediaManifest.posters['poster-desktop-1440'].webp}
            alt="Luxury automotive detailing inside the TMR AI Car Care studio"
            width={1920}
            height={1080}
            fetchPriority="high"
            decoding="sync"
            className="hero-stage-media pointer-events-none z-0"
          />
        </picture>

        <div className="hero-portrait-feather absolute inset-0 pointer-events-none z-[1]" />
        <div className="hidden md:block absolute inset-0 bg-gradient-to-t from-tmr-black/75 via-tmr-black/20 to-tmr-black/35 pointer-events-none z-[1]" />

        <div className="relative z-10 w-full flex-1 min-h-0 pointer-events-none">
          <div className="hero-overlay-panel absolute max-md:left-5 max-md:right-[84px] max-md:bottom-[calc(84px+env(safe-area-inset-bottom,0px))] md:left-[8vw] md:top-[44vh] md:w-[84vw] md:max-w-xl z-20">
            <h1 className="hero-overlay-title font-intertight font-extrabold text-[clamp(2rem,8.4vw,5.25rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3 md:mb-4">
              THE ART OF CAR CARE.
            </h1>
            <p className="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-4 md:mb-6 leading-tight">
              Precision begins with the surface.
            </p>
            <div>
              <a
                href="/services"
                aria-label="EXPLORE SERVICES — TMR AI Car Care detailing services in Tiruppur"
                className="group inline-flex flex-col gap-1 text-xs font-intertight font-extrabold uppercase tracking-widest text-white hover:text-[#FF4B00] transition-colors py-2 min-h-[44px] justify-center pointer-events-auto"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>EXPLORE SERVICES</span>
                  <span className="text-[#FF4B00]">↗</span>
                </span>
                <span className="h-[1.5px] w-12 bg-[#FF4B00]" />
              </a>
            </div>
          </div>
        </div>

        <div className="relative z-20 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] px-5 sm:px-6 md:px-12 flex items-center justify-between font-intertight pointer-events-none">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/75">SCROLL</span>
              <span className="text-[#FF4B00] text-xs font-bold">↓</span>
            </div>
            <a
              href="#manifesto"
              aria-label="SKIP INTRO — jump past hero animation to manifesto"
              className="min-h-[44px] px-2 -mx-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-white/75 pointer-events-auto"
            >
              <span>SKIP INTRO</span>
              <span className="text-[#FF4B00]" aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="flex items-center gap-3 text-xs font-bold text-white/70 tracking-widest uppercase">
            <span className="text-[#FF4B00]">01</span>
            <span className="w-6 h-[1.5px] bg-[#FF4B00]/60 inline-block" />
            <span>05</span>
          </div>
        </div>
      </div>
    </section>
  );
};
