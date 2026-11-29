import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { RootLayout } from '@/layouts/RootLayout';
import { HomePage } from '@/pages/HomePage';

const ServicesIndexPage = lazy(() =>
  import('@/pages/ServicesIndexPage').then((m) => ({ default: m.ServicesIndexPage }))
);
const CarWashPage = lazy(() =>
  import('@/pages/CarWashPage').then((m) => ({ default: m.CarWashPage }))
);
const DetailingPage = lazy(() =>
  import('@/pages/DetailingPage').then((m) => ({ default: m.DetailingPage }))
);
const CeramicCoatingPage = lazy(() =>
  import('@/pages/CeramicCoatingPage').then((m) => ({ default: m.CeramicCoatingPage }))
);
const PpfPage = lazy(() =>
  import('@/pages/PpfPage').then((m) => ({ default: m.PpfPage }))
);
const SunControlFilmsPage = lazy(() =>
  import('@/pages/SunControlFilmsPage').then((m) => ({ default: m.SunControlFilmsPage }))
);
const CarAccessoriesPage = lazy(() =>
  import('@/pages/CarAccessoriesPage').then((m) => ({ default: m.CarAccessoriesPage }))
);
const ProductsPage = lazy(() =>
  import('@/pages/ProductsPage').then((m) => ({ default: m.ProductsPage }))
);
const ProductDetailPage = lazy(() =>
  import('@/pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
);
const GalleryPage = lazy(() =>
  import('@/pages/GalleryPage').then((m) => ({ default: m.GalleryPage }))
);
const AboutPage = lazy(() =>
  import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage }))
);
const ContactPage = lazy(() =>
  import('@/pages/ContactPage').then((m) => ({ default: m.ContactPage }))
);
const PrivacyPolicyPage = lazy(() =>
  import('@/pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }))
);
const TermsPage = lazy(() =>
  import('@/pages/TermsPage').then((m) => ({ default: m.TermsPage }))
);
const NotFoundPage = lazy(() =>
  import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

export const App: React.FC = () => {
  return (
    <Router>
      <Suspense fallback={<div className="min-h-screen bg-[#050505]" />}>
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
      </Suspense>
    </Router>
  );
};

export default App;
