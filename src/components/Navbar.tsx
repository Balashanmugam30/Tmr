import React, { Suspense, lazy, useState, useEffect, useRef, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, ArrowUpRight } from 'lucide-react';
import { navigationItems } from '@/data/navigation';
import { megaMenuData } from '@/data/megaMenu';
import { Logo } from './Logo';
import { getIntentPrefetchHandlers } from '@/utils/routePrefetch';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { useNavbarTheme } from '@/context/NavbarThemeContext';

const MegaMenuPanel = lazy(() =>
  import('./MegaMenuPanel').then((m) => ({ default: m.MegaMenuPanel }))
);

export const Navbar: React.FC = () => {
  const { theme } = useNavbarTheme();
  const isLightTheme = theme === 'light';
  const [isVisible, setIsVisible] = useState(true);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [dockRect, setDockRect] = useState<DOMRect | null>(null);

  const lastScrollY = useRef(0);
  const activeTabRef = useRef<string | null>(null);
  const isVisibleRef = useRef(true);
  const location = useLocation();
  const navTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const centerDockRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const mobileToggleBtnRef = useRef<HTMLButtonElement>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const updateDockRect = () => {
    const el = centerDockRef.current;
    if (!el || !isVisibleRef.current) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setDockRect(rect);
    }
  };

  const closeMobileMenu = useCallback((restoreFocus = true) => {
    setIsMobileOpen(false);
    const dialog = drawerRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        mobileToggleBtnRef.current?.focus({ preventScroll: true });
      });
    }
  }, []);

  const openMobileMenu = useCallback(() => {
    setIsMobileOpen(true);
  }, []);

  // Scroll direction observer (rAF-throttled, zero scroll-time layout reads)
  useEffect(() => {
    let scrollRafId: number | null = null;
    let resizeRafId: number | null = null;

    const processScroll = () => {
      scrollRafId = null;
      const currentScrollY = window.scrollY;
      const diff = currentScrollY - lastScrollY.current;

      if (currentScrollY <= 40) {
        if (!isVisibleRef.current) {
          isVisibleRef.current = true;
          setIsVisible(true);
        }
      } else if (diff > 10) {
        if (isVisibleRef.current) {
          isVisibleRef.current = false;
          setIsVisible(false);
        }
        if (activeTabRef.current !== null) {
          activeTabRef.current = null;
          setActiveTab(null);
        }
      } else if (diff < -10) {
        if (!isVisibleRef.current) {
          isVisibleRef.current = true;
          setIsVisible(true);
        }
      }
      lastScrollY.current = currentScrollY;
    };

    const handleScroll = () => {
      if (scrollRafId === null) {
        scrollRafId = window.requestAnimationFrame(processScroll);
      }
    };

    const handleResize = () => {
      if (resizeRafId === null && (activeTabRef.current !== null)) {
        resizeRafId = window.requestAnimationFrame(() => {
          resizeRafId = null;
          updateDockRect();
        });
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
      if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // Desktop breakpoint sync: automatically close mobile drawer when widening to >= 1024px
  useEffect(() => {
    const mqDesktop = window.matchMedia('(min-width: 1024px)');
    const onBreakpoint = () => {
      if (mqDesktop.matches && drawerRef.current?.open) {
        drawerRef.current.close();
        setIsMobileOpen(false);
      } else if (mqDesktop.matches) {
        setIsMobileOpen(false);
      }
    };
    mqDesktop.addEventListener('change', onBreakpoint);
    return () => mqDesktop.removeEventListener('change', onBreakpoint);
  }, []);

  // Synchronize native top-layer modal <dialog> without mutating document.body.style.overflow
  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;

    if (isMobileOpen) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
        drawerCloseBtnRef.current?.focus({ preventScroll: true });
      }
    } else if (dialog.open) {
      dialog.close();
    }

    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [isMobileOpen]);

  // Escape closes desktop mega-menu cleanly (modal drawer Escape is handled natively by <dialog> onCancel)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeTabRef.current) {
        setActiveTab(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (navTimeoutRef.current) {
        clearTimeout(navTimeoutRef.current);
        navTimeoutRef.current = null;
      }
    };
  }, []);

  // Close menus cleanly on route or hash change
  useEffect(() => {
    setActiveTab(null);
    if (drawerRef.current?.open) {
      drawerRef.current.close();
    }
    setIsMobileOpen(false);
  }, [location.pathname, location.search, location.hash]);

  const handleMouseEnterTab = (label: string) => {
    if (navTimeoutRef.current) {
      clearTimeout(navTimeoutRef.current);
      navTimeoutRef.current = null;
    }
    if (!dockRect || dockRect.width === 0) updateDockRect();
    const key = label.trim().toUpperCase();
    setActiveTab(key);
  };

  const handleMouseLeaveNav = () => {
    navTimeoutRef.current = setTimeout(() => {
      setActiveTab(null);
    }, 180);
  };

  const activeConfig = activeTab ? megaMenuData[activeTab] : null;

  return (
    <>
      {/* GLOBAL NAVBAR CONTAINER LAYER */}
      <header
        className={`fixed top-[max(1rem,env(safe-area-inset-top,0px))] md:top-6 left-0 right-0 z-[1000] px-3 sm:px-4 md:px-8 pointer-events-none transition-all duration-300 ${
          isVisible ? 'translate-y-0 opacity-100 scale-100' : '-translate-y-24 opacity-0 scale-95'
        }`}
      >
        <div className="max-w-[1400px] mx-auto flex items-center justify-between relative">

          {/* ZONE 1: BOXY ARCHITECTURAL LOGO LIQUID GLASS CONTAINER */}
          <div className="pointer-events-auto shrink-0 z-[1010]">
            <Logo useGlass={true} />
          </div>

          {/* ZONE 2: CENTER DYNAMIC NAVIGATION DOCK */}
          <div
            ref={centerDockRef}
            onMouseEnter={() => {
              if (navTimeoutRef.current) {
                clearTimeout(navTimeoutRef.current);
                navTimeoutRef.current = null;
              }
              if (!dockRect || dockRect.width === 0) updateDockRect();
            }}
            onMouseLeave={handleMouseLeaveNav}
            className="pointer-events-auto hidden lg:block absolute left-1/2 -translate-x-1/2 top-0 z-[1100]"
          >
            <LiquidGlassSurface
              tint={isLightTheme ? 'rgba(245, 244, 239, 0.72)' : undefined}
              className={`h-[62px] px-3 border ${
                isLightTheme ? 'border-black/15' : 'border-white/20'
              }`}
            >
              <nav className="flex items-center gap-1 font-manrope text-xs font-bold uppercase tracking-wider relative z-10">
                {navigationItems.map((item) => {
                  const itemKey = item.label.trim().toUpperCase();
                  const isActive =
                    location.pathname === item.href ||
                    (item.href !== '/' && location.pathname.startsWith(item.href));
                  const isHovered = activeTab === itemKey;

                  return (
                    <div
                      key={item.label}
                      onMouseEnter={() => handleMouseEnterTab(item.label)}
                      className="relative"
                    >
                      <Link
                        to={item.href}
                        {...getIntentPrefetchHandlers(item.href)}
                        className={`relative px-4 py-2 rounded-full transition-[background-color,box-shadow] duration-150 flex items-center gap-1.5 ${
                          isActive
                            ? `${isLightTheme ? 'text-[#050505]' : 'text-white'} font-extrabold shadow-sm`
                            : isHovered
                            ? `${
                                isLightTheme
                                  ? 'text-[#050505] bg-black/8'
                                  : 'text-white bg-white/10'
                              } font-bold`
                            : isLightTheme
                            ? 'text-[#0A0A0A] hover:text-black hover:bg-black/5'
                            : 'text-white/80 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        {isActive && (
                          <div
                            className={`absolute inset-0 rounded-full overflow-hidden pointer-events-none z-0 ${
                              isLightTheme
                                ? 'bg-black/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                                : 'bg-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]'
                            }`}
                          />
                        )}

                        <span className="relative z-10">{item.label}</span>
                        {isActive && (
                          <span className="relative z-10 w-1.5 h-1.5 rounded-full bg-[#FF4B00] inline-block" />
                        )}
                      </Link>
                    </div>
                  );
                })}
              </nav>
            </LiquidGlassSurface>
          </div>

          {/* ZONE 3: RIGHT CONTACT ACTION CAPSULE */}
          <div className="pointer-events-auto shrink-0 z-[1010] hidden lg:block">
            <Link to="/contact" {...getIntentPrefetchHandlers('/contact')} className="inline-flex">
              <LiquidGlassSurface
                tint={isLightTheme ? 'rgba(245, 244, 239, 0.72)' : undefined}
                className={`h-[62px] px-6 border ${
                  isLightTheme ? 'border-black/15' : 'border-white/20'
                } hover:border-[#FF4B00]/60 transition-colors`}
              >
                <div
                  className={`group inline-flex items-center justify-center gap-2 ${
                    isLightTheme ? 'text-[#0A0A0A]' : 'text-white'
                  } font-manrope font-extrabold text-xs uppercase tracking-widest leading-none relative z-10 my-auto`}
                >
                  <span>CONTACT</span>
                  <ArrowUpRight className="w-4 h-4 text-[#FF4B00] group-hover:translate-x-1 group-hover:-translate-y-0.5 transition-transform shrink-0" />
                </div>
              </LiquidGlassSurface>
            </Link>
          </div>

        </div>
      </header>

      {/* PORTAL-BASED MEGA MENU PANEL */}
      {activeConfig && (
        <Suspense fallback={null}>
          <MegaMenuPanel
            config={activeConfig}
            dockRect={dockRect}
            onMouseEnter={() => {
              if (navTimeoutRef.current) {
                clearTimeout(navTimeoutRef.current);
                navTimeoutRef.current = null;
              }
            }}
            onMouseLeave={handleMouseLeaveNav}
            onNavigate={() => setActiveTab(null)}
          />
        </Suspense>
      )}

      {/* MOBILE TRIGGER BUTTON */}
      <div className="lg:hidden fixed top-[max(1rem,env(safe-area-inset-top,0px))] right-4 z-[1050] pointer-events-auto">
        <button
          ref={mobileToggleBtnRef}
          type="button"
          onClick={() => (isMobileOpen ? closeMobileMenu() : openMobileMenu())}
          className="p-3 bg-[#050505]/75 backdrop-blur-xl border border-white/20 rounded-2xl text-white hover:text-[#FF4B00] transition-colors shadow-[0_8px_30px_rgba(0,0,0,0.25)] min-h-[48px] min-w-[48px] flex items-center justify-center"
          aria-label="Toggle Navigation Menu"
          aria-expanded={isMobileOpen}
          aria-controls="tmr-mobile-navigation-drawer"
        >
          {isMobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* ACCESSIBLE NATIVE TOP-LAYER MODAL MOBILE DRAWER */}
      <dialog
        ref={drawerRef}
        id="tmr-mobile-navigation-drawer"
        data-lenis-prevent
        aria-label="Mobile Navigation Menu"
        onCancel={(e) => {
          e.preventDefault();
          closeMobileMenu(true);
        }}
        onClick={(e) => {
          if (e.target === drawerRef.current) {
            closeMobileMenu(true);
          }
        }}
        className="tmr-mobile-drawer lg:hidden fixed inset-0 w-screen max-w-none h-[100dvh] max-h-none m-0 p-0 bg-[#050505]/85 text-white border-0 backdrop-blur-2xl overflow-y-auto overscroll-contain open:flex flex-col justify-between"
      >
        <div className="pt-[max(1.25rem,env(safe-area-inset-top,0px))] px-6 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] min-h-full flex flex-col justify-between">
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-white/15 pb-4">
              <div onClick={() => closeMobileMenu(false)}>
                <Logo
                  heightClassName="h-9 sm:h-10"
                  imgClassName="w-[130px] sm:w-[140px]"
                  useGlass={false}
                />
              </div>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                onClick={() => closeMobileMenu(true)}
                aria-label="Close Navigation Menu"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white/10 border border-white/20 text-white hover:text-[#FF4B00] flex items-center justify-center transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav aria-label="Mobile sections" className="space-y-2 font-manrope">
              {navigationItems.map((item) => (
                <div key={item.label} className="border-b border-white/10 pb-2">
                  <Link
                    to={item.href}
                    {...getIntentPrefetchHandlers(item.href)}
                    onClick={() => closeMobileMenu(false)}
                    className={`min-h-[36px] text-xl font-extrabold uppercase tracking-wider flex items-center justify-between ${
                      location.pathname === item.href ? 'text-[#FF4B00]' : 'text-white'
                    }`}
                  >
                    <span>{item.label}</span>
                    <ArrowUpRight className="w-5 h-5 text-[#FF4B00]" aria-hidden="true" />
                  </Link>

                  {item.subItems && item.subItems.length > 0 && (
                    <div className="mt-1.5 pl-4 border-l border-white/15 space-y-0.5">
                      {item.subItems.map((sub, sIdx) => (
                        <Link
                          key={sIdx}
                          to={sub.href}
                          {...getIntentPrefetchHandlers(sub.href)}
                          onClick={() => closeMobileMenu(false)}
                          className="min-h-[28px] flex items-center text-xs font-bold uppercase tracking-wider text-white/75 hover:text-[#FF4B00] transition-colors"
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </nav>
          </div>

          <div className="pt-4 border-t border-white/15">
            <Link
              to="/contact"
              {...getIntentPrefetchHandlers('/contact')}
              onClick={() => closeMobileMenu(false)}
              className="flex items-center justify-center gap-2 w-full min-h-[48px] bg-[#C43400] text-white font-manrope font-extrabold text-xs uppercase tracking-widest py-4 rounded-xl shadow-lg hover:bg-white hover:text-black transition-colors"
            >
              <span>CONTACT TMR STUDIO →</span>
            </Link>
          </div>
        </div>
      </dialog>
    </>
  );
};
