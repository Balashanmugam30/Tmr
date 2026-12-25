import React from 'react';
import type { NavbarTheme } from '@/context/NavbarThemeContext';

interface LiquidGlassSurfaceProps {
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  theme?: NavbarTheme;
  tint?: string;
  blur?: number;
  roundedClassName?: string;
}

export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = ({
  children,
  className = '',
  contentClassName = 'relative h-full flex items-center justify-center',
  theme = 'dark',
  tint,
  blur = 16,
  roundedClassName = 'rounded-full',
}) => {
  const light = theme === 'light';
  // Compress bright reflections beneath white type and lift black paint without a black tint.
  const filter = `blur(${blur}px) saturate(1.18) ${light ? 'brightness(1.08)' : 'contrast(.58) brightness(.52)'}`;
  const glass = light
    ? 'bg-[#F5F4EF]/90 supports-[backdrop-filter:blur(1px)]:bg-[#F5F4EF]/65 border-black/15'
    : 'bg-[#303135]/95 supports-[backdrop-filter:blur(1px)]:bg-white/[.08] border-white/25';

  return (
    <div
      className={`relative border transition-[border-color,box-shadow] duration-200 ${glass} ${roundedClassName} ${className}`}
      style={{
        backgroundColor: tint,
        backdropFilter: filter,
        WebkitBackdropFilter: filter,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,.32), inset 0 -1px 0 rgba(0,0,0,.08), 0 4px 16px rgba(0,0,0,.10)',
      }}
    >
      <div className={contentClassName}>{children}</div>
    </div>
  );
};
