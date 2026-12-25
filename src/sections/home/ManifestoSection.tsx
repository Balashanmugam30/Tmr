import React, { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Container } from '@/components/Container';
import { ResponsivePicture } from '@/components/ResponsivePicture';

gsap.registerPlugin(ScrollTrigger);

export const ManifestoSection: React.FC = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const imageRef = useRef<HTMLDivElement>(null);
  const ruleRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const section = sectionRef.current;
    const headline = headlineRef.current;
    const image = imageRef.current;
    if (!section || !headline || !image) return;

    // MatchMedia restores the fully visible, unmasked layout on preference change.
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const reveal = gsap.timeline({ paused: true, defaults: { ease: 'power4.out' } });
      reveal
        .from(dividerRef.current, { scaleX: 0, duration: 0.8 }, 0)
        .from(ruleRef.current, { scaleY: 0, duration: 0.7 }, 0.08)
        .fromTo(
          headline.querySelectorAll('.manifesto-line'),
          { opacity: 0, y: 18, clipPath: 'inset(100% -5% -10% -5%)' },
          { opacity: 1, y: 0, clipPath: 'inset(-10% -5% -10% -5%)', duration: 0.65, stagger: 0.075 },
          0.08
        )
        .fromTo(image, { opacity: 0, clipPath: 'inset(0 100% 0 0)' },
          { opacity: 1, clipPath: 'inset(0 0% 0 0)', duration: 1.1 }, 0.2)
        .from(image.querySelector('picture, img'), { x: 24, duration: 1.1 }, 0.2);

      ScrollTrigger.create({
        trigger: section,
        start: 'top 92%',
        end: 'bottom top',
        onEnter: () => reveal.play(),
        onEnterBack: () => reveal.progress(1).pause(),
        onLeaveBack: () => reveal.pause(0),
      });

      // Scrub the whole heading. The entrance owns the lines' transforms and masks.
      const depth = gsap.timeline({
        defaults: { duration: 1, ease: 'none' },
        scrollTrigger: { trigger: section, start: 'top bottom', end: 'bottom top', scrub: true },
      });
      depth.to(headline, { y: -16 }, 0).to(image, { y: -30 }, 0);
    }, section);
    return () => media.revert();
  }, []);

  return (
    <section
      id="manifesto"
      ref={sectionRef}
      className="w-full py-24 md:py-32 bg-[#F5F4EF] overflow-hidden relative z-20 motion-safe:-mt-[100vh] supports-[margin-top:-100svh]:motion-safe:-mt-[100svh] border-b border-black/10 shadow-[0_-25px_60px_rgba(0,0,0,0.7)] selection:bg-[#FF4B00] selection:text-white scroll-mt-16"
    >
      <Container>
        {/* TOP DIVIDER */}
        <div ref={dividerRef} className="w-full h-px bg-black/10 mb-12 origin-left" />

        {/* STRICT 12-COLUMN EDITORIAL GRID (COLLISION-FREE BETWEEN TEXT & IMAGE) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center relative min-h-[480px]">
          
          {/* LEFT / HEADLINE COLUMN (COLUMNS 1–7, STRICT Z-10 HIGH PRIORITY) */}
          <div className="lg:col-span-7 flex gap-4 sm:gap-6 md:gap-8 items-start relative z-10 max-w-[700px]">
            {/* VERTICAL ORANGE ACCENT RULE */}
            <div
              ref={ruleRef}
              className="w-1.5 h-32 md:h-44 bg-[#FF4B00] rounded-full shrink-0 mt-3 origin-top"
            />

            {/* UNIFIED #050505 TYPOGRAPHIC STATEMENT */}
            <h2
              ref={headlineRef}
              className="font-intertight font-extrabold text-[min(9vw,4.5rem)] lg:text-[min(6.2vw,5.75rem)] uppercase text-[#050505] leading-[0.96] tracking-[-0.045em]"
            >
              <span className="manifesto-line block">FOR PEOPLE</span>
              <span className="manifesto-line block ml-[0.4em]">WHO CARE</span>
              <span className="manifesto-line block ml-[0.8em]">ABOUT THEIR</span>
              <span className="manifesto-line flex items-center gap-2.5 ml-[1.2em]">
                CARS.
                <span aria-hidden="true" className="w-3 h-3 md:w-4 md:h-4 rounded-full bg-[#FF4B00] shrink-0" />
              </span>
            </h2>
          </div>

          {/* RIGHT / DEDICATED MANIFESTO PHOTOGRAPH (COLUMNS 8–12, STRICT Z-0 NON-COLLIDING) */}
          <div className="lg:col-span-5 relative mt-8 lg:mt-0 z-0">
            <div
              ref={imageRef}
              className="relative rounded-[16px] overflow-hidden bg-[#ECEAE3] shadow-[0_25px_60px_rgba(0,0,0,0.14)] border border-black/10 aspect-[4/5] max-w-[460px] mx-auto lg:max-w-none group"
            >
              <ResponsivePicture
                src="/images/manifesto/manifesto-editorial.webp"
                alt="TMR AI Car Care studio detailing craftsmanship"
                sizes="(max-width: 1023px) min(460px, 92vw), min(486px, 36vw)"
                loading="lazy"
                decoding="async"
                fetchPriority="low"
                pictureClassName="block w-full h-full"
                className="w-full h-full object-cover motion-safe:transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.025]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent pointer-events-none" />
            </div>
          </div>

        </div>
      </Container>
    </section>
  );
};
