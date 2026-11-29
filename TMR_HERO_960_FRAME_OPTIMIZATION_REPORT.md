# TMR AI Car Care — 960-Frame Hero Optimization & Full Production Deployment Report

**Repository:** `Balashanmugam30/Tmr` (`main`)  
**Production URL:** `https://tmraicarcare.com/`  
**Date:** 2026-11-29  

---

## 1. Executive Summary & Root-Cause Diagnosis

The live homepage hero (`src/sections/home/ScrollyHero.tsx`) originally suffered from severe scroll freezing, delayed input response, high CPU main-thread blocking, and mobile frame starvation across all 960 WebP frames (`public/hero-sequence/frame-0001.webp` .. `frame-0960.webp`):

1. **Lenis Scroll Gate & Backpressure Locking (`src/layouts/RootLayout.tsx`)**: `Lenis` used a `virtualScroll` hook that called `e.preventDefault()`, froze downward/upward accumulation via `forwardActive`/`reverseActive` gates, and clamped `targetScroll` via `maxScrollY`/`minScrollY` backpressure. Fast `10,000 px` wheel bursts on desktop were clamped at `scrollY = 289 px` (`frame 74`).
2. **Sequential ±1 Frame Playback Queue**: `ScrollyHero.tsx` restricted playback to adjacent `±1` steps per rAF tick behind a catch-up state machine instead of direct position-based frame mapping, causing `PageDown` jumps (`scrollY = 1,574 px`) to stall `-371` frames behind at `frame 32`.
3. **Eager Heavy Payloads on Cold Boot**: `FinalCtaSection.tsx` mounted and called `.play()` on `/videos/cta/cta-cinematic.mp4` (`~19 MB`) immediately, competing with Google Fonts and hero frames, while the entire application was shipped in an unsplit `~956 KB` JS bundle behind a blocking `480 ms` dark curtain in `PageTransition.tsx` and a `z-50` black splash in `ScrollyHero.tsx`.
4. **Per-Scroll Layout Reflows & Continuous Paint Storms**: `Navbar.tsx` (`getBoundingClientRect()` inside `scroll`), `NavbarThemeContext.tsx` (`querySelectorAll` + `getBoundingClientRect()` on every scroll event), SVG `feDisplacementMap` backdrop filter in `LiquidGlassSurface.tsx`, and animated `box-shadow` keyframes in `FloatingWhatsApp.tsx` caused `213 ms` desktop / `2,770 ms` mobile `ForcedReflow` and `194` long tasks on throttled mobile.
5. **Alignment Mathematics**: The hero `<section>` is `h-[600vh]` and `ManifestoSection` overlaps via `-mt-[100vh]`. `ManifestoSection` enters the viewport bottom at `400vh / 500vh = 0.80` (`3,600 px` at `900 px` viewport height). Setting `SEQUENCE_END = 0.80` completes frame `959` cleanly as the next section enters.

---

## 2. Preservation of All 960 Original Frames & Responsive Derivative Strategy

- **100% Original Sequence Intact**: All 960 files in `public/hero-sequence/frame-0001.webp` .. `frame-0960.webp` (`150.22 MiB` / `157,517,158 bytes`, `1920x1080`) remain completely unmodified. No video conversion, frame deletion, or AI regeneration was performed.
- **Responsive Mobile Derivatives (`public/hero-sequence-mobile/`)**:
  - Generated strictly 1:1 from the 960 original frames using FFmpeg `lanczos` downscale to `960x540` (`libwebp`, `-q:v 78 -preset picture`), reducing total mobile payload from **`150.22 MiB` to `54.62 MiB` (`-63.6%`)** and per-frame pixel surface by **75%** (`2,073,600 px` -> `518,400 px`) while preserving crisp metallic flake and specular studio lighting clarity.
  - Desktop/tablet (`>= 768px`, `saveData = false`) continues to use the original `1920x1080` frames in `/hero-sequence/`. Mobile (`< 768px` or `Save-Data: on`) automatically selects `/hero-sequence-mobile/`.

### Mobile Derivative A/B Benchmark (`390x844`, `4x` CPU + Slow 4G `1.6 Mbps`, 10 Touch Swipes)

| Metric | Live Baseline (`tmraicarcare.com`) | Code Rebuild (`1920x1080` origs) | Code Rebuild + `960x540` Mobile Derivatives |
|---|---:|---:|---:|
| Touch Scroll `rAF` Avg FPS | `7.5 FPS` | `14.1 FPS` | **`52.3 FPS`** (`+597%`) |
| Main-Thread Long Tasks (>50ms) | `194` | `154` (`1,169.4 ms` decode) | **`3`** (`97.4 ms` decode) |
| Frame Stalls (>50ms / >100ms) | Max `2,150 ms` | `234 / 80` | **`4 / 2`** |
| Settled `targetFrame` vs `displayedFrame` | Lagging / gated | `663` vs `528` (settled late) | **`663` vs `663` (`lag: 0`)** |

---

## 3. Rebuilt Non-Blocking Hero Architecture (`ScrollyHero.tsx` & `RootLayout.tsx`)

1. **Unconstrained Scroll Authority (`RootLayout.tsx`)**: Removed `heroGateRef`, `setHeroGateActive`, `setHeroReverseGateActive`, `setHeroBackpressure`, and `virtualScroll` blocking. Lenis synchronizes smoothly with `ScrollTrigger.update` and automatically disables under `prefers-reduced-motion: reduce`.
2. **Direct Position-to-Frame Mapping (`ScrollyHero.tsx`)**: Computes `heroProgress = clamp((scrollY - containerTop) / (totalScrollSpan * 0.80), 0, 1)` -> `targetFrame = Math.round(heroProgress * 959)`. If cached, `targetFrame` draws immediately on `<canvas>`. During async fetch/decode on sudden jumps, `findNearestReadyFrame` renders the closest already-decoded frame immediately until exact `targetFrame` resolves.
3. **Priority Scheduler & Stale Fetch Cancellation**: Fetches prioritize `P0` exact target -> `P1` immediate directional runway (`1..4`) -> `P2` reverse buffer (`1..4`) -> `P3/P4` extended window -> delayed (`1600 ms`) `P5` sparse keyframes on fast connections. `abortStaleFetches` aborts any in-flight HTTP request `> 24` frames away from `targetFrame` on every scroll target change.
4. **Off-Main-Thread Decoding & Bounded LRU Cache**: Uses `fetch()` -> `blob()` -> `createImageBitmap()` (with `HTMLImageElement` + `img.decode()` fallback). Evicts farthest stale frames cleanly (`queueMicrotask` `bitmap.close()`), never disposing `displayedFrame`, `targetFrame`, `0`, or `959`. Capacity/DPR/concurrency adapt automatically (`112` frames desktop `>=8GB` / `72` standard / `44` mobile `<=1.25 DPR` / `36` slow network).
5. **Zero Scroll Reflows & On-Demand rAF**: Layout dimensions (`containerTop`, `totalScrollSpan`, canvas pixel dimensions) are measured solely inside `ResizeObserver` and `resize` listeners. Idle CPU usage drops to zero when `displayedFrame === targetFrame`.
6. **Instant First Paint & Accessibility**: Replaced the `z-50` black splash with a non-blocking responsive `<picture>` (`fetchPriority="high"`, preloaded in `index.html`), fixed `prefers-reduced-motion: reduce` to show static frame `0` with smooth native scroll, and updated hero CTA `aria-label` strings to preserve visible link text (`EXPLORE SERVICES`, `BOOK YOUR DETAIL`).

---

## 4. Sitewide Performance, Security, Accessibility & SEO Fixes

- **Bundle Splitting & Dependencies (`vite.config.ts`, `src/App.tsx`, `package.json`)**: Uninstalled unused `three` & `@types/three`; converted all 16 non-home routes to `React.lazy()` + `manualChunks` (`react-vendor`, `motion-vendor`, `icons-vendor`). Monolithic `956.45 KB` chunk split down to `179.16 KB` (`56.02 KB` gzip) app entry (`8.0s–8.3s` build, zero chunk warnings).
- **Render Blocking & Route Transition (`index.html`, `src/components/PageTransition.tsx`)**: Removed `scroll-smooth` conflict with Lenis, removed unused `Shrikhand` font, added responsive `<link rel="preload" as="image" fetchpriority="high">` for hero frame 1, and replaced the `480 ms` full-screen `#090909` blocker in `PageTransition` with a non-blocking compositor `scaleX` top hairline indicator (skipping initial mount).
- **Navigation & Floating UI (`Navbar.tsx`, `NavbarThemeContext.tsx`, `LiquidGlassSurface.tsx`, `FloatingWhatsApp.tsx`, `Logo.tsx`)**: Replaced per-scroll `getBoundingClientRect()` loops with `IntersectionObserver` + `rAF`-throttled scroll checks; removed expensive SVG `feDisplacementMap` backdrop filter and redundant nested `backdrop-blur-md`; replaced animated `box-shadow` in `FloatingWhatsApp` with compositor-only motion wrapped in `@media (prefers-reduced-motion: no-preference)`; added `aria-expanded` on mobile menu trigger and accurate `width={144} height={48}` on `Logo.tsx`.
- **Offscreen Media & WebGL Fixes (`FinalCtaSection.tsx`, `GalleryRevealItem.tsx`, `PpfInteractiveSurface.tsx`, `ServicesLiquidHeroCanvas.tsx`, `ServiceIndexStage.tsx`, `StudioProcessTimeline.tsx`, `ProductsPage.tsx`)**:
  - Deferred `FinalCtaSection` (`19 MB` CTA video) via `IntersectionObserver` (`rootMargin: '400px 0px'`).
  - Paused idle `rAF` loops when pointer motion settles in WebGL canvases, added GPU resource disposal (`deleteTexture`/`deleteBuffer`/`deleteShader`/`deleteProgram`), fixed `ServiceIndexStage` recreating WebGL per hover (`[]` deps) and added lazy per-row `<video>` loading, added instant fallback `<img>` behind `ServicesLiquidHeroCanvas`, and paused `ProductsPage` marquee rAF when offscreen or under reduced motion.
  - Fixed `H1 -> H2` hierarchy & `<h1>` word spacing (`ProductsPage`, `AboutPage`, `CarWashPage`), `loading="lazy"` + explicit dimensions on gallery/product/timeline images.
- **Accessibility, Routing & SEO (`ProcessTheatreSection.tsx`, `ContactPage.tsx`, `ProductDetailPage.tsx`, `NotFoundPage.tsx`, service pages)**:
  - Converted clickable `<div>` steps in `ProcessTheatreSection` to semantic `<button type="button">` elements, darkened pastel accent colors from `#FF4B00` to `#B83200` on light surfaces (`>= 4.5:1`), and removed conflicting `max-h-[420px]`.
  - Added explicit `id`/`htmlFor`/`autoComplete` attributes to all 5 `ContactPage` form fields.
  - Replaced all 18 internal `<a href="/services/...">` tags with React Router `<Link>`, fixed `faq-[#duration]`/`faq-[#ceramic]` IDs, fixed `CarWashPage` canonical cleanup bug, removed canonical tag from `NotFoundPage`, and returned `<NotFoundPage />` on unknown `/products/:slug`.
- **API Hardening & HTTP Headers (`api/contact.ts`, `vercel.json`)**:
  - Fixed boolean logic bug in `service` allowlist (`!allowedServices.includes(trimmedService)`), added `escapeHtml()` for email templates, stripped `CR/LF` in `subject`, pruned expired rate-limit keys, and masked upstream Resend errors behind generic `502` response.
  - Added immutable caching for `/hero-sequence/(.*)`, `/hero-sequence-mobile/(.*)`, `/assets/(.*)`, SWR caching for `/images/(.*)` & `/videos/(.*)`, plus security headers (`CSP`, `HSTS`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`).

---

## 5. Verified Local Benchmark & E2E Results (Post Final Edit)

- **Checks Passed:** `npx tsc --noEmit`, `npm run build` (`8.29s`), `4/4` `api/contact.ts` security & validation unit tests, `17/17` routes audited with `0` console/page errors, `0` failed requests (`>=400`), `0` horizontal overflow across `1920x1080`, `1366x768`, `768x1024`, `390x844`.
- **Desktop (`1440x900`) Before -> After (Local Production Preview):**
  - Cold Load LCP: `2,012 ms` (`CLS: 0.00176`, `videoReqsAtBoot: 0`)
  - Slow Scroll (`40px` x `40`): `46.4 FPS` (`213 ms` ForcedReflow) -> **`60.0 FPS`** (`p95: 16.7 ms`, `layoutMs: 0.68 ms`, `0` long tasks, `frameLag: 0`, `wheelPrevented: 0`)
  - Fast `10,000 px` Fling: Clamped at `289 px` / `frame 74` -> **`57.1 FPS`**, reached **`scrollY: 10,000 px`** & **`frame 959`**, `0` long tasks, `abortedCount: 146`
  - Keyboard `PageDown` x 2: Stalled `-371` frames behind at `frame 32` -> **`scrollY: 1,574 px`**, **`frame 419` (`lag: 0`)**
  - Multi-Cycle Hero Scrub (x3): **`57.6 FPS`**, **`JSHeapUsedMB: 9.54 MB`**, cache capped cleanly at `112`
- **Mobile (`390x844`, `4x` CPU + Slow 4G `1.6 Mbps`) Before -> After:**
  - Cold LCP: `10,212 ms` (`2,770 ms` ForcedReflow) -> **`2,540 ms`** (`-75.1%`, `CLS: 0`, `usingMobileFrames: true`)
  - Touch Scroll: `7.5 FPS` (`194` long tasks) -> **`52.3 FPS`** (`3` long tasks, `decodeMs: 97.36 ms`, `frameLag: 0`)
- **`prefers-reduced-motion: reduce`:** Hero renders static frame `0`, `Lenis` disabled (`hasLenis: false`), wheel scrolls freely (`scrollY: 1200`).

---

## 6. Live Production Deployment & Post-Deploy Verification (`https://tmraicarcare.com/`)

- **GitHub Commit Deployed:** `901a1e7` (`Balashanmugam30/Tmr`, branch `main`)
- **Vercel Deployment ID:** `dpl_CYq8TEhnGxpGwzyfU1f3WVQMjh9Y` (`https://tmraicarcare-8j9rkkaxs-balashanmugam-ss-projects-171c4097.vercel.app`)
- **Production Aliases:** `https://tmraicarcare.com`, `https://www.tmraicarcare.com`, `https://tmraicarcare.vercel.app`
- **Live Bundle Verified:** `/assets/index-CEwHWQU7.js` (`200 OK`, `Cache-Control: public, max-age=31536000, immutable`)

### Live Header & Endpoint Checks (`200 OK`)

- `/`: `CSP`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `/hero-sequence/frame-0001.webp`: `200`, `public, max-age=31536000, immutable`
- `/hero-sequence-mobile/frame-0001.webp`: `200`, `public, max-age=31536000, immutable`
- `/images/protection/protection-hero.webp`: `200`, `public, max-age=86400, stale-while-revalidate=604800`
- `/robots.txt` & `/sitemap.xml`: `200 OK`

### Live Site Browser Benchmark (`https://tmraicarcare.com/`)

- **Desktop (`1440x900`):**
  - Cold Load LCP: **`2,000 ms`** (`CLS: 0.00195`, `videoReqsAtBoot: 0`)
  - Slow Scroll (`40px` x 40): **`59.8 FPS`**, `0` stalls >50ms, `layoutMs: 1.17 ms`, `0` long tasks, `frameLag: 0`, `wheelPrevented: 0`
  - Fast `10,000 px` Fling: **`54.9 FPS`**, reached **`scrollY: 10,000 px`**, **`displayedFrame: 959` (`lag: 0`)**, `abortedCount: 231`, `0` long tasks
  - Keyboard `PageDown` x 2: **`scrollY: 1,574 px`**, **`displayedFrame: 419` (`lag: 0`)**
  - Multi-Cycle Hero Scrub (x3): **`59.5 FPS`**, `0` long tasks, **`JSHeapUsedMB: 9.54 MB`**
- **Mobile (`390x844`, `4x` CPU + Slow 4G `1.6 Mbps`):**
  - Cold Load LCP: `10,212 ms` -> **`2,924 ms`** (`-71.4%`, `CLS: 0.00519`, `usingMobileFrames: true`)
  - Touch Scroll (10 swipes): `7.5 FPS` (`194` long tasks, `2,770 ms` ForcedReflow) -> **`53.1 FPS`** (`+608%`), **`1` long task** (`105.4 ms`), **`layoutMs: 12.65 ms`** (`-99.5%`), **`decodeMs: 79.25 ms`**, `0` stalls >100ms, `JSHeapUsedMB: 9.54 MB`
- **All 17 Live Routes Verified:** `0` console/CSP errors, `0` uncaught page errors, `0` HTTP `>=400` responses, `0` horizontal overflow (`1920x1080`, `1366x768`, `768x1024`, `390x844`), `404` & invalid product slugs render `NotFoundPage` with `noindex, follow` and no canonical link.

