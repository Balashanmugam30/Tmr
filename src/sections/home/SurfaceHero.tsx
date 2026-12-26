import { useEffect, useRef } from 'react';
import { useLinkClickHandler } from 'react-router-dom';
import { SurfaceArtwork } from '@/components/SurfaceArtwork';

export function SurfaceHero() {
  const host = useRef<HTMLDivElement>(null);
  const explore = useLinkClickHandler('/services');

  useEffect(() => {
    const root = host.current!;
    const motion = matchMedia('(prefers-reduced-motion: no-preference)');
    const scene = root.querySelector<HTMLElement>('.surface')!;
    let generation = 0;
    let revert: (() => void) | undefined;
    async function connect() {
      const current = ++generation;
      revert?.();
      if (!motion.matches) return;
      try {
        const images = [...scene.querySelectorAll('img')];
        await Promise.all(images.map(image => image.decode()));
        const [{ default: gsap }, { ensureScrollTriggerBridge }] = await Promise.all([
          import('gsap'), import('@/utils/registerScrollTrigger'),
        ]);
        if (generation !== current || !motion.matches) return;
        ensureScrollTriggerBridge();
        const context = gsap.context(() => {
          const car = scene.querySelector('.surface-car')!;
          const title = scene.querySelector('.surface-title')!;
          // Entrance and scrub own separate elements so immediate scrolling is safe.
          if (scrollY < 4) {
            gsap.from('.surface-title span', { yPercent: 14, opacity: .65, duration: .72, stagger: .09, ease: 'power3.out' });
            gsap.from('.surface-car img', { xPercent: 1, duration: .92, ease: 'power3.out' });
          }
          gsap.timeline({
            defaults: { ease: 'none', duration: 1 },
            scrollTrigger: { trigger: scene, start: 'top top', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
          })
            .to('.surface-studio', { yPercent: -4, scale: 1.04 }, 0)
            .to(title, { yPercent: -29, opacity: .18 }, 0)
            .to(car, { xPercent: -1.5, yPercent: 5, scale: 1.025 }, 0);
        }, root);
        revert = () => context.revert();
      } catch {
        // The HTML scene and service link work independently of enhancement.
      }
    }
    void connect();
    motion.addEventListener('change', connect);
    return () => {
      generation++;
      motion.removeEventListener('change', connect);
      revert?.();
    };
  }, []);
  return <div ref={host}><SurfaceArtwork onExplore={explore} /></div>;
}
