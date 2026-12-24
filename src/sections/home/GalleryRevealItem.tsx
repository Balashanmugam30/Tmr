import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ResponsivePicture } from '@/components/ResponsivePicture';

interface GalleryRevealItemProps {
  number?: string;
  title: string;
  service: string;
  image: string;
  aspect?: string;
  gridSpan?: string;
  overlapClass?: string;
  objectPosition?: string;
  href?: string;
}

export const GalleryRevealItem: React.FC<GalleryRevealItemProps> = ({
  title,
  service,
  image,
  aspect = 'aspect-[4/3]',
  gridSpan = '',
  overlapClass = '',
  objectPosition = 'center',
  href = '/gallery',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLAnchorElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [isHovered, setIsHovered] = useState<boolean>(false);

  useEffect(() => {
    const container = containerRef.current;
    const card = cardRef.current;
    const img = imgRef.current;
    if (!container || !card || !img) return;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) {
      card.style.clipPath = 'inset(0 0% 0 0)';
      card.style.opacity = '1';
      img.style.transform = 'none';
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            gsap.to(card, {
              clipPath: 'inset(0 0% 0 0)',
              opacity: 1,
              duration: 0.95,
              ease: 'power3.out',
              overwrite: 'auto',
            });
            gsap.to(img, {
              x: 0,
              scale: 1.0,
              duration: 0.95,
              ease: 'power3.out',
              overwrite: 'auto',
            });
          } else {
            gsap.to(card, {
              clipPath: 'inset(0 100% 0 0)',
              opacity: 0,
              duration: 0.35,
              ease: 'power2.in',
              overwrite: 'auto',
            });
            gsap.to(img, {
              x: -24,
              scale: 1.025,
              duration: 0.35,
              ease: 'power2.in',
              overwrite: 'auto',
            });
          }
        });
      },
      {
        threshold: 0.25,
        rootMargin: '0px 0px -10% 0px',
      }
    );

    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      data-gallery-reveal-item="true"
      data-home-gallery-image="true"
      data-gallery-image="true"
      className={`${gridSpan} ${overlapClass} relative w-full`}
    >
      <Link
        ref={cardRef}
        to={href}
        aria-label={`View ${title} - ${service} in TMR Gallery`}
        className={`w-full ${aspect} relative block overflow-hidden rounded-xl border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.8)] bg-black cursor-pointer group`}
        style={{
          clipPath: 'inset(0 100% 0 0)',
          opacity: 0,
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <ResponsivePicture
          ref={imgRef}
          src={image}
          alt={`${title} - ${service} by TMR AI Car Care`}
          sizes="(max-width: 768px) 92vw, 45vw"
          loading="lazy"
          decoding="async"
          width={800}
          height={600}
          className={`w-full h-full object-cover transition-transform duration-700 ease-out ${
            isHovered ? 'scale-[1.025] -translate-y-0.5' : ''
          }`}
          style={{
            transform: 'translateX(-24px) scale(1.025)',
            objectPosition: objectPosition || 'center',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none opacity-40 group-hover:opacity-65 transition-opacity duration-500" />
      </Link>
    </div>
  );
};
