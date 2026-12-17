# TMR AI Car Care — Phase 2 Media Optimization, Loading & Navigation Engineering Report

**Project:** TMR AI Car Care (`https://tmraicarcare.com/`)  
**Repository:** `Balashanmugam30/Tmr`  
**Phase 2 Branch:** `perf/phase-2-media-navigation`  
**Verified Application Commit SHA:** `8a68c880978a9ef7fc46b80c6f1809d5d28a39f7` *(with doc/report artifacts & test-retry metadata synced in HEAD)*  
**Verified Vercel Preview Deployment:** `dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN` (`https://tmraicarcare-h9c2lblv5-balashanmugam-ss-projects-171c4097.vercel.app`, Branch Alias: `https://tmraicarcare-git-perf-c8dc59-balashanmugam-ss-projects-171c4097.vercel.app`)  
**Phase 1 Reference Baseline:** `perf/phase-1-mobile-rendering` @ `f7b5aefc3a072189432e0aed7fe7b96b2d436d7a`  
**Production Baseline (Untouched):** `main` @ `ea3da97c4090b30df73587542c78d6c20066560a` (Vercel Deployment `dpl_45udTmD49jASCFVMd79wSvjraFJq`)

---

## A. Executive summary

Phase 2 overhauled media delivery, route-level bundle & HTML shell isolation, self-hosted font architecture, persistent SPA navigation & POP scroll restoration, WebGL/canvas idle lifecycle efficiency, hero mount layout scheduling, and supply-chain security for TMR AI Car Care while preserving all `1,920` original hero frames (`960` desktop + `960` mobile) bit-for-bit unmodified and keeping production (`main` @ `ea3da97c`) and Vercel Deployment Protection (`ssoProtection.enabled: true`) completely untouched.

Key outcomes measured locally and on live Vercel Preview (`dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN`):
- **Massive Non-Hero Media Weight Reduction:** Transcoded all `139` referenced static images (`95.67 MiB` original, including `31` extension-mismatched PNG-in-`.jpg`/`.webp` payloads) into multi-width responsive AVIF (`6.58 MiB` at max width, `2.18 MiB` at minimum width) and WebP (`8.44 MiB` max width) under hashed immutable `/opt/images/` URLs, plus transcoded all `10` auto-playing videos (`51.30 MiB` original) into `faststart`, audio-stripped desktop (`16.85 MiB`) and mobile (`7.53 MiB`) MP4s alongside AVIF/WebP posters (`<picture>` fallback when reduced motion is enabled).
  - Desktop cold route weight dropped **`95.0%`** on `/services` (`14,557.9 KB -> 721.6 KB`), **`98.2%`** on `/gallery` (`19,024.8 KB -> 336.1 KB`), **`95.3%`** on `/products` (`7,901.4 KB -> 368.1 KB`), **`92.2%`** on `/services/car-wash-cleaning` (`11,546.3 KB -> 903.8 KB`), **`84.7%`** on `/about`, and **`85.5%`** on `/contact`.
- **Two-Stage Hero Boot & LCP Breakthrough:** Added sized AVIF/WebP hero posters (`poster-mobile-720` `32.2 KB` AVIF; `poster-desktop-1440` `116.1 KB` AVIF; `poster-desktop-1920` `175.1 KB` AVIF), a `48,108`-byte `16`-frame `hero-bootstrap-atlas-16.95725636.webp` (`47.0 KiB`) for immediate Slow-4G scrubbing before background upgrade to `hero-fallback-atlas-60.5b9b8359.webp` (`309.1 KiB`), deferred pre-commit `ResizeObserver` DOM reads past Frame 1 paint, and switched the initial hero LCP `<img>` to `decoding="sync"`.
  - Chrome DevTools `Mobile Slow 4G + 4x CPU` (`ignoreCache: true`) cold LCP dropped from `9,239 ms` (`Render delay: 6,425 ms`) to **`4,259 ms`** (`TTFB: 567 ms`, `Load duration: 1,970 ms`, `Render delay: 1,655 ms`, `CLS: 0.00`), while `ForcedReflow` total time plunged **`90.4%`** (`1,606 ms -> 154 ms`).
  - Playwright `Mobile Slow 4G + 4x CPU` cold hero scrubbing improved from Phase 1 preview's `880.4 ms` median max hold (`4,524.3 ms` high-res max hold, `maxDisplayedJump: 671`, `5.26` unique fps) to **`168.6 ms`** median max hold (**`-80.8%` vs. Phase 1**, **`-90.9%` vs. production baseline `1,862.4 ms`**), `2,006.3 ms` high-res max hold, `maxDisplayedJump: 64`, **`60.0` browser rAF fps**, **`11.28` unique source fps**, and `allConverged: true` (`3/3`).
- **Zero External Font/Map Waterfalls & Route HTML Isolation:** Replaced external Google Fonts stylesheets (`11` external font requests on `/about`) with self-hosted `.woff2` subsets (`309,516` bytes unique across `/opt/fonts/`), gated Google Maps `<iframe>` loading on `/contact` behind `IntersectionObserver` + click facade (`8 -> 0` cold external requests), and generated `14` per-route isolated HTML shells (`dist/_shells/*.html` wired in both `vite.config.ts` and `vercel.json` with `trailingSlash: false`) so all sub-routes incur `0` homepage hero preloads/leaks and `0` unused media manifests.
- **Persistent Shell, Bundle Splitting, Scroll Restoration & Error Recovery:** Split `63` product detail records into individual lazy JSON chunks (`2.23–3.51 kB` each), dynamically imported `lenis` (`19.87 kB` / `5.74 kB` gzip) so `gsap-vendor` dropped to `70.46 kB` (`27.81 kB` gzip), batched `ScrollManager` POP restoration (`1604 -> 1604` exact pixel restore vs. `750 -> 0` failure at baseline) with `rAF`-throttled `MutationObserver` and hash scrolling, added hover/focus intent route prefetching ([src/utils/routePrefetch.ts](src/utils/routePrefetch.ts)), and wired clean cache-clearing retry (`getRetryableLazyComponent` + `ChunkRetryContext`) inside [ChunkErrorBoundary.tsx](src/components/ChunkErrorBoundary.tsx).
- **Zero Known Vulnerabilities & Hardened CSP:** Upgraded `vite` `6.4.3 -> 6.4.6` (`npm audit --omit=dev` & full `npm audit`: **`0` vulnerabilities**), tightened `vercel.json` CSP (`img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https://va.vercel-scripts.com https://vitals.vercel-insights.com;`), hardened `/api/contact` IP header/body handling, and enforced RFC DNS + CLI deployment metadata isolation inside [tests/lib/previewAuth.mjs](tests/lib/previewAuth.mjs).

---

## B. Asset optimization & route splitting summary

### 1. Media & asset inventory (`reports/phase2/asset-inventory.json`, `mediaManifest.json`, `heroMediaManifest.json`, `fontManifest.json`)

| Asset Class | Baseline (`ea3da97c`) | Phase 2 Optimized Output (`8a68c880`) | Outcome / Verification |
|---|---|---|---|
| **Original Hero Desktop & Mobile Frames** | `1,920` WebP files (`157.5 MB` + `57.3 MB`) | **Untouched (`0` diff vs `ea3da97c`)** | Preserved 100% bit-for-bit across `public/hero-sequence/` & `public/hero-sequence-mobile/`. |
| **Hero Initial Poster (`<picture>`)** | Unsized raw `frame-0001.webp` | `/opt/hero/poster-mobile-720.929d19a7.avif` (`32,232 B`), `poster-desktop-1440.64e9c3b9.avif` (`116,149 B`), `poster-desktop-1920.9b34b658.avif` (`175,082 B`) + WebP fallbacks | Responsive `media` preloads in `/` shell; `width=1920 height=1080`, `fetchPriority="high"`, `decoding="sync"`. |
| **Hero Fallback Atlases** | 60-frame `hero-fallback-atlas-60` (`316,494 B`) only | Stage-1 **16-frame `hero-bootstrap-atlas-16.95725636.webp` (`48,108 B`)** + background Stage-2 upgrade to `hero-fallback-atlas-60.5b9b8359.webp` (`316,494 B`) | Eliminates initial Slow-4G scrub stall (`maxHold 880.4 -> 168.6 ms`); Slow-4G skips heavy 309 KiB upgrade automatically. |
| **Non-Hero Static Images (`139` used)** | `95.67 MiB` (`145` scanned = `96.0 MiB`, `31` extension mismatches, `4` unreferenced) | **`6.58 MiB`** (max-width AVIF) / **`2.18 MiB`** (min-width AVIF) / **`8.44 MiB`** (max-width WebP) under `/opt/images/` | Responsive multi-width `AVIF -> WebP` `<picture>` via `ResponsivePicture`; explicit `width`/`height` everywhere; **`0` broken images** across Chromium/WebKit. |
| **Studio & Service Videos (`10` files)** | `51.30 MiB` (`cta-cinematic.mp4` `19.45 MB`) | **`16.85 MiB` Desktop MP4** / **`7.53 MiB` Mobile MP4** (`faststart`, stripped audio) + AVIF/WebP posters (`cta` desktop `1.51 MB`, mobile `425.9 KB`) | Viewport-gated via `LazyVideo`; `prefers-reduced-motion: reduce` streams `0` MP4 bytes and renders sized poster. |
| **Web Fonts** | External Google Fonts CSS + CDN `.woff2` (`4–11` external reqs/route) | **`309,516 B` total** self-hosted `/opt/fonts/*.woff2` (`4` core + per-route `about` & `bricolage` CSS splits) | **`0` Google Font requests** on every route; removed unused `Syncopate 400` (`32.3 KB`) & `Plus Jakarta Sans italic` (`12.6 KB`). |
| **Route HTML Shells & Catalog Data** | Single `dist/index.html` preloading hero + importing full `products.ts` | **`14` isolated shells (`dist/_shells/*.html`)** + `productsIndex.json` + **`63` individual `/details/*.json` chunks (`2.23–3.51 kB`)** | **`0` hero leaks** on all `16` public non-home routes + `404`; `trailingSlash: false` + rewrites active in [vercel.json](vercel.json). |

### 2. Core Vite production chunks (`vite v6.4.6`, `1,744` modules, built in `13.85s`)

- `dist/assets/react-vendor-XlCWxtd-.js`: `182.06 kB` (`60.03 kB` gzip)
- `dist/assets/index-D27pvZ2D.css`: `110.88 kB` (`16.74 kB` gzip) | `AboutPage-BbIOgSEX.css`: `1.00 kB` (`0.31 kB` gzip)
- `dist/assets/HomePage-C8xlSqVj.js`: `110.28 kB` (`30.28 kB` gzip)
- `dist/assets/index-BbtJkfNd.js`: `109.93 kB` (`38.91 kB` gzip)
- `dist/assets/gsap-vendor-CzGW6FVa.js`: `70.46 kB` (`27.81 kB` gzip) *(reduced from `90.37 kB` by dynamically importing `lenis`)*
- `dist/assets/lenis-8HJNiqEX.js`: `19.87 kB` (`5.74 kB` gzip)
- Route chunks: `PrivacyPolicyPage` (`15.81 kB`), `TermsPage` (`16.09 kB`), `ProductDetailPage` (`19.06 kB`), `ServicesIndexPage` (`46.27 kB`), `ProductsPage` (`43.73 kB`), `GalleryPage` (`68.73 kB`), per-product detail JSON (`2.23–3.51 kB`), `mediaCoreManifest` (`40.87 kB`), `productMediaManifest` (`82.80 kB`).

---

## C. Before-and-after performance (`ea3da97c` vs. Local Build vs. Live Preview `8a68c880`)

### 1. Cold Route Loading, Transfer Weight & Navigation (`reports/phase2/baseline-routes.json`, `local-routes.json`, `preview-routes.json`)

*Note: All cold measurements disable browser HTTP cache (`Network.setCacheDisabled: true`). Baseline was measured against production `ea3da97c` (`local vite preview` at `~4 ms` TTFB), so preview `TTFB` includes real WAN latency (`48–189 ms`).*

| Route / Metric (`1440×900` Desktop Cold) | Production Baseline (`ea3da97c`) Transfer / LCP / CLS / Ext | Local `vite preview` (`8a68c880`) Transfer / LCP / CLS / Ext | Live Vercel Preview (`dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN`) Transfer / LCP / CLS / TBT |
|---|---|---|---|
| `/` | `4,734.4 KB` / `1,008 ms` / `0.0017` / `Ext: 4` | `4,494.1 KB` / `496 ms` / `0.0000` / `Ext: 0` | `4,501.1 KB` / **`912 ms`** / **`0.0000`** / `120 ms` (`Ext: 0`) |
| `/services` | `14,557.9 KB` / `596 ms` / `0.0041` / `Hero: 1` | **`722.8 KB`** / `316 ms` / `0.0000` / `Hero: 0` | **`721.6 KB` (`-95.0%`)** / `772 ms` / **`0.0000`** / `113 ms` (`Hero: 0`) |
| `/services/car-wash-cleaning` | `11,546.3 KB` / `616 ms` / `0.0272` / `Ext: 5` | **`904.8 KB`** / `288 ms` / `0.0001` / `Ext: 0` | **`903.8 KB` (`-92.2%`)** / `720 ms` / `0.0001` / `2 ms` (`Ext: 0`) |
| `/products` | `7,901.4 KB` / `652 ms` / `0.0230` / `Ext: 4` | **`368.8 KB`** / `444 ms` / `0.0000` / `Ext: 0` | **`368.1 KB` (`-95.3%`)** / `844 ms` / **`0.0000`** / `0 ms` (`Ext: 0`) |
| `/products/3m-perfect-it-ex-ac-rubbing-compound` | `854.7 KB` / `452 ms` / `0.0017` / `TBT: 42` | **`313.1 KB`** / `276 ms` / `0.0000` / `TBT: 0` | **`312.4 KB` (`-63.5%`)** / `604 ms` / **`0.0000`** / **`0 ms`** (`Ext: 0`) |
| `/gallery` | `19,024.8 KB` / `588 ms` / `0.0024` / `Ext: 4` | **`337.1 KB`** / `352 ms` / `0.0000` / `Ext: 0` | **`336.1 KB` (`-98.2%`)** / `900 ms` / **`0.0000`** / `29 ms` (`Ext: 0`) |
| `/about` | `3,958.0 KB` / `724 ms` / `0.0017` / `Fonts: 11` | **`606.3 KB`** / `468 ms` / `0.0004` / `Fonts: 0` | **`604.7 KB` (`-84.7%`)** / `1,156 ms` / `0.0001` / `212 ms` (`Fonts: 0`) |
| `/contact` | `2,762.3 KB` / `516 ms` / `0.0070` / `Ext: 8` | **`402.8 KB`** / `288 ms` / `0.0000` / `Ext: 0` | **`401.6 KB` (`-85.5%`)** / `756 ms` / **`0.0000`** / `28 ms` (`Ext: 0`) |
| `/privacy-policy` | `615.1 KB` / `496 ms` / `0.0008` / `TBT: 10` | **`236.2 KB`** / `292 ms` / `0.0000` / `TBT: 0` | **`235.2 KB` (`-61.8%`)** / `584 ms` / **`0.0000`** / **`0 ms`** (`Ext: 0`) |
| `/terms` | `614.9 KB` / `500 ms` / `0.0012` / `TBT: 36` | **`236.0 KB`** / `260 ms` / `0.0000` / `TBT: 0` | **`234.9 KB` (`-61.8%`)** / `592 ms` / **`0.0000`** / **`0 ms`** (`Ext: 0`) |

**Mobile Slow 4G (`390×844x2`, `4x` CPU, CDP `Slow 4G`) & Soft Navigation Highlights:**
- **Mobile Slow-4G Cold (Live Preview `dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN`):** `CLS = 0.0000` on all `10/10` routes (vs. `0.0559` `/contact`, `0.0359` `/products`, `0.0321` `/terms`, `0.0138` `/gallery` at baseline); `/products` LCP dropped **`38.8%`** (`4,112 -> 2,516 ms`, TBT `1,553 -> 138 ms`); `/contact` TBT dropped **`95.7%`** (`1,092 -> 47 ms`, LCP `3,060 -> 2,660 ms`); `/` transfer weight dropped **`57.7%`** (`766.1 -> 324.0 KB`, TBT `1,058 -> 527 ms`); `/privacy-policy` & `/terms` achieved `LCP 2,108 / 2,072 ms` with `TBT 25 / 0 ms`.
- **SPA Navigation & Scroll Restoration:** Permanent header & footer DOM nodes stayed mounted (`headerSameNode: true`, `footerSameNode: true`); soft transitions measured `478 ms` (`/` -> `/services`) and `405 ms` (`/services` -> `/products`) on preview (`258 ms / 312 ms` local); POP back navigation restored `/products` scroll position **to the exact pixel (`1604 -> 1604`, `backScrollRestoredWithin40Px: true`)**, compared to `750 -> 0` failure at baseline.

### 2. Hero Rendering & Animation Telemetry (`reports/phase1/preview-summary.json` vs. `reports/phase2/local-hero-candidate.json` & `preview-hero.json`)

| Metric (3-rep Median unless noted) | Phase 1 Preview (`f7b5aef` / `4a42400f`) | Phase 2 Local (`8a68c880`) | Phase 2 Live Preview (`dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN`) |
|---|---|---|---|
| **Desktop Cold — LCP / TTFB** | `876 ms` / `67 ms` | **`524 ms`** / `5 ms` | `1,032 ms` (`[1032, 1072, 944]`) / `52 ms` |
| **Desktop Cold Fast-Fwd — rAF / Unique FPS** | `60.0` / `21.94 fps` | `60.0` / **`28.91 fps`** (`p95: 30.95`) | `60.0` / `9.26 fps` (`p95: 22.69`, WAN burst timing) |
| **Desktop Cold Fast-Fwd — `P95` / `MaxHold`** | `67.2` / `500.9 ms` (`max: 533.2`) | **`63.6` / `82.6 ms`** (`max: 99.3`) | `150.0` / **`283.8 ms`** (`max: 499.8`, `-43%` p50) |
| **Desktop Cold Fast-Rev — Unique FPS / `P95` / `MaxHold`** | `25.40 fps` / `99.7` / `182.0 ms` | **`30.65 fps` / `65.1` / `99.8 ms`** | **`23.66 fps` / `82.3` / `211.1 ms`** (`allConverged: true`) |
| **Desktop Warm — LCP / Fast-Fwd Unique FPS** | — / `23.59 fps` | `340 ms` / `30.42 fps` (`85.6 ms` max) | **`392 ms`** / **`24.54 fps`** (`280.6 ms` max, `CLS: 0`) |
| **Desktop Extended (`slowForward` / `stopAndResume` / `bursts`)** | `allConverged: true` | `allConverged: true` | `10.54 / 16.65 / 11.80 fps`, `200.3–348.2 ms` maxHold, **`allConverged: true`** |
| **Mobile Slow 4G + 4x CPU — LCP / TTFB** | `2,628 ms` / `61 ms` | **`2,436 ms`** / `5 ms` | **`2,684 ms`** (`[2628, 2684, 2692]`) / `62 ms` |
| **Mobile Slow 4G Fast-Fwd — rAF / Unique FPS** | `60.1` / `5.26 fps` | **`60.0` / `11.37 fps`** | **`60.0` / `11.28 fps` (`2.1x`)** |
| **Mobile Slow 4G Fast-Fwd — `P95` / `MaxHold` / Jump** | `880.4 ms` `p50` / `Jump: 671` | **`153.2` / `153.2 ms` / `Jump: 64`** | **`168.6` / `168.6 ms` (`-80.8%`) / `Jump: 64`** |
| **Mobile Slow 4G Fast-Fwd — HighRes Converge `MaxHold`** | `4,524.3 ms` `p50` | **`2,253.3 ms` `p50`** | **`2,006.3 ms` `p50` (`-55.7%`)**, `allConverged: true` |
| **Mobile Slow 4G Fast-Rev — Unique FPS / `MaxHold`** | `18.76 fps` / `80.6 ms` | `15.69 fps` / `127.3 ms` | `14.90 fps` / `132.3 ms`, `allConverged: true` |
| **Mobile Mid-Tier (`4.5 Mbps / 70ms / 4x`) — LCP / Fwd / Rev** | — / `15.66` / `20.39 fps` | `1,144 ms` / `14.97` / `16.37 fps` (`140.8 / 124.0 ms` max) | **`1,340 ms`** / `14.57` / `15.24 fps` (**`138.8` / `136.8 ms` maxHold**, bootstrap `47 KB` atlas) |
| **Mobile Reduced Motion (`staticReducedMotion`)** | `allStaticChecksPassed: true` | `324 ms` LCP, `allStaticChecksPassed: true` | **`1,204 ms` LCP**, `fetchStarted: 0`, `canvasTotalDraws: 0`, `allStaticChecksPassed: true` |

### 3. Chrome DevTools MCP Traces & Lighthouse Audits (Live Preview `dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN`)

| Target / Condition | LCP & Subparts | CLS | ForcedReflow Total | Lighthouse (`A11y / BP / SEO`) |
|---|---|---|---|---|
| **Desktop Cold `/` (`1440×900`, `1x`, `ignoreCache: true`)** | **`1,293 ms`** (`TTFB: 100 ms`, `Render delay: 1,192 ms`) | **`0.00`** | `137 ms` | **`100 / 92* / 69**`** (`52` pass) |
| **Mobile Cold `/` (`390×844x2`, `4x` CPU, `Slow 4G`, `ignoreCache: true`)** | **`4,259 ms`** (`TTFB: 567 ms`, `Load delay: 67 ms`, `Load duration: 1,970 ms`, **`Render delay: 1,655 ms`**; down from `9,239 ms` prior to `8a68c88`) | **`0.00`** | **`154 ms`** *(down `-90.4%` from `1,606 ms`; max layout update `821 -> 91 ms`)* | **`100 / 92* / 69**`** (`52` pass; zero image-dimension warnings) |
| **Desktop Cold `/services`, `/products`, `/contact` (`e479566` Preview)** | `/services`: **`1,523 ms`**; `/products`: **`1,814 ms`**; `/contact`: **`1,782 ms`** (`0` Google Maps ext reqs) | **`0.00`** (all 3) | **`0` flagged** (all 3) | `/contact`: `97 / 92* / 69**` *(brand `#FF4B00` orange contrast pre-existing — deferred UI scope)* |

*\*Preview Best Practices `92`: solely due to Vercel Preview Toolbar (`https://vercel.live/_next-live/feedback/feedback.js`) being intentionally blocked by our strict CSP; zero application console errors and zero missing-dimension lazy `<img>` issues.*  
*\*\*Preview SEO `69`: expected `is-crawlable: 0` from Vercel preview `X-Robots-Tag: noindex`.*  
*Note: DevTools MCP `lighthouse_audit` excludes the Performance category by tool design; Performance metrics come from Chrome DevTools MCP traces (`NAVIGATION_0`/`NAVIGATION_1`) + multi-rep Playwright CDP runs (`reports/phase2/`).*

---

## D. Automated testing, security hardening & specialist review

- **Unit, Asset & Security Test Suite (`npm run test:unit`, `31/31` pass):**
  - `tests/asset-integrity.test.mjs` (`5` subtests): Enforces bit-for-bit preservation of all `1,920` desktop & mobile hero frames vs. `main` (`ea3da97c`), validates all `/opt/hero/` posters & bootstrap/full atlases, validates all `139` images & `10` MP4 videos (`moov` before `mdat`, stripped audio, positive byte savings), verifies self-hosted `.woff2` files & zero Google Fonts CDN refs across HTML shells, and verifies all `63` split product JSON files against `productsIndex.json`.
  - `tests/heroEngine.test.mjs` (`19` subtests): Covers `HeroTierProfile`, dynamic geometry, bootstrap 16-frame + full 60-frame atlas index lookup, settled `maxStep` snapping, `pickNextQueuedJob` `leadFrames` urgent priority preservation, cancellation protection, and LRU byte eviction.
  - `tests/previewAuth.test.mjs` (`7` subtests): Covers `RFC_DNS_HOST_RE`, strict `VERCEL_VERIFIED_DEPLOYMENT_ID` & CLI deployment metadata checks, `redactSecrets` (single/double/query token redaction), `maxRedirects: 0`, and origin-isolated header forwarding.
- **Playwright Phase 2 Verification (`tests/e2e-phase2.spec.mjs`):** Passed locally (`33.5s` / `64.1s`) and on live preview `dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN` (**`84.5s`**, `reports/phase2/preview-e2e-verification.json`) across all `18` routes (`17` public routes + `404`), verifying `0` external font requests, `0` hero asset leaks outside `/`, immutable `/opt/` cache headers, persistent shell DOM continuity, hover prefetch, simulated chunk-failure recovery via UI retry, POP scroll restoration (`1604 -> 1604`), `SKIP INTRO` hash navigation, `reduced-motion` zero-video enforcement, explicit video poster sizing, and WebKit smoke.
- **Playwright Phase 1 Cross-Browser Regression (`tests/e2e-phase1.spec.mjs`):** Passed on live preview `dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN` (**`156.7s`**, `reports/phase2/preview-e2e-phase1.json`): `20` widths × `15` route templates (`300/300` zero-overflow cells), `11` geometry scenarios, `63/63` `/products/:slug` routes, hero atlas HTTP 500 & corrupted-byte fallback, `503` retry convergence, offline/reconnect queue wakeup, `pagehide`/`pageshow` abort lifecycle, dynamic reduced motion, and Chromium + Firefox + WebKit smoke.
- **Dependency & Header Security (`npm audit --omit=dev` & `npm audit`):** **`found 0 vulnerabilities`** after upgrading `vite` `6.4.3 -> 6.4.6` (`CVE-2026-140097` & `CVE-2026-112946`). Note: `react-router` / `react-router-dom` advisories previously flagged in Phase 1 resolved upstream in lockfile sync (`0` current audit vulnerabilities across prod & dev trees). `/api/contact` hardened (`x-real-ip` / `x-vercel-forwarded-for` preference and explicit `400` non-object JSON guard), without firing live enquiries.
- **Specialist Subagent Signoffs:** Independent `web-performance-auditor`, `code-reviewer`, and `security-auditor` passes reviewed Phase 2 diffs; all Critical, High, Medium, and Low findings (including `LazyVideo` hook attachment, `ServiceIndexStage` idle rAF/upload loops, `ScrollyHero` bootstrap starvation & `<768px` measurement skip, `ScrollManager` POP clobbering, `vite@6.4.6` bump, strict `vercel.json` CSP, and `previewAuth.mjs` host/ID checks) were resolved and verified before final preview tests.

---

## E. Explicit constraints, methodology boundaries & rollback plan

1. **Telemetry Boundaries (No Fabricated Field Data):** All timing/LCP/TBT/FPS numbers are lab measurements (Chrome DevTools MCP & Playwright Chromium CDP). **No CrUX / RUM field Web Vitals** exist for the preview deployment, **`adb devices` confirmed zero physical Android devices attached**, and CDP `Slow 4G` applies raw `150 ms` RTT without Lighthouse's `~3.75x` DevTools multiplier (explaining `2,684 ms` Playwright Slow-4G LCP vs. `4,259 ms` Chrome DevTools trace LCP on identical preview bytes).
2. **UI & SEO Scope Boundaries:** All original visual layouts, copy, typography scale, dark studio surface hierarchy, interactive carousels, and `#FF4B00` accent tokens remain intact; Phase 3 items (comprehensive structured metadata audit, `llms.txt`, `/.well-known/ard.json`, and final `/api/contact` external-integration audit) remain intentionally scoped to Phase 3.
3. **Production Safety & Rollback Readiness:**
   - `origin/main` remains untouched at `ea3da97c4090b30df73587542c78d6c20066560a` (production `https://tmraicarcare.com/` unaffected).
   - No `vercel --prod` command was executed and `ssoProtection` (`all_except_custom_domains`) remains enabled. Temporary interactive Vercel share links generated during MCP inspection expire automatically after `23 hours` and were never committed.
   - Instant rollback option: Keep production on `main` (`ea3da97c`) or revert to Phase 1 (`f7b5aefc`) via Vercel dashboard or `git revert` on `perf/phase-2-media-navigation` without any schema or external DB side effects.
