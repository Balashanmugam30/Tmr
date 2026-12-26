import React from 'react';
import type { NavbarTheme } from '@/context/NavbarThemeContext';

interface LiquidGlassSurfaceProps {
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  theme?: NavbarTheme;
  roundedClassName?: string;
}

export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = ({
  children,
  className = '',
  contentClassName = 'relative h-full flex items-center justify-center',
  theme = 'dark',
  roundedClassName = 'rounded-full',
}) => {
  const { glass, style } = navigationGlass(theme);
  return (
    <div data-glass={theme} className={`relative transition-[border-color,box-shadow] duration-200 ${glass} ${roundedClassName} ${className}`} style={style}>
      <div className={contentClassName}>{children}</div>
    </div>
  );
};

export function navigationGlass(theme: NavbarTheme) {
  const light = theme === 'light';
  // Compress bright reflections beneath white type and lift black paint without a black tint.
  const filter = `blur(16px) saturate(1.18) ${light ? 'brightness(1.08)' : 'contrast(.58) brightness(.52)'}`;
  const glass = light
    ? 'border bg-[#F5F4EF]/90 supports-[backdrop-filter:blur(1px)]:bg-[#F5F4EF]/65 border-black/15 text-[#111111]'
    : 'border bg-[#303135]/95 supports-[backdrop-filter:blur(1px)]:bg-white/[.08] border-white/25 text-white';

  return { glass, style: { backdropFilter: filter, WebkitBackdropFilter: filter,
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,.32), inset 0 -1px 0 rgba(0,0,0,.08), 0 4px 16px rgba(0,0,0,.10)' } };
}
