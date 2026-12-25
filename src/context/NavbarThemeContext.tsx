import React, { createContext, useContext, useState, useLayoutEffect } from 'react';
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

const surfaceSelector = 'section, [data-navbar-theme], footer';

function getSurfaceTheme(surface: Element, fallback: NavbarTheme): NavbarTheme {
  for (let el: Element | null = surface; el && el.tagName !== 'MAIN'; el = el.parentElement) {
    const theme = el.getAttribute('data-navbar-theme');
    if (theme === 'light' || theme === 'dark') return theme;

    // Existing unmarked sections alternate between cream and charcoal. Only
    // sample computed style when a boundary crosses the dock, never per scroll.
    const rgb = getComputedStyle(el).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    if (rgb) return Number(rgb[1]) + Number(rgb[2]) + Number(rgb[3]) >= 384 ? 'light' : 'dark';
  }
  return fallback;
}

export const NavbarThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const defaultTheme = getDefaultThemeForPath(pathname);
  const [theme, setTheme] = useState<NavbarTheme>(defaultTheme);

  useLayoutEffect(() => {
    setTheme(defaultTheme);
    const main = document.getElementById('main-content');
    if (!main) return;

    const surfaces = new Set<Element>();
    const visible = new Set<Element>();
    const syncTheme = () => {
      // A pinned section can still intersect while the next one covers it.
      let front: Element | undefined;
      for (const el of visible) {
        if (!front || front.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) front = el;
      }
      setTheme(front ? getSurfaceTheme(front, defaultTheme) : defaultTheme);
    };

    let observer: IntersectionObserver;
    const observeDock = () => {
      observer?.disconnect();
      visible.clear();
      // A narrow horizontal band through the centre of the fixed navigation.
      const y = window.innerWidth >= 768 ? 55 : 40;
      const bottom = Math.max(0, window.innerHeight - y - 2);
      observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting && surfaces.has(target)) visible.add(target);
          else visible.delete(target);
        }
        syncTheme();
      }, { rootMargin: '-' + y + 'px 0px -' + bottom + 'px 0px' });
      surfaces.forEach(el => observer.observe(el));
    };

    const syncSections = () => {
      const next = new Set(document.querySelectorAll(surfaceSelector));
      for (const el of surfaces) {
        if (!next.has(el)) {
          observer.unobserve(el);
          surfaces.delete(el);
          visible.delete(el);
        }
      }
      for (const el of next) {
        if (!surfaces.has(el)) {
          surfaces.add(el);
          observer.observe(el);
        }
      }
      syncTheme();
    };

    observeDock();
    syncSections();
    const mutations = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes' ||
            [...record.addedNodes, ...record.removedNodes].some(node =>
              node instanceof Element && (node.matches(surfaceSelector) || node.querySelector(surfaceSelector))
            )) {
          syncSections();
          return;
        }
      }
    });
    mutations.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-navbar-theme'] });
    window.addEventListener('resize', observeDock);
    return () => {
      window.removeEventListener('resize', observeDock);
      mutations.disconnect();
      observer.disconnect();
    };
  }, [pathname, defaultTheme]);

  return (
    <NavbarThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </NavbarThemeContext.Provider>
  );
};

export const useNavbarTheme = () => useContext(NavbarThemeContext);
