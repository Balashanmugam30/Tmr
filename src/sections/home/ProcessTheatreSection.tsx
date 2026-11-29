import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Container } from '@/components/Container';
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
  const [activeStageIndex, setActiveStageIndex] = useState<number>(0);

  const currentStage: ProcessStage = processStages[activeStageIndex] || processStages[0];

  useEffect(() => {
    if (!containerRef.current || !stickyRef.current) return;

    const isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isReducedMotion) return;

    let lastIndex = -1;

    const ctx = gsap.context(() => {
      // SINGLE STABLE SCROLLTRIGGER CREATED ONCE ON MOUNT (500VH TOTAL SCROLL TERRITORY = 100VH PER STAGE)
      ScrollTrigger.create({
        trigger: containerRef.current,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.1,
        onUpdate: (self) => {
          const progress = Math.max(0, Math.min(1, self.progress));

          if (onProgressUpdate) {
            onProgressUpdate(progress);
          }

          // 5 PROCESS STAGES EQUALLY DISTRIBUTED ACROSS 500VH (20% PROGRESS PER STAGE)
          const index = Math.min(
            processStages.length - 1,
            Math.floor(progress * processStages.length)
          );

          // Update React state ONLY when active index actually changes
          if (index !== lastIndex) {
            lastIndex = index;
            setActiveStageIndex(index);
          }

          // Smooth background color update on stickyRef.current
          if (stickyRef.current) {
            const targetColor = processStages[index].bgColor;
            stickyRef.current.style.backgroundColor = targetColor;
          }
        },
      });
    }, containerRef);

    return () => ctx.revert();
  }, []);

  return (
    <div
      ref={containerRef}
      id="process-theatre"
      className="relative w-full h-[500vh] z-20 selection:bg-[#FF4B00] selection:text-white"
    >
      {/* 100VH FULLSCREEN STICKY LIGHT PASTEL THEATRE VIEWPORT CONTAINER */}
      <div
        ref={stickyRef}
        className="sticky top-0 left-0 w-full h-screen overflow-hidden flex flex-col justify-center transition-colors duration-700 ease-out text-[#111111]"
        style={{
          backgroundColor: currentStage.bgColor,
        }}
      >
        <Container className="h-full flex flex-col justify-center py-4 md:py-6 lg:py-8 relative z-10 overflow-hidden">
          {/* MAIN 12-COLUMN LIGHT EDITORIAL THEATRE GRID — NO TOP NAV */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center flex-1 min-h-0 my-auto relative overflow-hidden py-2 sm:py-4">
            
            {/* LEFT / EDITORIAL STAGE RAIL NAVIGATION (COLUMNS 1–5) */}
            <div className="lg:col-span-5 relative z-10 space-y-4 sm:space-y-6">
              {/* ACTIVE STAGE SUBTITLE / EYEBROW (High contrast against pastel surface) */}
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#B83200] block">
                {currentStage.subtitle}
              </span>

              {/* ACTIVE STAGE DESCRIPTOR STATEMENT */}
              <p className="font-intertight font-extrabold text-base sm:text-lg md:text-xl lg:text-2xl uppercase leading-tight tracking-wide text-[#111111] max-w-[420px]">
                "{currentStage.description}"
              </p>

              {/* EDITORIAL LEFT-SIDE VERTICAL PROCESS RAIL NAVIGATION WITH LARGE BOLD ACTIVE ITEM (DESKTOP) */}
              <div className="hidden lg:block pt-2 sm:pt-4 border-l-2 border-black/20 space-y-3 sm:space-y-4 pl-4 sm:pl-6">
                {processStages.map((stage, idx) => {
                  const isActive = activeStageIndex === idx;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => setActiveStageIndex(idx)}
                      aria-current={isActive ? 'step' : undefined}
                      className={`w-full text-left flex items-center justify-between cursor-pointer transition-all duration-300 font-intertight uppercase tracking-wider py-1.5 ${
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
                        <span className="w-2.5 h-2.5 rounded-full bg-[#B83200] motion-safe:animate-pulse shrink-0 ml-2" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* COMPACT HORIZONTAL STEP PILL INDICATOR (MOBILE & TABLET) */}
              <div className="flex lg:hidden items-center gap-1.5 sm:gap-2 pt-1 overflow-x-auto no-scrollbar py-1">
                {processStages.map((stage, idx) => {
                  const isActive = activeStageIndex === idx;
                  return (
                    <button
                      key={stage.id}
                      onClick={() => setActiveStageIndex(idx)}
                      type="button"
                      className={`min-h-[44px] px-3 py-1.5 rounded-full font-mono text-xs font-bold transition-all duration-300 flex items-center gap-1.5 shrink-0 ${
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
              </div>
            </div>

            {/* RIGHT / RESPONSIVE ACTIVE DISPLAY TITLE & CINEMATIC STAGE VISUAL (COLUMNS 6–12) */}
            <div className="lg:col-span-7 relative w-full flex flex-col items-start lg:items-end justify-center">
              
              {/* RESPONSIVE CLAMPED DISPLAY TITLE */}
              <h2 className="font-intertight font-extrabold text-3xl sm:text-5xl md:text-7xl lg:text-8xl xl:text-[110px] uppercase text-[#111111] leading-[0.85] tracking-[-0.05em] mb-2 sm:mb-3 text-left lg:text-right w-full shrink-0">
                <span className="text-[#B83200]">0{activeStageIndex + 1}</span>{' '}
                <span className="text-[#111111]">{currentStage.title}</span>
              </h2>

              {/* VIEWPORT-HEIGHT CONSTRAINED STAGE IMAGE FRAME */}
              <div className="w-full aspect-[16/10] max-h-[25vh] sm:max-h-[32vh] lg:max-h-[42vh] relative overflow-hidden rounded-2xl border border-black/15 shadow-[0_20px_50px_rgba(0,0,0,0.12)] bg-black shrink-0">
                {processStages.map((stage, idx) => {
                  const isActive = activeStageIndex === idx;
                  return (
                    <div
                      key={stage.id}
                      className={`absolute inset-0 w-full h-full transition-all duration-700 ease-out ${
                        isActive
                          ? 'opacity-100 scale-100 clip-path-full z-10'
                          : 'opacity-0 scale-105 clip-path-inset z-0'
                      }`}
                    >
                      <img
                        src={stage.image}
                        alt={stage.alt}
                        width={1200}
                        height={750}
                        loading="lazy"
                        decoding="async"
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
