import React, { lazy } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { RootLayout } from '@/layouts/RootLayout';
import { routeModules } from '@/utils/routePrefetch';
import { useChunkRetryToken } from '@/components/ChunkErrorBoundary';

const lazyRouteCache = new Map<string, React.LazyExoticComponent<React.ComponentType>>();

function getRetryableLazyComponent(
  routeId: string,
  loader: () => Promise<{ default: React.ComponentType }>,
  retryToken: number
): React.LazyExoticComponent<React.ComponentType> {
  if (retryToken > 0) {
    lazyRouteCache.delete(`${routeId}:${retryToken - 1}`);
  }
  const cacheKey = `${routeId}:${retryToken}`;
  let cached = lazyRouteCache.get(cacheKey);
  if (!cached) {
    cached = lazy(loader);
    lazyRouteCache.set(cacheKey, cached);
  }
  return cached;
}

function createRetryableRoute(
  routeId: string,
  loader: () => Promise<{ default: React.ComponentType }>
): React.FC {
  return function RetryableLazyRoute() {
    const retryToken = useChunkRetryToken();
    const Component = getRetryableLazyComponent(routeId, loader, retryToken);
    return <Component />;
  };
}

const HomePage = createRetryableRoute('home', () => routeModules.home().then((m) => ({ default: m.HomePage })));
const ServicesIndexPage = createRetryableRoute('services', () => routeModules.services().then((m) => ({ default: m.ServicesIndexPage })));
const CarWashPage = createRetryableRoute('carWash', () => routeModules.carWash().then((m) => ({ default: m.CarWashPage })));
const DetailingPage = createRetryableRoute('detailing', () => routeModules.detailing().then((m) => ({ default: m.DetailingPage })));
const CeramicCoatingPage = createRetryableRoute('ceramic', () => routeModules.ceramic().then((m) => ({ default: m.CeramicCoatingPage })));
const PpfPage = createRetryableRoute('ppf', () => routeModules.ppf().then((m) => ({ default: m.PpfPage })));
const SunControlFilmsPage = createRetryableRoute('sunControl', () => routeModules.sunControl().then((m) => ({ default: m.SunControlFilmsPage })));
const CarAccessoriesPage = createRetryableRoute('accessories', () => routeModules.accessories().then((m) => ({ default: m.CarAccessoriesPage })));
const ProductsPage = createRetryableRoute('products', () => routeModules.products().then((m) => ({ default: m.ProductsPage })));
const ProductDetailPage = createRetryableRoute('productDetail', () => routeModules.productDetail().then((m) => ({ default: m.ProductDetailPage })));
const GalleryPage = createRetryableRoute('gallery', () => routeModules.gallery().then((m) => ({ default: m.GalleryPage })));
const AboutPage = createRetryableRoute('about', () => routeModules.about().then((m) => ({ default: m.AboutPage })));
const ContactPage = createRetryableRoute('contact', () => routeModules.contact().then((m) => ({ default: m.ContactPage })));
const PrivacyPolicyPage = createRetryableRoute('privacy', () => routeModules.privacy().then((m) => ({ default: m.PrivacyPolicyPage })));
const TermsPage = createRetryableRoute('terms', () => routeModules.terms().then((m) => ({ default: m.TermsPage })));
const NotFoundPage = createRetryableRoute('notFound', () => routeModules.notFound().then((m) => ({ default: m.NotFoundPage })));

export const App: React.FC = () => {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<RootLayout />}>
          <Route index element={<HomePage />} />
          <Route path="services" element={<ServicesIndexPage />} />
          <Route path="services/car-wash-cleaning" element={<CarWashPage />} />
          <Route path="services/detailing-paint-care" element={<DetailingPage />} />
          <Route path="services/ceramic-coating" element={<CeramicCoatingPage />} />
          <Route path="services/ppf-paint-protection" element={<PpfPage />} />
          <Route path="services/sun-control-films" element={<SunControlFilmsPage />} />
          <Route path="services/car-accessories" element={<CarAccessoriesPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="products/:slug" element={<ProductDetailPage />} />
          <Route path="gallery" element={<GalleryPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="privacy-policy" element={<PrivacyPolicyPage />} />
          <Route path="terms" element={<TermsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Router>
  );
};

export default App;
