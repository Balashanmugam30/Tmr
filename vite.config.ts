import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

function readJsonIfExists(filePath: string) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

interface RouteShellSpec {
  route: string;
  shellFile: string;
  chunkPrefix: string;
  manifestPrefixes?: string[];
  heroImage?: string;
  heroSizes?: string;
  preloadSerifStyle?: 'italic' | 'normal';
}

const ROUTE_SHELL_SPECS: RouteShellSpec[] = [
  {
    route: '/services',
    shellFile: 'services.html',
    chunkPrefix: 'ServicesIndexPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services-hero-gloss.jpg',
    heroSizes: '100vw',
  },
  {
    route: '/services/car-wash-cleaning',
    shellFile: 'services-car-wash.html',
    chunkPrefix: 'CarWashPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/car-wash/car-wash-stitch-01.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/detailing-paint-care',
    shellFile: 'services-detailing.html',
    chunkPrefix: 'DetailingPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/detailing/detail-paint-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/ceramic-coating',
    shellFile: 'services-ceramic.html',
    chunkPrefix: 'CeramicCoatingPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/ceramic/ceramic-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/ppf-paint-protection',
    shellFile: 'services-ppf.html',
    chunkPrefix: 'PpfPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/ppf/ppf-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/sun-control-films',
    shellFile: 'services-sun-control.html',
    chunkPrefix: 'SunControlFilmsPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/sun-control/sun-control-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/car-accessories',
    shellFile: 'services-accessories.html',
    chunkPrefix: 'CarAccessoriesPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/accessories/accessories-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/products',
    shellFile: 'products.html',
    chunkPrefix: 'ProductsPage-',
    manifestPrefixes: ['productMediaManifest-'],
    heroImage: '/images/products/3m/3m-perfect-it-ex-rubbing-compound.jpg',
    heroSizes: '(max-width: 768px) 192px, 320px',
    preloadSerifStyle: 'italic',
  },
  {
    route: '/gallery',
    shellFile: 'gallery.html',
    chunkPrefix: 'GalleryPage-',
    heroImage: '/images/gallery/studio/tmr-ai-car-care-facility-overview.jpg',
    heroSizes: '100vw',
    preloadSerifStyle: 'italic',
  },
  {
    route: '/about',
    shellFile: 'about.html',
    chunkPrefix: 'AboutPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/about/about-hero-static.jpg',
    heroSizes: '100vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/contact',
    shellFile: 'contact.html',
    chunkPrefix: 'ContactPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/contact/contact-hero-generated.jpg',
    heroSizes: '(max-width: 1024px) 100vw, 50vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/privacy-policy',
    shellFile: 'privacy.html',
    chunkPrefix: 'PrivacyPolicyPage-',
  },
  {
    route: '/terms',
    shellFile: 'terms.html',
    chunkPrefix: 'TermsPage-',
  },
];

const PRODUCT_DETAIL_SHELL_SPEC: RouteShellSpec = {
  route: '/products/:slug',
  shellFile: 'product-detail.html',
  chunkPrefix: 'ProductDetailPage-',
  manifestPrefixes: ['productMediaManifest-'],
};

function buildImagePreloadTag(mediaManifest: any, imageSrc: string | undefined, sizes: string | undefined): string {
  if (!imageSrc || !mediaManifest?.images?.[imageSrc]?.avif?.length) return '';
  const avifs: Array<{ url: string; w: number }> = mediaManifest.images[imageSrc].avif;
  const srcSet = avifs.map((v) => `${v.url} ${v.w}w`).join(', ');
  const safeSizes = sizes || '100vw';
  return `    <link rel="preload" as="image" type="image/avif" imagesrcset="${srcSet}" imagesizes="${safeSizes}" fetchpriority="high" />`;
}

/**
 * Generates route-isolated HTML shells after build:
 * - `dist/index.html` (`/` only): injects core fonts, responsive Hero AVIF poster preloads, and `HomePage-*.js`.
 * - `dist/_shells/*.html` (primary subroutes): injects ONLY that subroute's fonts, route JS modulepreload,
 *   and responsive AVIF hero preload — eliminating 3-hop Slow-4G waterfalls with ZERO Home hero leaks.
 * - `dist/app-shell.html` (generic subroute/404 fallback): core fonts only, zero Home hero leaks.
 */
function tmrRouteHtmlPlugin(): Plugin {
  const ROOT = __dirname;
  let outDir = path.resolve(ROOT, 'dist');

  return {
    name: 'tmr-route-html-plugin',
    configResolved(config) {
      outDir = path.resolve(ROOT, config.build.outDir || 'dist');
    },
    closeBundle() {
      const indexPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) return;

      const baseHtml = fs.readFileSync(indexPath, 'utf8');
      const fontManifest = readJsonIfExists(path.join(ROOT, 'src/data/fontManifest.json'));
      const heroManifest = readJsonIfExists(path.join(ROOT, 'src/data/heroMediaManifest.json'));
      const mediaManifest = readJsonIfExists(path.join(ROOT, 'src/data/mediaManifest.json'));

      const coreGroup = (fontManifest?.groups?.core || []) as Array<{
        family: string;
        style: string;
        url: string;
      }>;
      const baseFontUrls = [
        ...new Set<string>(
          coreGroup
            .filter((f) => f.family === 'Manrope' || f.family === 'Inter Tight')
            .map((f) => f.url)
        ),
      ];
      const serifItalicUrl = coreGroup.find(
        (f) => f.family === 'Instrument Serif' && f.style === 'italic'
      )?.url;
      const serifNormalUrl = coreGroup.find(
        (f) => f.family === 'Instrument Serif' && f.style === 'normal'
      )?.url;

      const toFontPreloads = (serifStyle?: 'italic' | 'normal') => {
        const urls = [...baseFontUrls];
        if (serifStyle === 'italic' && serifItalicUrl) urls.push(serifItalicUrl);
        if (serifStyle === 'normal' && serifNormalUrl) urls.push(serifNormalUrl);
        return urls
          .map(
            (url) =>
              `    <link rel="preload" as="font" href="${url}" type="font/woff2" crossorigin="anonymous" />`
          )
          .join('\n');
      };

      const marker =
        '    <!-- SELF-HOSTED CORE FONTS (NO EXTERNAL GOOGLE FONTS WATERFALL) & ROUTE-SPECIFIC PRELOADS INJECTED BY BUILD -->';

      // Generic non-home fallback shell: zero Home hero poster preloads, zero HomePage JS modulepreload
      const appShellHtml = baseHtml.replace(marker, `${marker}\n${toFontPreloads()}`);
      fs.writeFileSync(path.join(outDir, 'app-shell.html'), appShellHtml);

      const assetsDir = path.join(outDir, 'assets');
      const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];

      // Per-route isolated HTML shells under dist/_shells/
      const shellsDir = path.join(outDir, '_shells');
      fs.mkdirSync(shellsDir, { recursive: true });
      for (const spec of [...ROUTE_SHELL_SPECS, PRODUCT_DETAIL_SHELL_SPEC]) {
        const extraTags: string[] = [];
        const routeChunk = assetFiles.find((f) => f.startsWith(spec.chunkPrefix) && f.endsWith('.js'));
        if (routeChunk) {
          extraTags.push(`    <link rel="modulepreload" crossorigin href="/assets/${routeChunk}" />`);
        }
        for (const pfx of spec.manifestPrefixes || []) {
          const mfChunk = assetFiles.find((f) => f.startsWith(pfx) && f.endsWith('.js'));
          if (mfChunk) {
            extraTags.push(`    <link rel="modulepreload" crossorigin href="/assets/${mfChunk}" />`);
          }
        }
        const imgPreload = buildImagePreloadTag(mediaManifest, spec.heroImage, spec.heroSizes);
        if (imgPreload) extraTags.push(imgPreload);

        const shellContent = baseHtml.replace(
          marker,
          `${marker}\n${[toFontPreloads(spec.preloadSerifStyle), ...extraTags].filter(Boolean).join('\n')}`
        );
        fs.writeFileSync(path.join(shellsDir, spec.shellFile), shellContent);
      }

      // Homepage `/` index.html preloads
      const homeChunk = assetFiles.find((f) => /^HomePage-.*\.js$/.test(f));
      const heroTags: string[] = [];
      if (heroManifest?.posters) {
        const mobAvif = heroManifest.posters['poster-mobile-720']?.avif;
        const d1440Avif = heroManifest.posters['poster-desktop-1440']?.avif;
        const d1920Avif = heroManifest.posters['poster-desktop-1920']?.avif;
        if (mobAvif) {
          heroTags.push(
            `    <link rel="preload" as="image" type="image/avif" href="${mobAvif}" media="(max-width: 767px)" fetchpriority="high" />`
          );
        }
        if (d1440Avif) {
          heroTags.push(
            `    <link rel="preload" as="image" type="image/avif" href="${d1440Avif}" media="(min-width: 768px) and (max-width: 1599px)" fetchpriority="high" />`
          );
        }
        if (d1920Avif) {
          heroTags.push(
            `    <link rel="preload" as="image" type="image/avif" href="${d1920Avif}" media="(min-width: 1600px)" fetchpriority="high" />`
          );
        }
      }
      if (homeChunk) {
        heroTags.push(`    <link rel="modulepreload" crossorigin href="/assets/${homeChunk}" />`);
      }

      const homeHtml = baseHtml.replace(
        marker,
        `${marker}\n${[toFontPreloads('italic'), ...heroTags].filter(Boolean).join('\n')}`
      );
      fs.writeFileSync(indexPath, homeHtml);
    },
    configurePreviewServer(server) {
      const exactShellMap = new Map(
        ROUTE_SHELL_SPECS.map((s) => [s.route, path.join(outDir, '_shells', s.shellFile)])
      );
      const productDetailShell = path.join(outDir, '_shells', PRODUCT_DETAIL_SHELL_SPEC.shellFile);
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url || '/').split('?')[0].replace(/\/+$/, '') || '/';
        if (
          rawUrl === '/' ||
          rawUrl.startsWith('/assets/') ||
          rawUrl.startsWith('/opt/') ||
          rawUrl.startsWith('/_shells/') ||
          rawUrl.startsWith('/hero-sequence') ||
          rawUrl.startsWith('/hero-atlas') ||
          rawUrl.startsWith('/images/') ||
          rawUrl.startsWith('/videos/') ||
          rawUrl.startsWith('/api/') ||
          /\.[a-z0-9]+$/i.test(rawUrl)
        ) {
          next();
          return;
        }
        const matchedShell =
          exactShellMap.get(rawUrl) ||
          (/^\/products\/[^/]+$/.test(rawUrl) ? productDetailShell : path.join(outDir, 'app-shell.html'));
        const finalPath = fs.existsSync(matchedShell) ? matchedShell : path.join(outDir, 'app-shell.html');
        if (fs.existsSync(finalPath)) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          fs.createReadStream(finalPath).pipe(res);
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tmrRouteHtmlPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'gsap-vendor': ['gsap'],
          'icons-vendor': ['lucide-react'],
        },
      },
    },
  },
});
