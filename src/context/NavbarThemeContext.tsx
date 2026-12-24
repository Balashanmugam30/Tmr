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

const LIGHT_TOP_PATHS = new Set([
  '/services/car-wash-cleaning',
  '/services/detailing-paint-care',
  '/services/ceramic-coating',
  '/services/ppf-paint-protection',
  '/services/sun-control-films',
  '/services/car-accessories',
  '/contact',
  '/privacy-policy',
]);

function getDefaultThemeForPath(pathname: string): NavbarTheme {
  const normalized = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return LIGHT_TOP_PATHS.has(normalized) ? 'light' : 'dark';
}

export const NavbarThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const [theme, setTheme] = useState<NavbarTheme>(() => getDefaultThemeForPath(location.pathname));

  const updateThemeSafe = useCallback((nextTheme: NavbarTheme) => {
    setTheme((prev) => (prev === nextTheme ? prev : nextTheme));
  }, []);

  useEffect(() => {
    const defaultTheme = getDefaultThemeForPath(location.pathname);
    let initRaf: number | null = null;
    let observedSections: HTMLElement[] = [];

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

    const evaluateCurrentTheme = (sections: HTMLElement[]) => {
      if (initRaf !== null) {
        window.cancelAnimationFrame(initRaf);
      }
      if (sections.length === 0) {
        updateThemeSafe(defaultTheme);
        return;
      }

      // One-time route/lazy-mount measurement via rAF (never on per-pixel scroll).
      initRaf = window.requestAnimationFrame(() => {
        initRaf = null;
        const navbarTop = 0;
        const navbarBottom = 120;
        let initialTheme: NavbarTheme = defaultTheme;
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
    };

    const syncSections = (forceEvaluate = false) => {
      const nextSections = Array.from(document.querySelectorAll<HTMLElement>('[data-navbar-theme]'));
      const changed =
        nextSections.length !== observedSections.length ||
        nextSections.some((el, idx) => el !== observedSections[idx]);

      if (!changed && !forceEvaluate) return;

      if (changed) {
        observer.disconnect();
        observedSections = nextSections;
        nextSections.forEach((section) => observer.observe(section));
      }

      evaluateCurrentTheme(observedSections);
    };

    syncSections(true);

    const mutationObserver = new MutationObserver(() => {
      syncSections(false);
    });
    if (document.body) {
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-navbar-theme'],
      });
    }

    return () => {
      if (initRaf !== null) window.cancelAnimationFrame(initRaf);
      mutationObserver.disconnect();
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
