# TMR AI Car Care — Phase 1 Engineering Implementation Report

**Project:** TMR AI Car Care (`https://tmraicarcare.com/`)  
**Repository:** `Balashanmugam30/Tmr`  
**Phase 1 Branch:** `perf/phase-1-mobile-rendering`  
**Production Baseline Reference (Untouched):** `main` @ `ea3da97c4090b30df73587542c78d6c20066560a` (Vercel Deployment `dpl_45udTmD49jASCFVMd79wSvjraFJq`)

---

## A. Executive summary

Phase 1 re-engineered the mobile rendering architecture, 960-frame scroll-controlled hero pipeline, responsive layout grid discipline, accessible navigation drawer, video/WebGL offscreen lifecycle management, and automated verification suite for TMR AI Car Care without altering any of the 960 original desktop or 960 mobile frame assets or redesigning the brand experience.

Key engineering outcomes verified locally after the final code edit:
- **Compact 60-frame fallback atlas (`316,494` bytes / `309.1 KiB`, `1536×1440`, `8.44 MiB` decoded RGBA):** Replaced cold-boot floods of `43–68` competing individual HTTP keyframe fetches with a single prioritized sprite atlas plus dual byte+count LRU cache budgets (`240 MiB` high-desktop, `160 MiB` standard-desktop, `64 MiB` standard-mobile, `40 MiB` low-memory-mobile, `36 MiB` slow-network).
- **Zero-starvation Slow 4G critical path:** Deferred `2.07 MB` (`/images/process/arrive.webp`), `2.00 MB` (`/images/manifesto/manifesto-editorial.webp`), `124 KB` (`/images/ppf/ppf-surface.webp`), and mobile-hidden `123 KB` (`/images/process/polisher-object.webp`) off initial boot, removed the duplicate cold `frame-0001.webp` HTTP fetch, and prioritized the fallback atlas (`atlasLoaded: true` on 3/3 Mobile Slow 4G runs).
- **Measured hero playback latency reductions:**
  - **Mobile Slow 4G (`1.6 Mbps`, `150ms` RTT, `4x` CPU, 3x median):** Forward `p95/maxHold` reduced **65.8%** (`1,625.9 ms` -> `556.0 ms`), `FPS` increased (`56.9` -> `60.0`), `abortedCount` reduced (`1` -> `0`), and `LCP` improved by **`592 ms`** (`2,684 ms` -> `2,092 ms`).
  - **Desktop Cold (`1440×900`, 3x median):** Forward `maxHold` reduced **92.0%** (`667.5 ms` -> `53.1 ms`), decoded LRU cache capped cleanly (`111–119` entries / `~941 MiB` -> `30` entries / `237.3 MiB`), `FPS` steady at `60.0`.
- **Portrait mobile composition & compact scroll runways:** Replaced `3.85×` horizontal hero zooming (`~26%` car width visible) with a `~1.56×` portrait stage (`hero-stage-media` + `.hero-portrait-feather` + dynamic `getMobileFocalX` curve), compact mobile runways (`420svh` hero = `3,544.8 px` vs `6,752 px`, `250svh` process theatre = `2,110 px` vs `4,220 px`), and safe lower typography clear of the navbar and `FloatingWhatsApp` button.
- **Zero horizontal overflow & full route reliability:** Fixed CSS Grid implicit 12-track gap blowups (`col-span-12` children inside `grid-cols-1` parents causing `372 px`, `376 px`, and `548 px` overflow widths on narrow viewports), passing **240/240** responsive checks (`16` widths `320..2560 px` × `15` app route templates) and **63/63** `/products/:slug` routes across Chromium, Firefox, and WebKit.
- **Accessibility & interactive hygiene:** Migrated mobile menu to a native top-layer `<dialog>` (`showModal()` / `close()`, desktop `>=1024px` auto-close without persistent `body.overflow: hidden`, focus control), fixed `aria-required-children` on `ProcessTheatreSection` mobile step navigation (`100` Desktop & Mobile Lighthouse Accessibility, `100` Best Practices, `100` SEO), made `ProductHeroCarousel` cards and `GalleryPage` tiles native `<button>` controls, fixed CTA `label-content-name-mismatch`, and unified background video lifecycle gating in `useVideoViewportPlayback`.

---

## B. Tool execution register

| Tool / Integration | Usage in Phase 1 | Verification Status |
|---|---|---|
| **Chrome DevTools MCP** | Captured baseline & local desktop (`1440×900`) and mobile (`390×844x2`, `4x` CPU, `Slow 4G`) traces, `LCPBreakdown`, `ForcedReflow`, and Desktop/Mobile Lighthouse audits. Caught `ProcessTheatreSection` `aria-required-children` and re-verified `100` Accessibility. | Operational & Verified |
| **Playwright (`chromium`, `firefox`, `webkit`)** | Executed baseline multi-rep benchmarks (`phase1_baseline.mjs`), durable cross-browser E2E + 240-cell responsive matrix + all-63-product-slugs runner (`tests/e2e-phase1.spec.mjs`), visual screenshots, and Safari/WebKit navigation teardown checks. | Operational & Verified (note: headless Windows/Android ADB had no connected physical Android hardware) |
| **Node.js `node:test` + `esbuild`** | Executed deterministic hero scheduler unit tests (`tests/heroEngine.test.mjs`, `14/14` pass). | Operational & Verified |
| **Git & GitHub MCP** | Branch management (`perf/phase-1-mobile-rendering`), baseline verification (`ea3da97c4090b30df73587542c78d6c20066560a`), diff auditing, branch push & remote SHA verification. | Operational & Verified |
| **Vercel MCP / CLI** | Baseline production deployment inspection (`tmraicarcare`, `dpl_45udTmD49jASCFVMd79wSvjraFJq`) and Preview deployment (`Step 7`, keeping production untouched). | Baseline Verified / Preview Scheduled Next |
| **Graphify (`graphify` MCP + CLI)** | Built temporary codebase dependency graph (`298` nodes, `634` edges, `11` communities) to map animation/scroll couplings prior to refactoring; temporary output removed before commit. | Operational & Cleaned |
| **Context7 / Modern Web Guidance / Motion** | Consulted current recommendations for `createImageBitmap`, `<dialog>` top-layer containment, `svh` viewports, `prefers-reduced-motion`, GSAP ScrollTrigger & Lenis patterns. | Operational & Applied |
| **Ponytail (`ponytail_instructions`)** | Applied `full` intensity rules to deduplicate `<video>` viewport observers (`useVideoViewportPlayback`), remove dead state/props, and eliminate duplicate draw rect/inert code. | Operational & Applied |
| **Python Pillow (`11.3.0`) / FFprobe** | Generated and benchmarked 5 WebP fallback atlas candidates (`40@320×180`, `48@320×180`, `60@256×144`, `64@256×144`, `64@288×162`) and audited frame byte totals + SHA256 manifests. | Operational & Verified |
| **Subagent Independent Reviews** | Spawned `code-reviewer` (`0` Critical, `3` High, `7` Medium, `6` Low findings — all actionable findings fixed and re-verified) and `security-auditor` (`PASS` on production code, `0` High/Medium, `2` Low test-tooling findings fixed). | Completed & Remediated |

---

## C. Issue register

| ID | Category | Finding / Root Cause | Fix & Location |
|---|---|---|---|
| **P1-01** | Hero Slow-4G Freeze | Cold load queued `43–68` sparse HTTP keyframes over `1.6 Mbps` links while offscreen images (`arrive.webp` `2.07 MB`, `manifesto-editorial.webp` `2.00 MB`, `ppf-surface.webp`, `polisher-object.webp`) and duplicate `frame-0001.webp` fetches saturated bandwidth. | Added `public/hero-atlas/hero-fallback-atlas-60.webp` (`309.1 KiB`), unified `selectBestRenderSource` in [src/sections/home/heroEngine.ts](src/sections/home/heroEngine.ts), reused in-flight poster decode, lazy-deferred offscreen images/textures in [src/sections/home/ManifestoSection.tsx](src/sections/home/ManifestoSection.tsx), [src/sections/home/ProcessTheatreSection.tsx](src/sections/home/ProcessTheatreSection.tsx), [src/sections/home/TravellingObject.tsx](src/sections/home/TravellingObject.tsx), [src/sections/home/PpfInteractiveSurface.tsx](src/sections/home/PpfInteractiveSurface.tsx), and [src/sections/home/ScrollyHero.tsx](src/sections/home/ScrollyHero.tsx). |
| **P1-02** | Hero Memory Cap | Count-only LRU cache allowed up to `119` frames (`~941 MiB` uncompressed desktop RGBA / `~142 MiB` mobile). | Added byte-budget LRU eviction (`estimateFrameByteSize`, `maxCacheBytes` tiers) capping decoded cache around `~237 MiB` desktop / `~11.9–64 MiB` mobile in [src/sections/home/heroEngine.ts](src/sections/home/heroEngine.ts) & [src/sections/home/ScrollyHero.tsx](src/sections/home/ScrollyHero.tsx). |
| **P1-03** | Portrait Mobile Framing & Runway Length | Landscape `object-cover` zoomed `16:9` frames `3.85×` on `390×844` (`~26%` car width) and mobile scroll span ran `6,752 px` (`ProcessTheatre` `4,220 px`). | Added `getMobileFocalX` + `computeHeroCanvasRect` `1.56×` stage framing, `.hero-stage-media` & `.hero-portrait-feather` in [src/styles/index.css](src/styles/index.css), compact mobile heights (`420svh` hero, `250svh` theatre), safe lower captions clear of navbar & `FloatingWhatsApp`, and `SKIP INTRO` anchor to `#manifesto`. |
| **P1-04** | Scroll Stack Sync & Reset Bugs | Mobile Lenis conflicted with native touch inertia, duplicate scroll listeners ran together, and resizing/motion toggles updated `lenis` in `PageTransition` resetting `scrollY = 0`. | Skipped Lenis on coarse touch `<1024px`, enabled `ScrollTrigger.config({ ignoreMobileResize: true })` and tab-visibility pause in [src/layouts/RootLayout.tsx](src/layouts/RootLayout.tsx); stored `lenis` in a ref inside [src/components/PageTransition.tsx](src/components/PageTransition.tsx). |
| **P1-05** | Mobile Drawer Scroll-Lock & UA White Background | Opening the mobile menu locked `body.style.overflow = 'hidden'`; resizing to desktop left page permanently unscrollable. Tailwind `bg-[#050505]/92` also compiled to nothing, exposing white UA `<dialog>` canvas. | Refactored mobile drawer to native top-layer `<dialog data-lenis-prevent>` with `<1024px` `matchMedia` auto-close, `Escape` handling, `bg-[#050505]/95` + CSS fallback, and parameterized `closeMobileMenu(restoreFocus)` in [src/components/Navbar.tsx](src/components/Navbar.tsx) & [src/styles/index.css](src/styles/index.css). |
| **P1-06** | Mobile Narrow Grid Overflow (`320–430px`) | Bare `col-span-12` children inside `grid-cols-1` parents forced 11 implicit CSS grid column-gap tracks (`352 px` / `528 px`). | Updated columns to responsive prefixes (`md:col-span-*`, `lg:col-span-*`) + `min-w-0` in [src/pages/CarWashPage.tsx](src/pages/CarWashPage.tsx), [src/pages/ProductsPage.tsx](src/pages/ProductsPage.tsx), [src/pages/ProductDetailPage.tsx](src/pages/ProductDetailPage.tsx), [src/pages/PrivacyPolicyPage.tsx](src/pages/PrivacyPolicyPage.tsx), and [src/pages/TermsPage.tsx](src/pages/TermsPage.tsx). |
| **P1-07** | Offscreen Video, WebGL & Marquee Waste | Background videos played offscreen (`FinalCtaSection` `paused: false`), WebGL initialized inside hidden `<1024px` containers or kept pointer hooks after `webglcontextlost`, and marquee stopped on tab hide. | Created shared [src/hooks/useVideoViewportPlayback.ts](src/hooks/useVideoViewportPlayback.ts) used by `ApproachSection`, `AboutPage`, `ProductsPage`; fixed ScrollTrigger recreation and reduced-motion cleanup in [src/sections/home/FinalCtaSection.tsx](src/sections/home/FinalCtaSection.tsx); hardened desktop/mobile gating & context-lost cleanup in [src/sections/services/ServiceIndexStage.tsx](src/sections/services/ServiceIndexStage.tsx), [src/sections/services/ServicesLiquidHeroCanvas.tsx](src/sections/services/ServicesLiquidHeroCanvas.tsx), [src/sections/home/PpfInteractiveSurface.tsx](src/sections/home/PpfInteractiveSurface.tsx), and [src/pages/ProductsPage.tsx](src/pages/ProductsPage.tsx). |
| **P1-08** | Accessibility & Interactive Semantics | Non-semantic `div[role="button"]` cards/tiles, `role="tablist"` over `button[aria-current="step"]`, focusable links in hidden hero panels, CTA `aria-label` prefix mismatches, `<44px` controls, and missing observer disconnects. | Fixed semantic `<button>` controls in [src/components/ProductHeroCarousel.tsx](src/components/ProductHeroCarousel.tsx) & [src/pages/GalleryPage.tsx](src/pages/GalleryPage.tsx), changed mobile ProcessTheatre rail to `<nav>` in [src/sections/home/ProcessTheatreSection.tsx](src/sections/home/ProcessTheatreSection.tsx), synced `inert` on inactive hero panels, aligned CTA `aria-label` strings across Home sections, enlarged touch targets (`Footer`, `ProductsPage`, `AboutPage`, `ProductDetailPage`, `GalleryPage`), and added `motion-safe:` animation guards. |
| **P1-09** | Safari / WebKit Teardown Errors & Review Highs | Hard document navigation on WebKit left in-flight `fetch`/`createImageBitmap` active; review caught `selectBestRenderSource` phantom cache echo when `displayedIsAtlas` is true and cooldown retry abandonment. | Added `isPageHiddenRef` + `pagehide`/`pageshow` lifecycle cleanup in [src/sections/home/ScrollyHero.tsx](src/sections/home/ScrollyHero.tsx), cache membership guard in [src/sections/home/heroEngine.ts](src/sections/home/heroEngine.ts), target retry wakeup recovery, and safe portrait band fill after `drawImage`. |

---

## D. Before-and-after performance

### 1. Live Production Baseline (`https://tmraicarcare.com/?heroDebug=1`) vs. Verified Local Build (`http://127.0.0.1:4173/?heroDebug=1`)

*Note: Local Preview Verification values below are from `phase1_local_verified.json` captured AFTER all final edits; Live Vercel Preview verification metrics will be populated after Step 7 deployment.*

| Scenario / Metric | Production Baseline (`ea3da97`) | Verified Local Build (Post-Final Edit) | Delta / Outcome (Local) | Live Vercel Preview (`5e55818` / `dpl_HRD6T81H3zc5fq5ekNiqiRbuyt97`) |
|---|---|---|---|---|
| **Desktop Cold (3x Med)** FPS / MaxHold | `60.0 fps` / `667.5 ms` | `60.0 fps` / `53.1 ms` | **`-92.0%` MaxHold (`614.4 ms` faster)** | `60.0 fps` / `p95Hold: 67.5 ms`, `maxHold: 533.3 ms` |
| **Desktop Cold (3x Med)** Decoded Cache / Atlas | `111` frames (`~941 MiB`) / None | `30` frames (`237.3 MiB`) / `atlasLoaded: true` (`24–38` draws) | **~75% decoded VRAM reduction** | `237.3 MiB` cap / `atlasLoaded: true` (`46–53` draws) |
| **Desktop Cold (3x Range)** LCP / Aborted | `[4056, 920, 776] ms` / — | `[1908, 500, 532] ms` / `0` aborts | Median `532 ms`, `0` aborts | `[288, 456, 504] ms` (median **`456 ms`**) |
| **Desktop Warm** LCP / MaxHold / FPS | `300 ms` / `200.0 ms` / `60.0 fps` | `172 ms` / `49.8 ms` / `60.0 fps` | **`-75.1%` MaxHold**, `-42.7%` LCP | `208 ms` / `181.8 ms` / `60.0 fps` (`settled: true`) |
| **Mobile Slow 4G + 4x CPU (3x Med)** LCP | `2,684 ms` (`[2672, 2752, 2684]`) | `2,092 ms` (`[2328, 2092, 2048]`) | **`-592 ms` (`-22.1%` faster LCP)** | **`936 ms`** (`[1284, 936, 868]`, **`-65.1%` vs prod**) |
| **Mobile Slow 4G + 4x CPU (3x Med)** P95 / MaxHold | `1,625.9 ms` (`[1513.2, 1842.1, 1625.9]`) | `556.0 ms` (`[519.6, 556.0, 590.2]`) | **`-1,069.9 ms` (`-65.8%` hold reduction)** | **`115.8 ms`** (`[119.1, 115.8, 104.4]`, **`-92.9%` vs prod**) |
| **Mobile Slow 4G + 4x CPU (3x Med)** Reverse MaxHold | — | `85.9 ms` (`[96.5, 85.9, 137.8]`) | Sub-140ms reverse scrubbing | **`85.1 ms`** (`[121.2, 85.1, 68.8]`) |
| **Mobile Slow 4G + 4x CPU (3x Med)** Unique Frames / Aborts | `[6, 5, 4]` / `1` abort med | `[14, 13, 12]` (`atlasDraws: [13, 12, 11]`) / `0` aborts | **~2.6x more frames, `0` aborts** | **`[19, 19, 19]`** (`atlasDraws: 18` x3, `maxJump: 65`) / **`0` aborts** |
| **Mobile Mid-Tier (`4.5 Mbps`, `70ms` RTT, `4x` CPU)** LCP / MaxHold / Unique | `1,712 ms` / `331.7 ms` / `7` frames | `1,220 ms` / `105.0 ms` / `18` frames (`atlasDraws: 18`) | **`-68.3%` MaxHold, 2.6x frames** | **`820 ms`** / **`80.4 ms`** / **`19` frames** (`atlasDraws: 18`) |
| **Mobile Reduced Motion** LCP / Fetches / Cache | `644 ms` / `0` / `0` | `540 ms` / `0` / `0` | `0` sequence fetches | `1,256 ms` (preview auth session) / `0` / `0` |
| **Mobile Section Heights** Hero / ProcessTheatre | `6,752 px` / `4,220 px` | `3,544.8 px` / `2,110 px` | **`-47.5%` Hero / `-50.0%` Theatre height** | Verified (`3,544.8 px` / `2,110 px` in Preview DOM) |
| **Offscreen FinalCTA Video & Hidden CTA `tabIndex`** | `paused: false` / `tabIndex: 0` | `paused: true` / `tabIndex: -1` | Fixed | Verified on Preview |

### 2. Chrome DevTools MCP Trace & Lighthouse Audit Summary

| Audit Metric | Production Baseline | Local Build (Chrome DevTools MCP) | Live Vercel Preview (`dpl_HRD6T81H3zc5fq5ekNiqiRbuyt97`) |
|---|---|---|---|
| **Desktop (`1440×900`, `1x`) LCP / Render Delay / CLS** | `1,054 ms` / `958 ms` / `0.00` | `740 ms` / `733 ms` / `0.00` | **`705 ms`** (`TTFB: 62 ms`, `Render delay: 643 ms`) / **`0.00`** |
| **Desktop ForcedReflow / Lighthouse (A11y / BP / SEO / Agentic)** | `220 ms` / `100 / 100 / 100 / 50` | `216 ms` / **`100 / 100 / 100 / 50`** | **`55 ms`** (`-75%`) / `100 / 92* / 61** / 50` |
| **Mobile (`390×844x2`, `4x` CPU, `Slow 4G`) LCP / Render Delay / CLS** | `3,412 ms` / `2,847 ms` / `0.01` | `3,485 ms` / `808 ms` / `0.00` | `3,538 ms` (`TTFB: 566 ms`, `Load: 2,065 ms`, `Render delay: 826 ms`) / **`0.00`** |
| **Mobile ForcedReflow / Lighthouse (A11y / BP / SEO / Agentic)** | `174 ms` / `100 / 100 / 100 / 50` | `336 ms` / **`100 / 100 / 100 / 50`** | **`167 ms`** / **`100 / 92* / 69** / 50`** |

*\*Preview Best Practices `92`: sole console flag is Vercel Preview's injected toolbar (`https://vercel.live/_next-live/feedback/feedback.js`) blocked intentionally by production CSP `script-src 'self' https://va.vercel-scripts.com` (local production build scored `100`).*  
*\*\*Preview SEO `61/69`: Vercel injects `X-Robots-Tag: noindex` and protects `robots.txt` on preview environments automatically (local production build scored `100`).*

---

## E. Responsive test matrix

Executed via `tests/e2e-phase1.spec.mjs` against local `http://127.0.0.1:4173` AND verified directly on live Vercel Preview (`dpl_HRD6T81H3zc5fq5ekNiqiRbuyt97`):
- **Viewport widths tested (`16` locally / `5` key breakpoints `[320, 390, 768, 1440, 2560]` on Preview):** `320, 360, 375, 390, 412, 430, 640, 768, 834, 1024, 1280, 1366, 1440, 1536, 1920, 2560` px.
- **Route templates verified (`15`):** `/`, `/services`, `/services/car-wash-cleaning`, `/services/detailing-paint-care`, `/services/ceramic-coating`, `/services/ppf-paint-protection`, `/services/sun-control-films`, `/services/car-accessories`, `/products`, `/products/3m-perfect-it-ex-ac-rubbing-compound`, `/gallery`, `/about`, `/contact`, `/privacy-policy`, `/terms` (`240/240` local checks + `70/70` preview checks passed with `0` horizontal overflow > 1px).
- **All product catalog routes (`63/63`):** Every `detailRoute` in `src/data/products.ts` rendered cleanly at `390×844` mobile on **both local preview and live Vercel Preview** with HTTP `< 400`, non-empty product `<h1>`, `0` horizontal overflow, and `0` application errors; fallback `*` (`NotFound`) route verified locally.
- **Cross-browser engines:** Chromium (desktop + mobile touch + reduced motion), Firefox (`1280×800` smoke), and WebKit (`1280×800` smoke) passed cleanly on both local `vite preview` and live Vercel Preview.
- **Preview CDN Header Verification:** Live `/hero-atlas/hero-fallback-atlas-60.webp` returned `Cache-Control: public, max-age=31536000, immutable`.

---

## F. Asset preservation

All original 960 desktop and 960 mobile frames remain **100% bit-for-bit unmodified** (`git status` / `git diff` empty across both directories):
- **Desktop (`public/hero-sequence`):** `960` files, `157,517,158` bytes, ordered filename-content SHA-256 = `7d533fe0daac94eeeee210fd49741d915b780f94c336535ee3de05b99e4ba0bb` (**exact match** to pre-edit baseline).
- **Mobile (`public/hero-sequence-mobile`):** `960` files, `57,271,658` bytes, ordered filename-content SHA-256 = `3b8bf3f0e2bfbdcf1f684084b01599440b3f72436e536ae11e86c04635a3ef1f` (**exact match** to pre-edit baseline).
- **Added Phase 1 fallback derivative:** `public/hero-atlas/hero-fallback-atlas-60.webp` (`316,494` bytes, `1536×1440`, `6×10` grid of `256×144` WebP tiles generated non-destructively from original desktop frames) with `immutable` caching configured in `vercel.json`.

---

## G. Automated tests

- **TypeScript & Production Bundle:** `npx tsc --noEmit` & `npm run build` (`vite build`, `1,658` modules, `0` errors) — verified locally AND inside Vercel Preview build (`bld_7h0zhvc69`).
- **Unit Test Suite (`npm run test:unit` -> [tests/heroEngine.test.mjs](tests/heroEngine.test.mjs)):** `14/14` passing subtests (`163.0 ms`) covering `0..959` URL clamping, `FALLBACK_ATLAS_*` invariants, `estimateFrameByteSize`, `getMobileFocalX` & `computeHeroCanvasRect`, `detectHeroProfile` tier byte caps, `adaptProfileForRuntime`, `computeHeroGeometry`, `buildKeyframePlan`, stride/velocity lead scaling, `updatePriorityQueue`/`pickNextQueuedJob`, `selectRequestsToCancel` protections, `findNearestAtlasTile` directional monotonicity, `selectBestRenderSource` tie-breaking & `displayedIsAtlas` phantom-cache prevention, and `selectEvictionCandidate`.
- **Browser E2E & Responsive Regression Suite (`npm run test:e2e` -> [tests/e2e-phase1.spec.mjs](tests/e2e-phase1.spec.mjs)):** Passed locally in `55.2 s` across Chromium, Firefox, WebKit, `240` viewport-route cells, `63/63` product slugs, `<dialog>` Escape & desktop resize recovery, reduced motion, Carousel accessibility, and offscreen `<video>` pause. Live Vercel Preview script confirmed matching `0` overflow across routes + `63/63` product routes, `drawerClosedOnResize: true`, and Firefox/WebKit smoke pass (`exit code 0`).

---

## H. GitHub and deployment

- **Production Safety Guarantee:** `main` branch (`ea3da97c4090b30df73587542c78d6c20066560a`) and live production `https://tmraicarcare.com/` (`dpl_45udTmD49jASCFVMd79wSvjraFJq`) remain completely untouched.
- **GitHub Branch:** `perf/phase-1-mobile-rendering` pushed to `origin` (Phase 1 implementation commit `5e55818b11f0b19e7dd197bc1675a3027c3f0b55`, followed by this final documentation update commit).
- **Verified Vercel Preview Deployment:**
  - **Deployment ID:** `dpl_HRD6T81H3zc5fq5ekNiqiRbuyt97` (`READY`, `iad1`, target: Preview / non-production)
  - **Commit SHA:** `5e55818b11f0b19e7dd197bc1675a3027c3f0b55`
  - **Preview URL:** `https://tmraicarcare-in0brrbsk-balashanmugam-ss-projects-171c4097.vercel.app`
  - **Branch Alias URL:** `https://tmraicarcare-git-perf-da28c2-balashanmugam-ss-projects-171c4097.vercel.app`
  - **Production Protection Note:** Preview uses standard Vercel Authentication protection (verified during QA via authenticated Chrome DevTools & Playwright session without modifying production deployment settings).

---

## I. Hidden issues discovered

*(Documented below per scope guardrail; intentionally left out of Phase 1 edits unless critical to Phase 1 execution)*
1. **Large Media Payload Weight (Phase 2):** Multi-megabyte static hero/section media remain heavy (`arrive.webp` `2.07 MB`, `manifesto-editorial.webp` `2.00 MB`, `approach-cinematic.mp4`, `cta-cinematic.mp4`). Phase 1 mitigated initial boot starvation via lazy-gating offscreen media; Phase 2 should re-encode responsive derivatives and multi-bitrate posters/videos.
2. **External Image Dependency & Font Render-Blocking (Phase 2/3):** `StandardSection.tsx:87` references an unpinned remote `lh3.googleusercontent.com/aida/...` image URL (`106–145 kB` reported in Chrome `ImageDelivery` insight), and external Google Fonts `<link>` triggers `RenderBlocking` warnings under Slow 4G (`FCP ~1.17 s` estimated savings in DevTools trace).
3. **Lighthouse Agentic Browsing Audits (Phase 3):** Both Desktop and Mobile Lighthouse scored `50` on Agentic Browsing due to `llms-txt` (`llms.txt`) and `ard-schema` (`/.well-known/ard.json`), unrelated to Phase 1 rendering.
4. **Navbar/Main-Thread Startup Forced Reflow (`216–336 ms`) (Phase 2):** Chrome DevTools `ForcedReflow` attributed initial load layout reads to React mount / `framer-motion` & `gsap/ScrollTrigger` initialization across initial route render.

---

## J. Phase 2 handover

1. Compress and generate `<picture>`/`srcset` responsive sizes for `manifesto-editorial.webp`, `process/*.webp` (`arrive`, `inspect`, `prepare`, `transform`, `reveal`), gallery photos, and hero/approach/final-CTA videos.
2. Self-host `StandardSection` inspection photo under `public/images/` and inline/self-host critical woff2 fonts to eliminate Google Fonts render-blocking latency on Slow 4G.
3. Audit bundle chunking (`ExternalProductSalesSection` `139.9 kB`) and schedule GSAP `ScrollTrigger.refresh()` outside synchronous paint commits to cut startup `ForcedReflow`.
4. After stakeholder review of the verified Vercel Preview URL from this branch (`perf/phase-1-mobile-rendering`), merge into `main` or promote preview, followed by Phase 2 and Phase 3 (`llms.txt`, ARD schema, contact API hardening).
