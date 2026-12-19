import React, { useEffect } from 'react';
import { ManifestoSection } from '@/sections/home/ManifestoSection';
import { ApproachProcessJourney } from '@/sections/home/ApproachProcessJourney';
import { CeramicSection } from '@/sections/home/CeramicSection';
import { PpfSection } from '@/sections/home/PpfSection';
import { TransformationSection } from '@/sections/home/TransformationSection';
import { GalleryShowcaseSection } from '@/sections/home/GalleryShowcaseSection';
import { ShowroomSection } from '@/sections/home/ShowroomSection';
import { FaqCtaSection } from '@/sections/home/FaqCtaSection';
import { FinalCtaSection } from '@/sections/home/FinalCtaSection';
import mediaCoreManifest from '@/data/mediaCoreManifest.json';
import { registerMediaManifest } from '@/utils/media';
import { ensureScrollTriggerBridge } from '@/utils/registerScrollTrigger';

import { scheduleScrollSyncRefresh } from '@/utils/scrollSync';

registerMediaManifest(mediaCoreManifest);
ensureScrollTriggerBridge();

export const HomeBelowFold: React.FC = () => {
  useEffect(() => {
    let active = true;
    const syncGeometry = () => {
      if (!active) return;
      window.dispatchEvent(new CustomEvent('tmr:below-fold-mounted'));
      scheduleScrollSyncRefresh();
    };
    const rafId = window.requestAnimationFrame(syncGeometry);
    document.fonts?.ready?.then(() => {
      if (active) scheduleScrollSyncRefresh();
    });
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <>
      {/* 2. Manifesto: 01 / TMR */}
      <ManifestoSection />

      {/* 3 & 4. Continuous Approach + Process Theatre Journey */}
      <ApproachProcessJourney />

      {/* 5. Ceramic Coating: 03 / PROTECTION */}
      <CeramicSection />

      {/* 6. PPF: The Invisible Shield */}
      <PpfSection />

      {/* 7. Before / After Transformation Slider */}
      <TransformationSection />

      {/* 8. The Gallery Showcase */}
      <GalleryShowcaseSection />

      {/* 9. Tiruppur Showroom Location */}
      <ShowroomSection />

      {/* 10. FAQ: Questions, Answered */}
      <FaqCtaSection />

      {/* 11. Final Decision CTA: Your Car Deserves Better */}
      <FinalCtaSection />
    </>
  );
};

export default HomeBelowFold;
