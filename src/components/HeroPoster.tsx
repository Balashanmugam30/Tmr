import { getFrameUrl, portraitQuery } from '@/sections/home/heroEngine';

// The shell, reduced-motion poster and moving sequence share the exact first frame.
export function HeroPoster() {
  return (
    <picture className="contents pointer-events-none">
      <source media={portraitQuery} type="image/avif" srcSet="/hero-sequence-portrait-v1/opening.716ece73.avif" />
      <source media={portraitQuery} srcSet={getFrameUrl(0, true)} />
      <img
        src={getFrameUrl(0, false)}
        alt="Metallic paint under the detailing studio lights"
        width={1920}
        height={1080}
        fetchPriority="high"
        decoding="async"
        className="hero-stage-media pointer-events-none z-0"
      />
    </picture>
  );
}