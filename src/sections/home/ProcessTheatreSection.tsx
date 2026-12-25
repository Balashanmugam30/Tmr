import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Container } from '@/components/Container';
import { ResponsivePicture } from '@/components/ResponsivePicture';
import { processStages, ProcessStage } from './processSceneData';

gsap.registerPlugin(ScrollTrigger);

interface ProcessTheatreSectionProps {
  onProgressUpdate?: (stageProgress: number) => void;
}

export const ProcessTheatreSection: React.FC<ProcessTheatreSectionProps> = React.memo(({
  onProgressUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const mobileRail = useRef<HTMLElement>(null);
  const [activeStageIndex, setActiveStageIndex] = useState<number>(0);
  const [isReducedMotion, setIsReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const currentStage: ProcessStage = processStages[activeStageIndex] || processStages[0];

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setIsReducedMotion(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!containerRef.current || !stickyRef.current || isReducedMotion) return;

    let lastIndex = -1;

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: containerRef.current,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.1,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          const progress = Math.max(0, Math.min(1, self.progress));

          if (onProgressUpdate) {
            onProgressUpdate(progress);
          }

          const index = Math.min(
            processStages.length - 1,
            Math.floor(progress * processStages.length)
          );

          if (index !== lastIndex) {
            lastIndex = index;
            setActiveStageIndex(index);
          }
        },
      });
    }, containerRef);

    return () => ctx.revert();
  }, [isReducedMotion, onProgressUpdate]);

  // Keep the selected control in view without scrolling the document or moving focus.
  useLayoutEffect(() => {
    const rail = mobileRail.current;
    const button = rail?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!rail || !button) return;
    const revealStep = () => {
      const control = button.getBoundingClientRect();
      if (!control.width) return;
      const bounds = rail.getBoundingClientRect();
      if (control.left < bounds.left || control.right > bounds.right) {
        rail.scrollLeft += control.left - bounds.left - (bounds.width - control.width) / 2;
      }
    };
    const observer = new ResizeObserver(revealStep);
    observer.observe(rail);
    revealStep();
    return () => observer.disconnect();
  }, [activeStageIndex]);

  const handleSelectStage = useCallback(
    (idx: number) => {
      setActiveStageIndex(idx);
      if (isReducedMotion || !containerRef.current) return;

      const el = containerRef.current;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const span = Math.max(1, el.offsetHeight - window.innerHeight);
      const targetProgress = (idx + 0.35) / processStages.length;
      const targetY = Math.round(top + span * Math.min(0.95, targetProgress));
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    },
    [isReducedMotion]
  );

  return (
    <div
      ref={containerRef}
      id="process-theatre"
      className={`relative w-full z-20 selection:bg-[#FF4B00] selection:text-white ${
        isReducedMotion
          ? 'min-h-0 h-auto'
          : 'h-[500vh] supports-[height:500svh]:h-[500svh]'
      }`}
    >
      {/* STICKY LIGHT PASTEL THEATRE VIEWPORT CONTAINER */}
      <div
        ref={stickyRef}
        className={`${
          isReducedMotion
            ? 'relative py-12 sm:py-16 min-h-0'
            : 'sticky top-0 left-0 h-[100svh] min-h-[100svh] overflow-hidden'
        } w-full flex flex-col justify-center transition-colors duration-700 ease-out text-[#111111]`}
        style={{
          backgroundColor: currentStage.bgColor,
        }}
      >
        <Container className="h-full flex flex-col justify-center py-3 sm:py-4 md:py-6 lg:py-8 relative z-10">
          <div className="pt-landscape-grid grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-5 lg:gap-8 items-center flex-1 min-h-0 my-auto relative py-1 sm:py-4">

            {/* LEFT / EDITORIAL STAGE RAIL NAVIGATION */}
            <div className="lg:col-span-5 relative z-10 space-y-2.5 sm:space-y-4 lg:space-y-6 min-w-0">
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#B83200] block pr-14 lg:pr-0">
                {currentStage.subtitle}
              </span>

              <p className="font-intertight font-extrabold text-base sm:text-lg md:text-xl lg:text-2xl uppercase leading-tight tracking-wide text-[#111111] max-w-[420px]">
                "{currentStage.description}"
              </p>

              {/* DESKTOP VERTICAL PROCESS RAIL NAVIGATION */}
              <div className="pt-desktop-rail hidden lg:block pt-2 sm:pt-4 pr-2 border-l-2 border-black/20 space-y-3 sm:space-y-4 pl-4 sm:pl-6">
                {processStages.map((stage, idx) => {
                  const isActive = activeStageIndex === idx;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => handleSelectStage(idx)}
                      aria-current={isActive ? 'step' : undefined}
                      className={`w-full text-left flex items-center justify-between cursor-pointer transition-all duration-300 font-intertight uppercase tracking-wider py-1.5 min-h-[44px] ${
                        isActive
                          ? 'text-[#111111] font-black text-xl sm:text-2xl md:text-3xl translate-x-2'
                          : 'text-black/70 font-medium hover:text-black text-sm sm:text-base'
                      }`}
                    >
                      <div className="flex items-center gap-3 sm:gap-4">
                        <span
                          className={`font-mono transition-colors ${
                            isActive ? 'text-[#B83200] font-bold text-lg sm:text-xl md:text-2xl' : 'text-black/65 text-xs sm:text-sm'
                          }`}
                        >
                          {stage.number}
                        </span>
                        <span className="transition-all duration-300">
                          {stage.title}
                        </span>
                      </div>
                      {isActive && (
                        <span className="w-2.5 h-2.5 rounded-full bg-[#FF4B00] motion-safe:animate-pulse shrink-0 ml-2" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* MOBILE & TABLET STEP PILL NAVIGATION */}
              <nav
                ref={mobileRail}
                className="pt-mobile-pills flex lg:hidden flex-nowrap items-center gap-2 pt-0.5 overflow-x-auto no-scrollbar py-1 max-w-full"
                aria-label="Detailing process stages"
              >
                {processStages.map((stage, idx) => {
                  const isActive = activeStageIndex === idx;
                  return (
                    <button
                      key={stage.id}
                      onClick={() => handleSelectStage(idx)}
                      type="button"
                      aria-current={isActive ? 'step' : undefined}
                      className={`min-h-[44px] px-3.5 py-2 rounded-full font-mono text-xs font-bold transition-colors duration-200 flex items-center gap-1.5 shrink-0 ${
                        isActive
                          ? 'bg-[#111111] text-white shadow-md'
                          : 'bg-black/10 text-black/80 hover:bg-black/15'
                      }`}
                    >
                      <span className={isActive ? 'text-[#FF4B00]' : 'text-black/65'}>{stage.number}</span>
                      <span>{stage.title}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* RIGHT / RESPONSIVE ACTIVE DISPLAY TITLE & STAGE VISUAL */}
            <div className="lg:col-span-7 relative w-full min-w-0 flex flex-col items-start lg:items-end justify-center">
              <h2 className="pt-landscape-title font-intertight font-extrabold text-3xl sm:text-5xl md:text-6xl lg:text-[min(7.85vw,6.875rem)] uppercase text-[#111111] leading-[0.95] tracking-[-0.05em] mb-2 sm:mb-3 text-left lg:text-right w-full shrink-0">
                <span className="text-[#B83200]">0{activeStageIndex + 1}</span>{' '}
                <span className="text-[#111111]">{currentStage.title}</span>
              </h2>

              <div className="pt-landscape-media w-full aspect-[16/10] max-h-[26svh] sm:max-h-[34vh] lg:max-h-[42vh] relative overflow-hidden rounded-2xl border border-black/15 shadow-[0_20px_50px_rgba(0,0,0,0.12)] bg-black shrink-0">
                {processStages.map((stage, idx) => {
                  const isActive = activeStageIndex === idx;
                  return (
                    <div
                      key={stage.id}
                      aria-hidden={!isActive}
                      className={`absolute inset-0 w-full h-full transition-all duration-700 ease-out motion-reduce:transition-none ${
                        isActive
                          ? 'opacity-100 scale-100 clip-path-full z-10'
                          : 'opacity-0 scale-105 clip-path-inset z-0 pointer-events-none'
                      }`}
                    >
                      <ResponsivePicture
                        src={stage.image}
                        alt={stage.alt}
                        sizes="(max-width: 1024px) 92vw, 56vw"
                        width={1200}
                        height={750}
                        loading="lazy"
                        decoding="async"
                        fetchPriority="low"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        </Container>
      </div>
    </div>
  );
});
