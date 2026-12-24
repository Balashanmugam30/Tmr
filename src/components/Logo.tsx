import React from 'react';
import { Link } from 'react-router-dom';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { useNavbarTheme } from '@/context/NavbarThemeContext';
import { ResponsivePicture } from '@/components/ResponsivePicture';

export const LOGO_LIGHT_TRANSPARENT_SRC = '/images/tmr-ai-car-care-logo-dark.png';
export const LOGO_DARK_TRANSPARENT_SRC = '/images/tmr-ai-car-care-logo-light.png';

interface LogoProps {
  className?: string;
  heightClassName?: string;
  imgClassName?: string;
  useGlass?: boolean;
}

export const Logo: React.FC<LogoProps> = ({
  className = '',
  heightClassName = 'h-10 sm:h-[44px] md:h-[48px]',
  imgClassName = 'w-[145px] sm:w-[165px] md:w-[175px]',
  useGlass = true,
}) => {
  const { theme } = useNavbarTheme();

  const content = (
    <div className={`relative flex items-center justify-center shrink-0 ${imgClassName} ${heightClassName} max-h-[50px]`}>
      {/* LIGHT LOGO VARIANT (White artwork for dark backgrounds) */}
      <ResponsivePicture
        src={LOGO_LIGHT_TRANSPARENT_SRC}
        alt="TMR AI Car Care"
        sizes="190px"
        width={144}
        height={48}
        fetchPriority="low"
        className={`absolute inset-0 w-full h-full object-contain shrink-0 transition-opacity duration-200 ease-out ${
          theme === 'dark' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* DARK LOGO VARIANT (Dark artwork for light backgrounds) */}
      <ResponsivePicture
        src={LOGO_DARK_TRANSPARENT_SRC}
        alt=""
        aria-hidden="true"
        sizes="190px"
        width={144}
        height={48}
        fetchPriority="low"
        className={`absolute inset-0 w-full h-full object-contain shrink-0 transition-opacity duration-200 ease-out ${
          theme === 'light' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />
    </div>
  );

  return (
    <Link
      to="/"
      className={`inline-flex items-center group transition-transform duration-200 active:scale-95 ${className}`}
      aria-label="TMR AI Car Care Homepage"
    >
      {useGlass ? (
        <LiquidGlassSurface
          tint={theme === 'light' ? 'rgba(245, 244, 239, 0.72)' : undefined}
          roundedClassName="rounded-[20px]"
          className={`h-[62px] w-[175px] sm:w-[190px] px-3.5 py-1.5 border ${
            theme === 'light' ? 'border-black/15' : 'border-white/20'
          } group-hover:border-[#FF4B00]/60 transition-colors flex items-center justify-center`}
        >
          {content}
        </LiquidGlassSurface>
      ) : (
        <div className="relative flex items-center justify-center p-0.5">
          {content}
        </div>
      )}
    </Link>
  );
};
