import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';

export type NavbarTheme = 'dark' | 'light';

interface NavbarThemeContextType {
  theme: NavbarTheme;
  setTheme: (theme: NavbarTheme) => void;
}

const NavbarThemeContext = createContext<NavbarThemeContextType>({
  theme: 'dark',
  setTheme: () => {},
});

export const NavbarThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<NavbarTheme>('dark');
  const location = useLocation();

  const updateThemeSafe = useCallback((nextTheme: NavbarTheme) => {
    setTheme((prev) => (prev === nextTheme ? prev : nextTheme));
  }, []);

  useEffect(() => {
    const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-navbar-theme]'));
    if (sections.length === 0) {
      updateThemeSafe('dark');
      return;
    }

    // One-time route-mount measurement via rAF (never on per-pixel scroll).
    const initRaf = window.requestAnimationFrame(() => {
      const navbarTop = 0;
      const navbarBottom = 120;
      let initialTheme: NavbarTheme = 'dark';
      for (const section of sections) {
        const rect = section.getBoundingClientRect();
        if (rect.top <= navbarBottom && rect.bottom >= navbarTop) {
          const attrTheme = section.getAttribute('data-navbar-theme');
          if (attrTheme === 'light' || attrTheme === 'dark') {
            initialTheme = attrTheme;
          }
        }
      }
      updateThemeSafe(initialTheme);
    });

    // IntersectionObserver monitors only top viewport strip without scroll layout reflows.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const attrTheme = entry.target.getAttribute('data-navbar-theme');
            if (attrTheme === 'light' || attrTheme === 'dark') {
              updateThemeSafe(attrTheme);
            }
          }
        }
      },
      {
        rootMargin: '-20px 0px -85% 0px',
        threshold: [0, 0.01],
      }
    );

    sections.forEach((section) => observer.observe(section));

    return () => {
      window.cancelAnimationFrame(initRaf);
      observer.disconnect();
    };
  }, [location.pathname, location.search, updateThemeSafe]);

  return (
    <NavbarThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </NavbarThemeContext.Provider>
  );
};

export const useNavbarTheme = () => useContext(NavbarThemeContext);
