import React from 'react';
import { buildVariantSrcSet, getImageManifestEntry } from '@/utils/media';

export interface ResponsivePictureProps
  extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  sizes?: string;
  pictureClassName?: string;
  fallbackSrc?: string;
}

/**
 * Non-layout-altering `<picture>` element (`display: contents` by default) serving immutable
 * AVIF/WebP responsive sources mapped from `src/data/mediaManifest.json`.
 */
export const ResponsivePicture = React.forwardRef<HTMLImageElement, ResponsivePictureProps>(
  (
    {
      src,
      sizes = '100vw',
      pictureClassName = 'contents',
      fallbackSrc,
      width,
      height,
      decoding = 'async',
      onError,
      ...imgProps
    },
    ref
  ) => {
    const entry = getImageManifestEntry(src);
    const [stage, setStage] = React.useState<'primary' | 'fallback' | 'orig'>('primary');

    React.useEffect(() => {
      setStage('primary');
    }, [src, fallbackSrc]);

    const handleImgError: React.ReactEventHandler<HTMLImageElement> = (e) => {
      if (stage === 'primary' && fallbackSrc) {
        setStage('fallback');
        return;
      }
      if (entry && src && stage !== 'orig') {
        setStage('orig');
        return;
      }
      onError?.(e);
    };

    if (!entry || stage !== 'primary') {
      const resolvedSrc = stage === 'fallback' && fallbackSrc ? fallbackSrc : src;
      return (
        <img
          ref={ref}
          src={resolvedSrc}
          width={width ?? entry?.width}
          height={height ?? entry?.height}
          decoding={decoding}
          onError={handleImgError}
          {...imgProps}
        />
      );
    }

    const avifSrcSet = buildVariantSrcSet(entry.avif);
    const webpSrcSet = buildVariantSrcSet(entry.webp);

    return (
      <picture className={pictureClassName}>
        {avifSrcSet && <source type="image/avif" srcSet={avifSrcSet} sizes={sizes} />}
        {webpSrcSet && <source type="image/webp" srcSet={webpSrcSet} sizes={sizes} />}
        <img
          ref={ref}
          src={entry.fallback}
          width={width ?? entry.width}
          height={height ?? entry.height}
          decoding={decoding}
          onError={handleImgError}
          {...imgProps}
        />
      </picture>
    );
  }
);

ResponsivePicture.displayName = 'ResponsivePicture';
