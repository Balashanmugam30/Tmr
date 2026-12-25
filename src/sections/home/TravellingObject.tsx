import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ResponsivePicture } from '@/components/ResponsivePicture';

gsap.registerPlugin(ScrollTrigger);

interface TravellingObjectProps {
  containerRef?: React.RefObject<HTMLDivElement>;
  progress?: number;
  isVisible?: boolean;
  isReducedMotion?: boolean;
}

export const TravellingObject: React.FC<TravellingObjectProps> = ({
  containerRef,
  isReducedMotion = false,
}) => {
  const [mounted, setMounted] = useState<boolean>(false);
  const domRef = useRef<HTMLDivElement>(null);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    setMounted(true);
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
    };
  }, []);

  const reduced = isReducedMotion || prefersReducedMotion;

  useEffect(() => {
    if (reduced || !mounted || !containerRef?.current) return;

    const el = domRef.current;
    if (!el) return;

    const media = gsap.matchMedia();
    media.add({
      stacked: '(max-width: 1023px) and (min-height: 521px), (max-width: 539px)',
      wide: '(min-width: 1024px), (min-width: 540px) and (max-height: 520px)',
    }, ({ conditions }) => {
      const stacked = conditions?.stacked;
      const sticky = containerRef.current?.querySelector('#process-theatre > div');
      const rail = sticky?.querySelector('.pt-mobile-pills');
      const title = sticky?.querySelector('.pt-landscape-title');
      // Measure once per GSAP refresh. Stacked layouts leave a variable gap
      // between the controls and the photograph as copy and aspect ratios change.
      const stageCenter = () => {
        if (!sticky || !rail || !title) return window.innerHeight * 0.46;
        const top = rail.getBoundingClientRect().bottom;
        const bottom = title.getBoundingClientRect().top;
        return (top + bottom) / 2 - sticky.getBoundingClientRect().top;
      };
      const journey = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
          trigger: containerRef.current,
          start: 'top bottom',
          end: 'bottom bottom',
          scrub: true,
          invalidateOnRefresh: true,
        },
      });

      // Anchor the tool at its centre so the trajectory holds across aspect ratios.
      // The short crossfade passes behind the copy as Approach gives way to the rail.
      journey
        .set(el, { xPercent: -50, yPercent: -50, x: '18vw', y: '22vh', rotation: -5, scale: 0.68 })
        .to(el, { autoAlpha: 1, duration: 0.035 }, 0)
        .to(el, { x: '65vw', y: stacked ? '23vh' : '40vh', rotation: -2, scale: 0.92, duration: 0.15 }, 0)
        .to(el, { x: '74vw', y: stacked ? '46vh' : '50vh', rotation: 2, scale: 1.2, duration: 0.13 }, 0.15)
        .to(el, { x: stacked ? '28vw' : '65vw', y: stacked ? stageCenter : '60vh', rotation: -1, scale: 0.84, duration: 0.08 }, 0.28)
        .to(el, { x: '80vw', y: stacked ? stageCenter : '72vh', rotation: 2, scale: 0.7, duration: 0.64 }, 0.36)
        .to(el, { autoAlpha: 0, duration: 0.045 }, stacked ? 0.135 : 0.23)
        .to(el, { autoAlpha: 1, duration: 0.045 }, 0.34)
        .to(el, { autoAlpha: 0, duration: 0.05 }, 0.95);
    });
    return () => media.revert();
  }, [mounted, reduced, containerRef]);

  if (reduced || !mounted) {
    return null;
  }

  const content = (
    <div
      ref={domRef}
      data-travelling-object="true"
      aria-hidden="true"
      className="fixed top-0 left-0 pointer-events-none z-30"
      style={{
        opacity: 0,
        visibility: 'hidden',
      }}
    >
      <div className="relative w-[min(44vw,20svh)] lg:w-[min(31vw,38svh,560px)]">
        {/* Soft specular drop shadow layer */}
        <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 w-4/5 h-10 bg-black/40 blur-xl rounded-full scale-y-50 pointer-events-none" />
        
        {/* Isolated Transparent Polisher Object Image Element */}
        <ResponsivePicture
          src="/images/process/polisher-object.png"
          alt=""
          sizes="(max-width: 1023px) min(53vw, 24svh), min(38vw, 46svh, 672px)"
          loading="lazy"
          decoding="async"
          draggable={false}
          className="w-full h-auto object-contain filter drop-shadow-[0_12px_20px_rgba(0,0,0,0.42)]"
        />

        {/* LED Status Glow Indicator on Polisher Handle */}
        <div className="absolute top-[38%] left-[28%] w-2.5 h-2.5 rounded-full bg-[#FF4B00] animate-pulse shadow-[0_0_14px_#FF4B00]" />
      </div>
    </div>
  );

  return createPortal(content, document.body);
};
