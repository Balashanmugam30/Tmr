import React, { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { useLenis } from '@/layouts/RootLayout';

const STORAGE_KEY = 'tmr_scroll_positions_v1';
const scrollPositionMap = new Map<string, number>();

function getHistoryEntryKey(location: ReturnType<typeof useLocation>): string {
  return location.key && location.key !== 'default'
    ? location.key
    : `${location.pathname}${location.search}`;
}

function readStoredScrollMap(): Record<string, number> {
  const out: Record<string, number> = Object.create(null);
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          out[k] = v;
        }
      }
    }
  } catch {
    // ignore invalid JSON / private mode failures
  }
  return out;
}

function persistScrollPosition(entryKey: string, y: number): void {
  const safeY = Number.isFinite(y) && y >= 0 ? y : 0;
  scrollPositionMap.set(entryKey, safeY);
  try {
    const stored = readStoredScrollMap();
    stored[entryKey] = safeY;
    const keys = Object.keys(stored);
    if (keys.length > 40) {
      delete stored[keys[0]];
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // ignore storage quota / private mode failures
  }
}

function readSavedScrollPosition(entryKey: string): number | null {
  if (scrollPositionMap.has(entryKey)) {
    return scrollPositionMap.get(entryKey) ?? null;
  }
  const stored = readStoredScrollMap();
  return Object.prototype.hasOwnProperty.call(stored, entryKey) && typeof stored[entryKey] === 'number'
    ? stored[entryKey]
    : null;
}

/**
 * Centralized navigation scroll coordinator integrating native scroll and Lenis:
 * - Saves per-history-key scroll offsets continuously while scrolling.
 * - Restores prior scroll positions accurately on POP (Back/Forward), waiting across lazy Suspense mounts.
 * - Resolves hash anchors (`#manifesto`, `#flagship-studio`, `#process-theatre`, `#studio-archive`, etc.) safely.
 * - Resets to top on fresh PUSH pathname changes without clobbering same-page search filter updates.
 */
export const ScrollManager: React.FC = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const { lenis } = useLenis();
  const lenisRef = useRef(lenis);
  lenisRef.current = lenis;

  const entryKey = getHistoryEntryKey(location);
  const currentKeyRef = useRef(entryKey);
  currentKeyRef.current = entryKey;
  const settledKeyRef = useRef(entryKey);
  const isApplyingRef = useRef(false);
  const restorePendingRef = useRef(false);
  const prevPathRef = useRef<string | null>(null);

  const safeDecodeHash = (hashStr: string): string | null => {
    try {
      return decodeURIComponent(hashStr.slice(1));
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }

    let rafSave = 0;
    const saveNow = () => {
      rafSave = 0;
      if (isApplyingRef.current || restorePendingRef.current) return;
      if (currentKeyRef.current !== settledKeyRef.current) return;
      persistScrollPosition(currentKeyRef.current, Math.round(window.scrollY));
    };
    const onScroll = () => {
      if (isApplyingRef.current || restorePendingRef.current) return;
      if (currentKeyRef.current !== settledKeyRef.current) return;
      if (!rafSave) {
        rafSave = window.requestAnimationFrame(saveNow);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    const onHashChange = () => {
      if (!window.location.hash) return;
      const targetId = safeDecodeHash(window.location.hash);
      if (!targetId) return;
      const el = document.getElementById(targetId);
      if (el) {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (lenisRef.current && !reduced) {
          (lenisRef.current as unknown as { resize?: () => void }).resize?.();
          lenisRef.current.scrollTo(el, { force: true });
        } else {
          el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        }
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      if (rafSave) window.cancelAnimationFrame(rafSave);
      if (!isApplyingRef.current && !restorePendingRef.current && currentKeyRef.current === settledKeyRef.current) {
        persistScrollPosition(currentKeyRef.current, Math.round(window.scrollY));
      }
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const prevPath = prevPathRef.current;
    prevPathRef.current = location.pathname;
    const isInitialMount = prevPath === null;
    const navEntry =
      typeof performance !== 'undefined'
        ? (performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined)
        : undefined;
    const isBrowserBackForward = navEntry?.type === 'back_forward';
    const canRestorePop = navigationType === 'POP' && (!isInitialMount || isBrowserBackForward);

    let cancelled = false;
    let observer: MutationObserver | null = null;
    let timeoutId = 0;
    let rafId = 0;
    let restorePending = false;

    const applyScrollImmediate = (y: number) => {
      isApplyingRef.current = true;
      restorePending = false;
      restorePendingRef.current = false;
      settledKeyRef.current = entryKey;
      window.scrollTo({ top: y, behavior: 'auto' });
      if (lenisRef.current) {
        (lenisRef.current as unknown as { resize?: () => void }).resize?.();
        lenisRef.current.scrollTo(y, { immediate: true, force: true });
      }
      persistScrollPosition(entryKey, Math.round(y));
      window.requestAnimationFrame(() => {
        isApplyingRef.current = false;
      });
    };

    const scrollToElement = (el: HTMLElement) => {
      isApplyingRef.current = true;
      restorePending = false;
      restorePendingRef.current = false;
      settledKeyRef.current = entryKey;
      const behavior: ScrollBehavior = prefersReduced ? 'auto' : 'smooth';
      if (lenisRef.current && !prefersReduced) {
        (lenisRef.current as unknown as { resize?: () => void }).resize?.();
        lenisRef.current.scrollTo(el, { force: true });
      } else {
        el.scrollIntoView({ behavior, block: 'start' });
      }
      window.requestAnimationFrame(() => {
        isApplyingRef.current = false;
      });
    };

    const cleanupObservers = () => {
      cancelled = true;
      restorePending = false;
      restorePendingRef.current = false;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (timeoutId) window.clearTimeout(timeoutId);
      if (rafId) window.cancelAnimationFrame(rafId);
    };

    if (location.hash) {
      let targetId: string | null = null;
      try {
        targetId = decodeURIComponent(location.hash.slice(1));
      } catch {
        return cleanupObservers;
      }
      const tryHashScroll = () => {
        if (cancelled) return true;
        const el = targetId ? document.getElementById(targetId) : null;
        if (el) {
          scrollToElement(el);
          cleanupObservers();
          return true;
        }
        return false;
      };

      if (!tryHashScroll()) {
        observer = new MutationObserver(() => {
          if (rafId) return;
          rafId = window.requestAnimationFrame(() => {
            rafId = 0;
            tryHashScroll();
          });
        });
        observer.observe(document.body, { childList: true, subtree: true });
        timeoutId = window.setTimeout(cleanupObservers, 1500);
      }
      return cleanupObservers;
    }

    if (canRestorePop) {
      const savedY = readSavedScrollPosition(entryKey);
      if (savedY !== null && savedY > 0) {
        restorePending = true;
        restorePendingRef.current = true;
        const tryRestore = () => {
          if (cancelled || !restorePending) return true;
          const maxReachable = document.documentElement.scrollHeight - window.innerHeight;
          if (maxReachable >= savedY - 24) {
            applyScrollImmediate(savedY);
            cleanupObservers();
            return true;
          }
          return false;
        };

        if (!tryRestore()) {
          observer = new MutationObserver(() => {
            if (rafId) return;
            rafId = window.requestAnimationFrame(() => {
              rafId = 0;
              tryRestore();
            });
          });
          observer.observe(document.body, { childList: true, subtree: true });
          timeoutId = window.setTimeout(() => {
            if (!cancelled && restorePending) {
              applyScrollImmediate(savedY);
              cleanupObservers();
            }
          }, 950);
        }
        return cleanupObservers;
      }
    }

    // On a fresh full-document navigation/reload (not browser back/forward), clear stale saved
    // scroll state and counteract any pre-hydration browser scroll restoration without forced work at y=0.
    const isSamePathSearchChange = prevPath === location.pathname && Boolean(location.search);
    settledKeyRef.current = entryKey;
    if (isInitialMount) {
      if (navEntry?.type === 'reload' && window.scrollY !== 0) {
        applyScrollImmediate(0);
      } else {
        persistScrollPosition(entryKey, Math.round(window.scrollY));
      }
    } else if (!isSamePathSearchChange) {
      rafId = window.requestAnimationFrame(() => {
        if (!cancelled) applyScrollImmediate(0);
      });
    }

    return cleanupObservers;
  }, [entryKey, location.pathname, location.search, location.hash, navigationType]);

  return null;
};
