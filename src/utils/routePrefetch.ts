import React from 'react';
import { isConstrainedNetwork } from '@/utils/media';

export const routeModules = {
  home: () => import('@/pages/HomePage'),
  services: () => import('@/pages/ServicesIndexPage'),
  carWash: () => import('@/pages/CarWashPage'),
  detailing: () => import('@/pages/DetailingPage'),
  ceramic: () => import('@/pages/CeramicCoatingPage'),
  ppf: () => import('@/pages/PpfPage'),
  sunControl: () => import('@/pages/SunControlFilmsPage'),
  accessories: () => import('@/pages/CarAccessoriesPage'),
  products: () => import('@/pages/ProductsPage'),
  productDetail: () => import('@/pages/ProductDetailPage'),
  gallery: () => import('@/pages/GalleryPage'),
  about: () => import('@/pages/AboutPage'),
  contact: () => import('@/pages/ContactPage'),
  privacy: () => import('@/pages/PrivacyPolicyPage'),
  terms: () => import('@/pages/TermsPage'),
  notFound: () => import('@/pages/NotFoundPage'),
};

const prefetchedKeys = new Set<keyof typeof routeModules>();

export function resolveRouteKey(href: string): keyof typeof routeModules | null {
  const pathOnly = href.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/';
  switch (pathOnly) {
    case '/':
      return 'home';
    case '/services':
      return 'services';
    case '/services/car-wash-cleaning':
      return 'carWash';
    case '/services/detailing-paint-care':
      return 'detailing';
    case '/services/ceramic-coating':
      return 'ceramic';
    case '/services/ppf-paint-protection':
      return 'ppf';
    case '/services/sun-control-films':
      return 'sunControl';
    case '/services/car-accessories':
      return 'accessories';
    case '/products':
      return 'products';
    case '/gallery':
      return 'gallery';
    case '/about':
      return 'about';
    case '/contact':
      return 'contact';
    case '/privacy-policy':
      return 'privacy';
    case '/terms':
      return 'terms';
    default:
      if (pathOnly.startsWith('/products/')) return 'productDetail';
      return null;
  }
}

/**
 * Conservatively preloads only the route JS chunk (never heavy images/videos) on user intent
 * while respecting Save-Data / 2G and avoiding duplicate fetches.
 */
export function prefetchRouteByHref(href?: string): void {
  if (!href || typeof window === 'undefined' || isConstrainedNetwork()) return;
  const key = resolveRouteKey(href);
  if (!key || prefetchedKeys.has(key)) return;
  prefetchedKeys.add(key);
  routeModules[key]().catch(() => {
    prefetchedKeys.delete(key);
  });
}

export function getIntentPrefetchHandlers(href?: string): {
  onMouseEnter?: React.MouseEventHandler;
  onFocus?: React.FocusEventHandler;
  onTouchStart?: React.TouchEventHandler;
} {
  if (!href || href.startsWith('http') || href.startsWith('tel:') || href.startsWith('mailto:')) {
    return {};
  }
  const trigger = () => prefetchRouteByHref(href);
  return {
    onMouseEnter: trigger,
    onFocus: trigger,
    onTouchStart: trigger,
  };
}
