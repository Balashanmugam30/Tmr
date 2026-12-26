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
    let disposed = false;
    const begin = () => {
      if (disposed) return;
      media.add({
        stacked: '(max-width: 1023px) and (min-height: 521px), (max-width: 539px)',
        wide: '(min-width: 1024px), (min-width: 540px) and (max-height: 520px)',
      }, ({ conditions }) => {
        const stacked = conditions?.stacked;
        const sticky = containerRef.current?.querySelector('#process-theatre > div');
        const photograph = sticky?.querySelector('.pt-landscape-media');
        const stageCenter = () => {
          if (!sticky || !photograph) return innerHeight * .65;
          const rect = photograph.getBoundingClientRect();
          return rect.top + rect.height * .5 - sticky.getBoundingClientRect().top;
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

        // Keep the centre moving right and give the controls the left side of the theatre.
        journey
          .set(el, { xPercent: -50, yPercent: -50, x: stacked ? '38vw' : '26vw', y: '76vh', rotation: -10, scale: 1 })
          .to(el, { autoAlpha: 1, duration: .05 }, 0)
          .to(el, { x: stacked ? '48vw' : '62vw', y: '38vh', rotation: -3, scale: 1.13, duration: .19 }, 0)
          .to(el, { x: stacked ? '51vw' : '69vw', y: stageCenter, rotation: 3, scale: 1.28, duration: .16 }, .19)
          .to(el, { x: stacked ? '62vw' : '77vw', y: stageCenter, rotation: 8, scale: 1, duration: .65 }, .35)
          .to(el, { autoAlpha: 0, duration: .06 }, .94);
      });
    };
    const image = el.querySelector('img');
    if (image) void image.decode().then(begin, () => {
      if (!disposed && image.complete && image.naturalWidth) begin();
    });
    return () => { disposed = true; media.revert(); };
  }, [mounted, reduced, containerRef]);

  if (reduced || !mounted) {
    return null;
  }

  const content = (
    <div
      ref={domRef}
      data-travelling-object="true"
      aria-hidden="true"
      className="fixed top-0 left-0 pointer-events-none z-[120]"
      style={{
        opacity: 0,
        visibility: 'hidden',
      }}
    >
      <div className="relative w-[min(73vw,36svh,280px)] sm:w-[min(66vw,40svh,380px)] md:w-[min(60vw,42svh,480px)] lg:w-[min(39vw,51svh,560px)]">
        {/* Soft specular drop shadow layer */}
        <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 w-4/5 h-10 bg-black/40 blur-xl rounded-full scale-y-50 pointer-events-none" />

        {/* Isolated Transparent Polisher Object Image Element */}
        <ResponsivePicture
          src="/images/process/polisher-object.png"
          alt=""
          sizes="(max-width: 640px) 360px, (max-width: 1023px) 614px, 720px"
          loading="eager" fetchPriority="low"
          decoding="async"
          draggable={false}
          className="w-full h-auto object-contain filter drop-shadow-[0_12px_20px_rgba(0,0,0,0.42)]"
        />

      </div>
    </div>
  );

  return createPortal(content, document.body);
};
