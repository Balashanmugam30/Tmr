import React from 'react';

// Shared by Vite's first response, the route fallback and the live scene.
export const vehicleSizes = '(max-aspect-ratio: 1/1) 94vw, min(77vw, 113svh)';
export const vehicleSources = '/surface/vehicle-768.webp 768w, /surface/vehicle-1200.webp 1200w, /surface/vehicle-full.webp 1983w';

export function SurfaceArtwork({ onExplore }: { onExplore?: React.MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <section className="surface" data-navbar-theme="dark" aria-labelledby="surface-title">
      <div className="surface-stage">
        <img className="surface-studio" alt="" width="1672" height="941"
          src="/surface/studio-full.webp" srcSet="/surface/studio-768.webp 768w, /surface/studio-1200.webp 1200w, /surface/studio-full.webp 1672w"
          sizes="100vw" decoding="async" />
        <h1 id="surface-title" className="surface-title font-intertight">
          <span>A BETTER</span>{' '}<span>FINISH<b>.</b></span>
        </h1>
        <div className="surface-car">
          <img src="/surface/vehicle-full.webp" srcSet={vehicleSources} sizes={vehicleSizes}
            alt="Graphite coupé with a mirror finish under studio lights"
            width="1983" height="793" fetchPriority="high" decoding="async" />
        </div>
        <div className="surface-actions">
          <p>Professional car care, detailing and protection in Tiruppur.</p>
          <a href="/services" onClick={onExplore}>Explore Services
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20" fill="none">
              <path d="M3 17 17 3M4 3h13v13" stroke="currentColor" strokeWidth="2"/>
            </svg>
          </a>
        </div>
      </div>
    </section>
  );
}
