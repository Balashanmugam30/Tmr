import React from 'react';
import { ServicesLiquidHeroCanvas } from './ServicesLiquidHeroCanvas';

export const ServicesHero: React.FC = () => {
  return (
    <section data-navbar-theme="dark" className="relative w-full min-h-svh flex items-end justify-center pt-28 pb-[max(8svh,2rem)] text-center overflow-hidden border-b border-[#D8D8D5] bg-[#050505]">
      <ServicesLiquidHeroCanvas imageSrc="/images/process/transform.webp" />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,5,5,.18),transparent_34%,rgba(5,5,5,.65)_70%,rgba(5,5,5,.86))] pointer-events-none z-[1]" />

      <div className="max-w-[1360px] mx-auto px-4 sm:px-8 md:px-16 w-full relative z-10 text-white font-sans flex flex-col items-center justify-center">
        <div className="max-w-xl mx-auto flex flex-col items-center gap-4">
          <h1 className="font-manrope font-extrabold text-[min(17vw,13svh,104px)] leading-none uppercase tracking-[-0.03em] text-white">
            SERVICES
            <span className="sr-only"> — Car Detailing & Protection Services in Tiruppur</span>
          </h1>

          <p className="font-manrope text-base sm:text-lg md:text-xl text-white max-w-[min(75vw,28rem)] mx-auto leading-relaxed text-balance">
            Car wash, paint correction and protection in Tiruppur.
          </p>

          <a
            href="#services-index"
            className="group inline-flex min-h-11 justify-center flex-col items-center gap-1.5 font-manrope font-bold text-xs sm:text-sm uppercase tracking-widest text-white"
            aria-label="Scroll to explore services index"
          >
            <div className="inline-flex items-center gap-2">
              <span>EXPLORE SERVICES</span>
              <span aria-hidden="true" className="text-base motion-safe:group-hover:translate-y-1 transition-transform duration-300">↓</span>
            </div>
            <span className="w-10 group-hover:w-full h-[2px] bg-[#FF4B00] transition-all duration-300 ease-out" />
          </a>
        </div>
      </div>
    </section>
  );
};
