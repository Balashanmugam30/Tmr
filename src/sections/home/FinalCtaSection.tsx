import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Container } from '@/components/Container';
import { companyData } from '@/data/company';
import { getVideoManifestEntry, isConstrainedNetwork } from '@/utils/media';

gsap.registerPlugin(ScrollTrigger);

export const FinalCtaSection: React.FC = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const loadedRef = useRef(false);
  const [shouldLoadVideo, setShouldLoadVideo] = useState(false);

  const whatsappUrl = `https://wa.me/${companyData.contact.whatsapp}?text=${encodeURIComponent(
    'Hello TMR AI Car Care! I would like to book a consultation or request a detailing quote.'
  )}`;

  useEffect(() => {
    if (!sectionRef.current) return;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let isInView = false;

    const syncVideoPlayback = (inView: boolean) => {
      isInView = inView;
      const video = videoRef.current;
      if (!video) return;
      if (inView && !mq.matches && !document.hidden) {
        if (video.paused) {
          video.play().catch(() => {});
        }
      } else if (!video.paused) {
        video.pause();
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries.some((e) => e.isIntersecting);
        if (intersecting && !loadedRef.current) {
          loadedRef.current = true;
          setShouldLoadVideo(true);
        }
        syncVideoPlayback(intersecting);
      },
      { rootMargin: '350px 0px', threshold: 0.01 }
    );

    let ctx: gsap.Context | null = null;
    const initTimeline = () => {
      if (ctx || mq.matches || !sectionRef.current) return;
      ctx = gsap.context(() => {
        const tl = gsap.timeline({
          paused: true,
          defaults: { ease: 'power3.out' },
        });

        if (contentRef.current) {
          const items = contentRef.current.querySelectorAll('.cta-anim-item');
          tl.fromTo(
            items,
            { opacity: 0, y: 16 },
            { opacity: 1, y: 0, duration: 0.7, stagger: 0.08 },
            0
          );
        }

        ScrollTrigger.create({
          trigger: sectionRef.current,
          start: 'top 75%',
          end: 'bottom 20%',
          onEnter: () => {
            tl.restart();
            syncVideoPlayback(true);
          },
          onEnterBack: () => {
            tl.restart();
            syncVideoPlayback(true);
          },
          onLeave: () => {
            tl.pause(0);
            syncVideoPlayback(false);
          },
          onLeaveBack: () => {
            tl.pause(0);
            syncVideoPlayback(false);
          },
        });
      }, sectionRef);
    };

    const onVisibilityOrMotion = () => {
      if (mq.matches) {
        ctx?.revert();
        ctx = null;
        if (contentRef.current) {
          gsap.set(contentRef.current.querySelectorAll('.cta-anim-item'), { clearProps: 'all', opacity: 1, y: 0 });
        }
        syncVideoPlayback(false);
        return;
      }
      initTimeline();
      if (!sectionRef.current) return;
      const rect = sectionRef.current.getBoundingClientRect();
      const near = rect.top < window.innerHeight + 350 && rect.bottom > -350;
      syncVideoPlayback(near || isInView);
    };

    observer.observe(sectionRef.current);
    document.addEventListener('visibilitychange', onVisibilityOrMotion);
    mq.addEventListener('change', onVisibilityOrMotion);
    initTimeline();

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityOrMotion);
      mq.removeEventListener('change', onVisibilityOrMotion);
      ctx?.revert();
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
    };
  }, []);

  useEffect(() => {
    if (!shouldLoadVideo || !videoRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return;
    videoRef.current.play().catch(() => {});
  }, [shouldLoadVideo]);

  return (
    <section
      ref={sectionRef}
      id="final-cta"
      className="w-full min-h-[100svh] h-auto lg:h-[100svh] bg-[#050505] text-[#F5F4EF] border-t border-b border-white/10 relative overflow-hidden isolate font-intertight flex flex-col justify-center z-20"
      style={{ backgroundColor: '#050505' }}
    >
      {/* 4K FULL BLEED CINEMATIC VIDEO BACKGROUND (STATIC VIEWPORT FIT) */}
      <div className="absolute inset-0 z-0 overflow-hidden w-full h-full pointer-events-none">
        {(() => {
          const ctaVideo = getVideoManifestEntry('/videos/cta/cta-cinematic.mp4');
          const prefersReduced =
            typeof window !== 'undefined' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          const allowStream = shouldLoadVideo && !prefersReduced && !isConstrainedNetwork();
          const chosenSrc = ctaVideo
            ? typeof window !== 'undefined' && window.innerWidth < 768
              ? ctaVideo.mobile
              : ctaVideo.desktop
            : '/videos/cta/cta-cinematic.mp4';
          return (
            <video
              ref={videoRef}
              src={allowStream ? chosenSrc : undefined}
              poster={ctaVideo?.posterWebp}
              width={1920}
              height={1080}
              muted
              loop
              playsInline
              preload="none"
              className="w-full h-full object-cover object-center scale-105"
            />
          );
        })()}

        {/* LIGHTENED READABILITY GRADIENT OVERLAYS (BRIGHTER, VIBRANT CINEMATIC VIDEO) */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/20 to-black/10 z-10 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/40 via-black/15 to-transparent z-10 pointer-events-none" />
      </div>

      {/* REFINED EDITORIAL CONVERTING CONTENT CONTAINER */}
      <Container className="relative z-20 max-w-[1380px] mx-auto w-full h-full flex flex-col justify-center py-12 md:py-16">
        {/* LOWER-LEFT EDITORIAL CONVERTING TEXT COMPOSITION */}
        <div ref={contentRef} className="w-full max-w-[700px] space-y-6 text-left my-auto pl-0 sm:pl-4">
          {/* EDITORIAL RESTRAINED HEADLINE */}
          <h2 className="cta-anim-item font-intertight font-extrabold text-3xl sm:text-5xl md:text-6xl lg:text-[72px] uppercase text-white leading-[0.90] tracking-[-0.03em] max-w-[620px] text-left">
            THE FINISH MATTERS<span className="text-[#FF4B00]">.</span>
          </h2>

          {/* ONE SHORT SUPPORTING SENTENCE */}
          <p className="cta-anim-item font-intertight text-sm sm:text-base text-white/80 font-medium leading-relaxed max-w-[440px] text-left">
            Precision care for the vehicle you care about.
          </p>

          {/* CONVERSIONS: ARCHITECTURAL PRIMARY CTA & SECONDARY LINK */}
          <div className="cta-anim-item pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-4 sm:gap-6 font-intertight">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="BOOK A CONSULTATION — detailing consultation with TMR AI Car Care via WhatsApp"
              className="group inline-flex items-center justify-center gap-3 bg-[#C43400] text-white font-extrabold text-xs uppercase tracking-widest px-6 sm:px-8 h-[54px] rounded-[14px] border border-white/20 hover:bg-white hover:text-black transition-all duration-300 shadow-[0_8px_24px_rgba(196,52,0,0.35)] hover:-translate-y-0.5 text-center"
            >
              <span>BOOK A CONSULTATION</span>
              <span className="group-hover:translate-x-1.5 transition-transform">↗</span>
            </a>

            <a
              href={companyData.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GET DIRECTIONS — Google Maps driving directions to TMR Studio in Tiruppur"
              className="group inline-flex items-center justify-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-white/80 hover:text-white transition-colors py-2 min-h-[44px]"
            >
              <span>GET DIRECTIONS</span>
              <span className="text-[#FF4B00] group-hover:translate-x-1 transition-transform">↗</span>
            </a>
          </div>
        </div>
      </Container>
    </section>
  );
};
