import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import {
  getRouteSeoMeta,
  renderHeadJsonLdHtml,
  renderHeadMetaHtml,
  type ProductSeoInput,
} from './src/utils/seoSchemas.ts';

function readJsonIfExists(filePath: string) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

interface RouteHtmlSpec {
  route: string;
  outRelPath: string;
  chunkPrefix: string;
  manifestPrefixes?: string[];
  heroImage?: string;
  heroSizes?: string;
  preloadSerifStyle?: 'italic' | 'normal';
}

const PRIMARY_ROUTE_SPECS: RouteHtmlSpec[] = [
  {
    route: '/services',
    outRelPath: 'services.html',
    chunkPrefix: 'ServicesIndexPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services-hero-gloss.jpg',
    heroSizes: '100vw',
  },
  {
    route: '/services/car-wash-cleaning',
    outRelPath: 'services/car-wash-cleaning.html',
    chunkPrefix: 'CarWashPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/car-wash/car-wash-stitch-01.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/detailing-paint-care',
    outRelPath: 'services/detailing-paint-care.html',
    chunkPrefix: 'DetailingPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/detailing/detail-paint-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/ceramic-coating',
    outRelPath: 'services/ceramic-coating.html',
    chunkPrefix: 'CeramicCoatingPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/ceramic/ceramic-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/ppf-paint-protection',
    outRelPath: 'services/ppf-paint-protection.html',
    chunkPrefix: 'PpfPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/ppf/ppf-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/sun-control-films',
    outRelPath: 'services/sun-control-films.html',
    chunkPrefix: 'SunControlFilmsPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/sun-control/sun-control-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/services/car-accessories',
    outRelPath: 'services/car-accessories.html',
    chunkPrefix: 'CarAccessoriesPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/services/accessories/accessories-hero.jpg',
    heroSizes: '(max-width: 768px) 95vw, 90vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/products',
    outRelPath: 'products.html',
    chunkPrefix: 'ProductsPage-',
    manifestPrefixes: ['productMediaManifest-'],
    heroImage: '/images/products/3m/3m-perfect-it-ex-rubbing-compound.jpg',
    heroSizes: '(max-width: 768px) 192px, 320px',
    preloadSerifStyle: 'italic',
  },
  {
    route: '/gallery',
    outRelPath: 'gallery.html',
    chunkPrefix: 'GalleryPage-',
    heroImage: '/images/gallery/studio/tmr-ai-car-care-facility-overview.jpg',
    heroSizes: '100vw',
    preloadSerifStyle: 'italic',
  },
  {
    route: '/about',
    outRelPath: 'about.html',
    chunkPrefix: 'AboutPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/about/about-hero-static.jpg',
    heroSizes: '100vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/contact',
    outRelPath: 'contact.html',
    chunkPrefix: 'ContactPage-',
    manifestPrefixes: ['mediaCoreManifest-'],
    heroImage: '/images/contact/contact-hero-generated.jpg',
    heroSizes: '(max-width: 1024px) 100vw, 50vw',
    preloadSerifStyle: 'normal',
  },
  {
    route: '/privacy-policy',
    outRelPath: 'privacy-policy.html',
    chunkPrefix: 'PrivacyPolicyPage-',
  },
  {
    route: '/terms',
    outRelPath: 'terms.html',
    chunkPrefix: 'TermsPage-',
  },
  {
    route: '/404',
    outRelPath: '404.html',
    chunkPrefix: 'NotFoundPage-',
  },
];

function buildImagePreloadTag(
  mediaManifest: any,
  imageSrc: string | undefined,
  sizes: string | undefined
): string {
  if (!imageSrc || !mediaManifest?.images?.[imageSrc]?.avif?.length) return '';
  const avifs: Array<{ url: string; w: number }> = mediaManifest.images[imageSrc].avif;
  const srcSet = avifs.map((v) => `${v.url} ${v.w}w`).join(', ');
  const safeSizes = sizes || '100vw';
  return `    <link rel="preload" as="image" type="image/avif" imagesrcset="${srcSet}" imagesizes="${safeSizes}" fetchpriority="high" />`;
}

function safeResolveInside(rootDir: string, reqPath: string): string | null {
  const cleaned = reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(rootDir, cleaned);
  const rootWithSep = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
  if (resolved !== rootDir && !resolved.startsWith(rootWithSep)) {
    return null;
  }
  return resolved;
}

/**
 * Generates clean, static per-route HTML documents in `dist/` with unique SEO metadata,
 * canonical links, Open Graph / Twitter cards, JSON-LD graphs, and isolated route preloads:
 * - `dist/index.html` (`/`)
 * - `dist/services.html`, `dist/services/<slug>.html`
 * - `dist/products.html`, `dist/products/<63 slugs>.html`
 * - `dist/gallery.html`, `dist/about.html`, `dist/contact.html`, `dist/privacy-policy.html`, `dist/terms.html`
 * - `dist/404.html` (`noindex, follow`, served with real HTTP 404 by Vercel & local preview server)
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
      const productsIndex = (readJsonIfExists(path.join(ROOT, 'src/data/productsIndex.json')) ||
        []) as ProductSeoInput[];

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

      const aboutGroup = (fontManifest?.groups?.about || []) as Array<{
        family: string;
        style: string;
        weight?: string;
        url: string;
      }>;
      const syncopateUrl = aboutGroup.find(
        (f) => f.family === 'Syncopate' && String(f.weight || '').includes('700')
      )?.url;

      const toFontPreloads = (serifStyle?: 'italic' | 'normal', extraUrls: string[] = []) => {
        const urls = [...baseFontUrls];
        if (serifStyle === 'italic' && serifItalicUrl) urls.push(serifItalicUrl);
        if (serifStyle === 'normal' && serifNormalUrl) urls.push(serifNormalUrl);
        for (const u of extraUrls) {
          if (u && !urls.includes(u)) urls.push(u);
        }
        return urls
          .map(
            (url) =>
              `    <link rel="preload" as="font" href="${url}" type="font/woff2" crossorigin="anonymous" />`
          )
          .join('\n');
      };

      const preloadMarker =
        '    <!-- SELF-HOSTED CORE FONTS (NO EXTERNAL GOOGLE FONTS WATERFALL) & ROUTE-SPECIFIC PRELOADS INJECTED BY BUILD -->';

      const assetsDir = path.join(outDir, 'assets');
      const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];

      // Ensure Vite's dynamic chunk __vitePreload skips CSS files that were already inlined into
      // the active document's <style data-tmr-inline-css="..."> tags (prevents duplicate 112KB
      // stylesheet fetches and cross-browser preload errors on deferred chunks like HomeBelowFold).
      let patchedPreloadHelperCount = 0;
      const preloadCheckRe =
        /if\s*\(\s*document\.querySelector\(\s*`link\[href="\$\{([a-zA-Z_$][\w$]*)\}"\]\$\{([a-zA-Z_$][\w$]*)\}`\s*\)\s*\)\s*return;/g;
      for (const jsFile of assetFiles) {
        if (!jsFile.endsWith('.js')) continue;
        const jsPath = path.join(assetsDir, jsFile);
        const jsText = fs.readFileSync(jsPath, 'utf8');
        if (!jsText.includes('Unable to preload CSS')) continue;
        const nextJsText = jsText.replace(
          preloadCheckRe,
          (_m, hrefVar: string, relVar: string) =>
            `if(document.querySelector(\`link[href="\${${hrefVar}}"]\${${relVar}}\`)||(${hrefVar}.endsWith(".css")&&document.querySelector(\`style[data-tmr-inline-css="\${${hrefVar}.split("/").pop()}"]\`)))return;`
        );
        if (nextJsText !== jsText) {
          fs.writeFileSync(jsPath, nextJsText, 'utf8');
          patchedPreloadHelperCount++;
        }
      }
      if (patchedPreloadHelperCount === 0) {
        throw new Error(
          '[vite.config] Failed to patch Vite __vitePreload CSS check for inlined stylesheets.'
        );
      }

      const viteManifest = readJsonIfExists(path.join(outDir, '.vite/manifest.json')) as Record<
        string,
        { css?: string[] }
      > | null;

      // Inline main CSS bundle cleanly into static route HTML to eliminate render-blocking CSS round trips
      // (`vercel.json` CSP explicitly permits style-src 'self' 'unsafe-inline')
      let inlinedBaseHtml = baseHtml;
      inlinedBaseHtml = inlinedBaseHtml.replace(
        /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'](\/assets\/[^"']+\.css)["'][^>]*>/gi,
        (fullTag, hrefPath: string) => {
          const cssDiskPath = safeResolveInside(outDir, hrefPath);
          if (cssDiskPath && fs.existsSync(cssDiskPath)) {
            const cssText = fs.readFileSync(cssDiskPath, 'utf8').replace(/<\/style/gi, '<\\/style');
            return `<style data-tmr-inline-css="${path.basename(hrefPath)}">${cssText}</style>`;
          }
          return fullTag;
        }
      );

      const buildPictureHtml = (params: {
        src: string;
        alt: string;
        sizes: string;
        className: string;
        width?: number;
        height?: number;
        ariaHidden?: boolean;
      }): string => {
        const entry = mediaManifest?.images?.[params.src];
        if (!entry) {
          return `<img src="${params.src}" alt="${params.alt.replace(/"/g, '&quot;')}"${params.ariaHidden ? ' aria-hidden="true"' : ''} fetchpriority="high" decoding="sync" class="${params.className}" />`;
        }
        const avifSet = (entry.avif || []).map((v: { url: string; w: number }) => `${v.url} ${v.w}w`).join(', ');
        const webpSet = (entry.webp || []).map((v: { url: string; w: number }) => `${v.url} ${v.w}w`).join(', ');
        const wAttr = params.width ?? entry.width;
        const hAttr = params.height ?? entry.height;
        return `<picture class="contents">${avifSet ? `<source type="image/avif" srcset="${avifSet}" sizes="${params.sizes}" />` : ''}${webpSet ? `<source type="image/webp" srcset="${webpSet}" sizes="${params.sizes}" />` : ''}<img src="${entry.fallback}"${wAttr ? ` width="${wAttr}"` : ''}${hAttr ? ` height="${hAttr}"` : ''} alt="${params.alt.replace(/"/g, '&quot;')}"${params.ariaHidden ? ' aria-hidden="true"' : ''} fetchpriority="high" decoding="sync" class="${params.className}" /></picture>`;
      };

      const renderRouteDocument = (
        routePath: string,
        preloadLines: string[],
        productOverride?: ProductSeoInput,
        rootInnerHtml?: string,
        extraInlineCssFiles: string[] = []
      ): string => {
        const meta = getRouteSeoMeta(routePath, productOverride, productsIndex);
        const headMetaBlock = `    <!-- TMR_ROUTE_HEAD_START -->\n${renderHeadMetaHtml(meta)}\n    <!-- TMR_ROUTE_HEAD_END -->`;
        const schemaJsonLd = renderHeadJsonLdHtml(meta.schemaGraph);
        const schemaBlock = schemaJsonLd
          ? `    <!-- TMR_ROUTE_SCHEMA_START -->\n${schemaJsonLd}\n    <!-- TMR_ROUTE_SCHEMA_END -->`
          : `    <!-- TMR_ROUTE_SCHEMA_START -->\n    <!-- TMR_ROUTE_SCHEMA_END -->`;

        let html = inlinedBaseHtml.replace(
          /    <!-- TMR_ROUTE_HEAD_START -->[\s\S]*?<!-- TMR_ROUTE_HEAD_END -->/,
          headMetaBlock
        );
        html = html.replace(
          /    <!-- TMR_ROUTE_SCHEMA_START -->[\s\S]*?<!-- TMR_ROUTE_SCHEMA_END -->/,
          schemaBlock
        );
        const inlineCssTags = extraInlineCssFiles
          .map((relFile) => {
            const diskFile = safeResolveInside(outDir, relFile);
            if (!diskFile || !fs.existsSync(diskFile)) return '';
            const rawCss = fs.readFileSync(diskFile, 'utf8').replace(/<\/style/gi, '<\\/style');
            return `    <style data-tmr-inline-css="${path.basename(relFile)}">${rawCss}</style>`;
          })
          .filter(Boolean);
        html = html.replace(
          preloadMarker,
          `${preloadMarker}\n${[...preloadLines.filter(Boolean), ...inlineCssTags].join('\n')}`
        );
        if (rootInnerHtml) {
          html = html.replace('<div id="root"></div>', `<div id="root">${rootInnerHtml}</div>`);
        }
        return html;
      };

      const writeRouteFile = (outRelPath: string, html: string) => {
        const targetPath = path.join(outDir, outRelPath);
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, html, 'utf8');
      };

      // Remove legacy _shells or app-shell.html if present from an older uncleaned dist build
      const legacyShellsDir = path.join(outDir, '_shells');
      if (fs.existsSync(legacyShellsDir)) {
        fs.rmSync(legacyShellsDir, { recursive: true, force: true });
      }
      const legacyAppShell = path.join(outDir, 'app-shell.html');
      if (fs.existsSync(legacyAppShell)) {
        fs.rmSync(legacyAppShell, { force: true });
      }

      const staticRootShellByRoute: Record<string, string> = {
        '/services': `<div class="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans"><main class="flex-grow"><section class="relative w-full min-h-svh h-svh flex items-center justify-center text-center overflow-hidden border-b border-[#D8D8D5] bg-[#050505]">${buildPictureHtml({ src: '/images/services-hero-gloss.jpg', alt: '', sizes: '100vw', className: 'absolute inset-0 w-full h-full object-cover block pointer-events-none z-0', ariaHidden: true })}<div class="absolute inset-0 bg-gradient-to-b from-black/50 via-black/20 to-[#050505]/80 pointer-events-none z-[1]"></div><div class="max-w-[1360px] mx-auto px-4 sm:px-8 md:px-16 w-full relative z-10 text-white font-sans flex flex-col items-center justify-center"><div class="max-w-xl mx-auto flex flex-col items-center space-y-6"><h1 class="font-manrope font-extrabold text-6xl sm:text-8xl md:text-[96px] lg:text-[104px] leading-none uppercase tracking-[-0.03em] text-white">SERVICES<span class="sr-only"> — Car Detailing &amp; Protection Services in Tiruppur</span></h1><p class="font-manrope text-base sm:text-lg md:text-xl text-white/85 max-w-lg mx-auto leading-relaxed font-normal">Premium detailing, protection and finishing for your vehicle in Tiruppur.</p></div></div></section></main></div>`,
        '/products': `<div class="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans"><main class="flex-grow"><section class="relative w-full min-h-[100svh] flex flex-col justify-between bg-[#050505] text-[#F5F4EF] overflow-hidden pt-28 pb-12 md:pt-36 md:pb-16 border-b border-white/10"><div class="relative z-10 max-w-[1360px] mx-auto px-5 md:px-16 w-full flex flex-col items-center text-center"><h1 class="flex flex-col items-center leading-[0.95] tracking-tighter mb-5"><span class="font-editorial italic font-normal text-white text-2xl sm:text-4xl md:text-6xl lg:text-[68px] mb-2">3M Car Care &amp; Professional Detailing </span><span class="font-manrope font-extrabold text-2xl sm:text-4xl md:text-6xl lg:text-[72px] uppercase text-[#F5F4EF]">Products in Tiruppur</span></h1><p class="font-manrope text-sm sm:text-base md:text-lg text-[#D8D8D5] max-w-xl leading-relaxed font-normal mb-8">Curated professional 3M automotive-care formulations to clean, correct, and protect — engineered for superior paint correction and long-term surface protection.</p></div><div class="relative z-10 w-full my-auto flex items-center justify-center"><div class="relative w-48 sm:w-60 md:w-72 lg:w-80 h-64 sm:h-80 md:h-96 rounded-2xl sm:rounded-3xl p-5 sm:p-6 flex flex-col justify-between overflow-hidden bg-[#141414] border-2 border-[#FF4B00]/60 shadow-[0_25px_50px_rgba(0,0,0,0.9)]"><div class="flex justify-end items-center text-[10px] font-bold uppercase tracking-widest text-[#FF4B00] z-10"><span aria-hidden="true">TMR VAULT</span></div><div class="relative w-full h-[65%] my-auto flex items-center justify-center">${buildPictureHtml({ src: '/images/products/3m/3m-perfect-it-ex-rubbing-compound.jpg', alt: '3M™ Perfect-It™ EX AC Rubbing Compound', sizes: '(max-width: 768px) 192px, 320px', width: 260, height: 260, className: 'max-h-full w-auto object-contain scale-105 drop-shadow-[0_15px_25px_rgba(0,0,0,0.9)]' })}</div></div></div></section></main></div>`,
        '/gallery': `<div class="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans"><main class="flex-grow"><section class="relative w-full min-h-[100svh] h-[100svh] flex flex-col justify-end overflow-hidden border-b border-white/10 bg-[#050505]"><div class="absolute inset-0 z-0 overflow-hidden pointer-events-none">${buildPictureHtml({ src: '/images/gallery/studio/tmr-ai-car-care-facility-overview.jpg', alt: 'TMR AI Car Care detailing studio facade and vehicle delivery bay in Tiruppur', sizes: '100vw', className: 'w-full h-full object-cover scale-105 brightness-105 contrast-105' })}</div><div class="absolute inset-0 z-10 pointer-events-none bg-gradient-to-t from-[#050505]/95 via-[#050505]/45 to-transparent"></div><div class="relative z-20 max-w-[1360px] w-full mx-auto px-5 md:px-16 pb-16 sm:pb-24 flex flex-col justify-end space-y-6"><h1 class="font-manrope font-extrabold text-3xl sm:text-6xl md:text-7xl lg:text-8xl uppercase tracking-tighter text-white leading-[0.92] drop-shadow-2xl">AUTOMOTIVE <br /><span class="font-editorial italic font-normal text-[#FF4B00] lowercase tracking-normal">in</span> FOCUS.</h1><p class="font-manrope text-base sm:text-lg text-[#D8D8D5] max-w-md border-l pl-4 border-white/20 leading-relaxed font-normal">An authentic visual archive of TMR AI Car Care's professional detailing studio, multi-stage machine polishing, ceramic coating, and wash craftsmanship in Tiruppur, Tamil Nadu.</p></div></section></main></div>`,
        '/about': `<div class="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans"><main class="flex-grow"><section class="relative w-full min-h-[90vh] lg:min-h-screen flex flex-col justify-start pt-28 sm:pt-36 pb-16 px-6 md:px-16 overflow-hidden border-b border-white/10 bg-[#050505] text-white">${buildPictureHtml({ src: '/images/about/about-hero-static.jpg', alt: 'TMR AI Car Care detailing studio in Tiruppur', sizes: '100vw', className: 'absolute inset-0 w-full h-full object-cover object-center pointer-events-none z-0' })}<div class="absolute inset-0 bg-gradient-to-r from-[#050505]/92 via-[#050505]/45 to-transparent z-10 pointer-events-none"></div><div class="relative z-20 max-w-[1360px] w-full mx-auto flex flex-col justify-start pt-4 sm:pt-8"><div class="max-w-xl flex flex-col space-y-5 sm:space-y-6"><h1 class="font-['Syncopate'] font-bold text-3xl sm:text-5xl md:text-[68px] lg:text-[76px] text-white uppercase tracking-[0.14em] leading-[1.05] select-none max-w-xl"><span class="block font-medium tracking-[0.16em] text-white">BUILT </span><span class="block font-bold tracking-[0.12em] text-white">AROUND </span><span class="block font-['Bricolage_Grotesque'] font-extrabold italic text-[#FF4B00] lowercase pr-4">THE craft.</span></h1><p class="font-editorial text-base sm:text-lg text-[#E5E5E0] leading-relaxed max-w-md font-normal pt-1">Care isn't only about the finish. <br class="hidden sm:inline" />It's about the attention that gets you there.</p></div></div></section></main></div>`,
        '/contact': `<div class="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans"><main class="flex-grow"><section class="relative w-full min-h-[85vh] lg:min-h-[90vh] bg-[#F1EEE7] text-[#111111] border-b border-[#D8D8D5] flex items-stretch overflow-hidden"><div class="w-full grid grid-cols-1 lg:grid-cols-12 items-stretch"><div class="lg:col-span-6 flex flex-col justify-between pt-28 sm:pt-36 pb-12 sm:pb-16 px-5 md:px-16 bg-[#F1EEE7]"><h1 class="font-['Instrument_Serif','Editorial_New',serif] font-normal text-3xl sm:text-6xl lg:text-[88px] text-[#0A0A0A] uppercase tracking-tight leading-[0.96] select-none">GET IN <br />TOUCH WITH <br /><span class="font-['Bricolage_Grotesque',serif] font-extrabold italic text-[#9A2800] lowercase pr-4 inline-block">tmr.</span></h1><p class="font-manrope text-sm sm:text-base text-[#3A3837] leading-relaxed max-w-md font-normal border-l-2 border-[#9A2800] pl-4 mt-6">Tell us what your vehicle needs and we'll help you find the right next step.</p></div><div class="lg:col-span-6 relative min-h-[360px] lg:h-full bg-[#0A0A0A] overflow-hidden">${buildPictureHtml({ src: '/images/contact/contact-hero-generated.jpg', alt: 'Professional automotive detailing, vehicle paint care and surface refinement inside studio', sizes: '(max-width: 1024px) 100vw, 50vw', className: 'w-full h-full object-cover object-center' })}</div></div></section></main></div>`,
      };

      // 1. Primary subroutes + 404.html
      for (const spec of PRIMARY_ROUTE_SPECS) {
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

        const extraFonts = spec.route === '/about' && syncopateUrl ? [syncopateUrl] : [];
        const extraCssFiles =
          spec.route === '/about' && viteManifest?.['src/pages/AboutPage.tsx']?.css
            ? viteManifest['src/pages/AboutPage.tsx'].css
            : [];

        const doc = renderRouteDocument(
          spec.route,
          [toFontPreloads(spec.preloadSerifStyle, extraFonts), ...extraTags],
          undefined,
          staticRootShellByRoute[spec.route],
          extraCssFiles
        );
        writeRouteFile(spec.outRelPath, doc);
      }

      // 2. All 63 individual /products/:slug static HTML documents
      const productChunk = assetFiles.find(
        (f) => f.startsWith('ProductDetailPage-') && f.endsWith('.js')
      );
      const productManifestChunk = assetFiles.find(
        (f) => f.startsWith('productMediaManifest-') && f.endsWith('.js')
      );
      for (const prod of productsIndex) {
        const extraTags: string[] = [];
        if (productChunk) {
          extraTags.push(
            `    <link rel="modulepreload" crossorigin href="/assets/${productChunk}" />`
          );
        }
        if (productManifestChunk) {
          extraTags.push(
            `    <link rel="modulepreload" crossorigin href="/assets/${productManifestChunk}" />`
          );
        }
        const imgPreload = buildImagePreloadTag(
          mediaManifest,
          prod.image,
          '(max-width: 1024px) 100vw, 50vw'
        );
        if (imgPreload) extraTags.push(imgPreload);

        const doc = renderRouteDocument(
          `/products/${prod.slug}`,
          [toFontPreloads('italic'), ...extraTags],
          prod
        );
        writeRouteFile(`products/${prod.slug}.html`, doc);
      }

      // 3. Homepage `/` index.html preloads + unified SEO head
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

      const mobAvif = heroManifest?.posters?.['poster-mobile-720']?.avif || '';
      const mobWebp = heroManifest?.posters?.['poster-mobile-720']?.webp || '';
      const d1920Avif = heroManifest?.posters?.['poster-desktop-1920']?.avif || '';
      const d1920Webp = heroManifest?.posters?.['poster-desktop-1920']?.webp || '';
      const d1440Avif = heroManifest?.posters?.['poster-desktop-1440']?.avif || '';
      const d1440Webp = heroManifest?.posters?.['poster-desktop-1440']?.webp || '';
      const homeRootShell = mobAvif
        ? `<div class="min-h-[100svh] flex flex-col bg-tmr-black text-tmr-softblack font-sans"><main class="flex-grow"><div class="w-full bg-tmr-warmwhite"><section class="relative w-full bg-tmr-black z-10 h-[420svh] sm:h-[480svh] md:h-[950vh]"><div class="sticky top-0 left-0 h-[100svh] min-h-[100svh] w-full overflow-hidden flex flex-col justify-between origin-center bg-[#050505]"><picture class="contents pointer-events-none"><source media="(max-width: 767px)" type="image/avif" srcset="${mobAvif}" /><source media="(max-width: 767px)" type="image/webp" srcset="${mobWebp}" /><source media="(min-width: 1600px)" type="image/avif" srcset="${d1920Avif}" /><source media="(min-width: 1600px)" type="image/webp" srcset="${d1920Webp}" /><source type="image/avif" srcset="${d1440Avif}" /><img src="${d1440Webp}" alt="Luxury automotive detailing inside the TMR AI Car Care studio" width="1920" height="1080" fetchpriority="high" decoding="sync" class="hero-stage-media pointer-events-none z-0" /></picture><div class="hero-portrait-feather absolute inset-0 pointer-events-none z-[1]"></div><div class="hidden md:block absolute inset-0 bg-gradient-to-t from-tmr-black/75 via-tmr-black/20 to-tmr-black/35 pointer-events-none z-[1]"></div><div class="relative z-10 w-full flex-1 min-h-0 pointer-events-none"><div class="hero-overlay-panel absolute max-md:left-5 max-md:right-[84px] max-md:bottom-[calc(84px+env(safe-area-inset-bottom,0px))] md:left-[8vw] md:top-[44vh] md:w-[84vw] md:max-w-xl z-20"><h1 class="hero-overlay-title font-intertight font-extrabold text-[clamp(2rem,8.4vw,5.25rem)] text-white uppercase leading-[0.94] tracking-[-0.045em] mb-3 md:mb-4">THE ART OF CAR CARE.</h1><p class="hero-overlay-sub font-editorial text-base sm:text-xl md:text-2xl text-white/85 italic mb-4 md:mb-6 leading-tight">Precision begins with the surface.</p><div><a href="/services" aria-label="EXPLORE SERVICES — TMR AI Car Care detailing services in Tiruppur" class="group inline-flex flex-col gap-1 text-xs font-intertight font-extrabold uppercase tracking-widest text-white py-2 min-h-[44px] justify-center pointer-events-auto"><span class="inline-flex items-center gap-1.5"><span>EXPLORE SERVICES</span><span class="text-[#FF4B00]">↗</span></span><span class="h-[1.5px] w-12 bg-[#FF4B00]"></span></a></div></div></div><div class="relative z-20 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] px-5 sm:px-6 md:px-12 flex items-center justify-between font-intertight pointer-events-none"><div class="flex items-center gap-4"><div class="flex items-center gap-2"><span class="text-[11px] font-bold uppercase tracking-widest text-white/75">SCROLL</span><span class="text-[#FF4B00] text-xs font-bold">↓</span></div><a href="#manifesto" aria-label="SKIP INTRO — jump past hero animation to manifesto" class="min-h-[44px] px-2 -mx-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-white/75 pointer-events-auto"><span>SKIP INTRO</span><span class="text-[#FF4B00]" aria-hidden="true">↓</span></a></div><div class="flex items-center gap-3 text-xs font-bold text-white/70 tracking-widest uppercase"><span class="text-[#FF4B00]">01</span><span class="w-6 h-[1.5px] bg-[#FF4B00]/60 inline-block"></span><span>05</span></div></div></div></section></div></main></div>`
        : undefined;

      const homeHtml = renderRouteDocument(
        '/',
        [toFontPreloads('italic'), ...heroTags],
        undefined,
        homeRootShell
      );
      fs.writeFileSync(indexPath, homeHtml, 'utf8');
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '/';
        const qIdx = rawUrl.indexOf('?');
        const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
        const qs = qIdx >= 0 ? rawUrl.slice(qIdx) : '';

        let pathname: string;
        try {
          pathname = decodeURIComponent(rawPath);
        } catch {
          res.statusCode = 400;
          res.end('Bad Request');
          return;
        }
        if (/[\r\n\0-\x1F\x7F]/.test(pathname)) {
          res.statusCode = 400;
          res.end('Bad Request');
          return;
        }
        pathname = pathname.replace(/^\/+/, '/');

        // Enforce trailingSlash: false & cleanUrls: true redirects matching Vercel production
        if (pathname === '/index.html') {
          res.statusCode = 308;
          res.setHeader('Location', `/${qs}`);
          res.end();
          return;
        }
        if (pathname.length > 1 && pathname.endsWith('/')) {
          res.statusCode = 308;
          res.setHeader('Location', `${pathname.replace(/\/+$/, '') || '/'}${qs}`);
          res.end();
          return;
        }
        if (pathname.endsWith('.html') && !pathname.startsWith('/assets/')) {
          res.statusCode = 308;
          res.setHeader('Location', `${pathname.slice(0, -5) || '/'}${qs}`);
          res.end();
          return;
        }

        if (pathname.startsWith('/api/')) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'API endpoint not found.', path: pathname }));
          return;
        }

        if (pathname === '/') {
          const indexFile = path.join(outDir, 'index.html');
          if (fs.existsSync(indexFile)) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            fs.createReadStream(indexFile).pipe(res);
            return;
          }
          next();
          return;
        }

        // Requests with a file extension (assets, images, xml, txt, woff2, webp, etc.)
        if (/\.([a-z0-9]{1,8})$/i.test(pathname)) {
          const resolvedAsset = safeResolveInside(outDir, pathname);
          if (resolvedAsset && fs.existsSync(resolvedAsset) && fs.statSync(resolvedAsset).isFile()) {
            next();
            return;
          }
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Not Found');
          return;
        }

        // Clean extensionless page routes -> exact static HTML (200) or real HTTP 404
        const htmlCandidate = safeResolveInside(outDir, `${pathname.slice(1)}.html`);
        if (htmlCandidate && fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          fs.createReadStream(htmlCandidate).pipe(res);
          return;
        }

        const notFoundFile = path.join(outDir, '404.html');
        if (fs.existsSync(notFoundFile)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          fs.createReadStream(notFoundFile).pipe(res);
          return;
        }

        res.statusCode = 404;
        res.end('404 Not Found');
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
