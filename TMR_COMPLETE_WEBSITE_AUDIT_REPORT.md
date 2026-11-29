# TMR AI CAR CARE — COMPLETE WEBSITE PERFORMANCE, DEBUGGING & QUALITY AUDIT REPORT

**Target Production URL:** `https://tmraicarcare.com/`  
**Repository:** `Balashanmugam30/Tmr` (branch `main`, audited commit `d16e2c1`)  
**Production Deployment:** `dpl_8STgHWRojNdtBEnPiKfmxuU6pBnY` (`Ready`, Vercel `iad1`, edge POP `bom1`)  
**Audit Mode:** Strictly read-only diagnostic & profiling audit (0 tracked files modified)  
**Audit Date:** 2026-11-29  

---

## 1. Executive Summary

The **TMR AI Car Care** web application delivers strong visual branding, clean desktop/mobile layout integrity (`0` horizontal overflow across `72` viewport-route checks from `360px` to `1920px`), `0` runtime JavaScript console or page errors during baseline page loads, `100/100` Lighthouse SEO & Best Practices scores on `/`, and properly aligned canonical metadata on `https://tmraicarcare.com`.

However, **the homepage hero animation (`ScrollyHero.tsx`) suffers from severe architectural and resource bottlenecks**, directly causing the reported **scroll lag, frame freezing, heaviness, and mobile unresponsiveness**:

1. **Deterministic Scroll Clamping & Permanent Frame-Jump Stall (`P0`):** `ScrollyHero.tsx` + `RootLayout.tsx` restrict playback to **1 frame per `requestAnimationFrame`** (hard minimum **16.0 seconds** at 60 FPS to traverse `960` frames regardless of scroll speed), cap lookahead (`MAX_LEAD = 12`), and overwrite Lenis `targetScroll` via backpressure constraints. In automated fast-scroll testing, **10,000 px of mouse wheel input (`40 × 250 px`) moved the viewport only `289 px` (`displayedFrame = 74`)** and stalled there for `8,000 ms`; **240 full-page wheel ticks (`28,800 px`)** only reached **`860 px` (`frame 220` of `18,748 px` document height)**; and a `PageDown` jump to `scrollY = 1574 px` froze `displayedFrame` at **`32`** (`-371` frames behind expected `403`, `playheadGap = 0`).
2. **Massive Asset & Decode Tax (`P0`):** The hero loads up to **`960` distinct `1920×1080` WebP frames (`150.22 MB` on disk, `160.23 KB` average, `0` duplicates)** decoded into `7.91 MiB` uncompressed RGBA bitmaps each (**`~379.7 MiB`** GPU/off-heap bitmap footprint at the desktop `48`-frame cap; **`7.42 GiB`** if decoded simultaneously). Up/down oscillation forces LRU cache eviction and re-decoding (**`181` image decodes totaling `9,374.39 ms`**), while a full down/up scroll recorded **`332` image decodes totaling `15,804.69 ms`**.
3. **Simulated Mobile Collapse (`P0`):** Under Chrome DevTools `4x` CPU + Slow 4G throttling (`390×844`), **Mobile LCP reached `10,212 ms`** (driven by **`9,643 ms` element render delay** while `!isFirstFrameLoaded` kept a `z-50` black splash over `<h1>`), **touch scrolling averaged `7.5 FPS`** (`p95FrameMs = 533.4 ms`, `maxFrameMs = 2,150 ms`), with **`194` trace long tasks >50 ms** (worst **`1,834.2 ms`**) and **`2,770 ms` total forced reflow**.
4. **Sitewide Media & Code Findings (`P1`–`P2`):** `FinalCtaSection.tsx` ignores `preload="none"` and auto-fetches a **`19.0 MB`** video (`/videos/cta/cta-cinematic.mp4`) immediately on `/` mount; `/services` transfers **`36,078.1 KB` (`35.23 MB`)** on initial load; three custom WebGL canvases run infinite idle `rAF` loops (`PpfInteractiveSurface.tsx`, `ServicesLiquidHeroCanvas.tsx`, `ServiceIndexStage.tsx`—the last leaking WebGL programs/textures on every tab change); the single monolithic JS bundle is **`958,593 B` (`936.1 KB`)** with zero route code-splitting; `/assets/*.js|css` and `/images/**` / `/videos/**` lack immutable CDN cache headers (`max-age=0, must-revalidate`); `api/contact.ts` has unescaped HTML email interpolation and a boolean logic bug bypassing its service allowlist; `/contact` has `5` orphaned `<label>` controls; and Lighthouse flags `6+` contrast failures (`2.05–2.64`) on `#f6d9e2` pink in `ProcessTheatreSection`.

### Health Snapshot Matrix

| Domain | Status | Observed Evidence / Score |
|---|---|---|
| **Hero Scroll UX & Pacing** | CRITICAL (`P0`) | Fast 10,000 px wheel clamped to `289 px` (`frame 74`); `PageDown` stalls `-371` frames behind |
| **Desktop Rendering Perf** | POOR (`P0`/`P1`) | LCP `1,365 ms`, CLS `0.00`, ForcedReflow `213 ms`, oscillation `46.3 FPS` (`9.37 s` `Decode Image`) |
| **Mobile Perf (Simulated 4x CPU / Slow 4G)** | CRITICAL (`P0`) | LCP **`10,212 ms`** (`9,643 ms` render delay), CLS `0.01`, ForcedReflow `2,770 ms`, scroll **`7.5 FPS`** |
| **Website-Wide Media Weight** | CRITICAL (`P1`) | `150.22 MB` hero + `147.34 MB` non-hero media (`10` MP4s up to `19.0 MB`; images up to `2.87 MB`); `/services` = `35.23 MB` |
| **Bundle & Caching** | HIGH (`P1`) | `tsc` exit `0`; monolithic `958,593 B` JS (`0` lazy routes); `/assets/**` served with `max-age=0, must-revalidate` |
| **Accessibility** | HIGH (`P1`) | Lighthouse Accessibility `96/100`; `6+` contrast failures (`2.05–2.64`), `4` label mismatches, `5` orphaned form inputs |
| **Responsive Layout (`360–1920 px`)** | PASS / MINOR (`P2`) | `0` horizontal overflow across `72/72` checks; `18–30` sub-40px mobile tap targets per route |
| **SEO & Crawlability** | MEDIUM (`P1`/`P2`) | Lighthouse SEO `100/100`; `robots.txt` & `sitemap.xml` HTTP `200`; SPA static HTML, `15/16` stale `og:url`, Soft `404` HTTP `200` |
| **Security & `/api/contact`** | HIGH (`P1`) | Unescaped HTML email body; broken allowlist check; `0` CSP/`X-Frame-Options`/`nosniff`; `5` `npm audit` advisories |
| **Deployment & DNS** | WARNING (`P2`/`P3`) | Ready on Vercel `iad1`/`bom1`; GoDaddy NS (`ns59/ns60.domaincontrol.com`) external warning in `vercel inspect` |

---

## 2. Technical Environment & Architecture Overview

### Repository & Build Stack (`package.json` & `package-lock.json`)
| Package | Declared Range | Locked Version | Role / Observation |
|---|---|---|---|
| `react` / `react-dom` | `^18.3.1` | `18.3.1` | Core UI runtime (`React.StrictMode` entry in `src/main.tsx`) |
| `react-router-dom` | `^6.28.0` | `6.30.4` | Client-side routing across `15` routes + `*` (`NotFoundPage`) |
| `gsap` | `^3.12.5` | `3.15.0` | `ScrollTrigger` scrubbing, hero progress, section entrances |
| `lenis` | `^1.1.18` | `1.3.26` | Smooth wheel scroll hijacking + custom `virtualScroll` hero clamp |
| `three` / `@types/three` | `^0.185.1` / `^0.185.4` | `0.185.1` / `0.185.4` | Listed in `dependencies`, **`0` imports** (tree-shaken out of live bundle) |
| `react-compare-slider` | `^4.0.0` | `4.0.0` | Before/after transformation slider (`BeforeAfterReveal.tsx`) |
| `lucide-react` | `^0.468.0` | `0.468.0` | UI & social icons |
| `vite` / `typescript` | `^6.0.1` / `^5.6.3` | `6.4.3` / `5.9.3` | Monolithic SPA build (`vite.config.ts`), Tailwind `3.4.19` |

### Key Architecture Facts & Testing Environment
- **SPA Routing Architecture:** Single client-rendered React bundle mounted via `src/App.tsx` with `RootLayout.tsx` wrapping every route in `Lenis`, `NavbarThemeProvider`, `Navbar`, `PageTransition` (full-screen black transition overlay for `480 ms`), `Footer`, `OfflineState`, and `FloatingWhatsApp`. All `15` pages are statically imported—no `React.lazy()` or `Suspense`.
- **Server & Hosting:** Vercel Static + Serverless (`vercel.json`) routing all non-`/api/` paths to `/index.html`, plus one Node serverless function `api/contact.ts` (`9.16 KB` Lambda in `iad1` dispatching email via Resend REST API).
- **Fonts:** `index.html` loads **8 Google Font families** (`Bricolage Grotesque`, `Geist`, `Instrument Serif`, `Inter Tight`, `Manrope`, `Plus Jakarta Sans`, `Shrikhand`, `Syncopate`) via a single render-blocking stylesheet.
- **Measurement Environments & Limitations:**
  - **Chrome DevTools MCP (`1.0x` desktop unthrottled & simulated mobile `4x` CPU / Slow 4G at `390×844` DPR `3`):** Captured `performance_start_trace` Core Web Vitals, Insights, and Lighthouse Accessibility (`96`), Best Practices (`100`), SEO (`100`), and Agentic Browsing (`50`). Note: this MCP tool excludes the Lighthouse Performance category, so Performance traces and CDP metrics were captured via `performance_start_trace` + Playwright CDP instead.
  - **Playwright Chromium CDP Automation:** Executed `audit_hero_perf.mjs` (`5` hero scroll/resize/reduced-motion scenarios against live `https://tmraicarcare.com/`) and `audit_sitewide.mjs` / `audit_responsive_func.mjs` (`16` routes, `9` viewports = `72` responsive checks, `10` asset/security header checks, `9` external link checks, interactive UI flows, `3`-sweep memory trend).
  - **Honest Test Boundaries:** Mobile numbers are from **simulated headless Chrome (`4x` CPU + Slow 4G)** rather than physical iOS/Android Safari/Chrome hardware; Safari WebKit, Firefox Gecko, real touchpad inertia curves, and live `POST /api/contact` email delivery (forbidden to avoid sending real production enquiries) were not executed against live servers. `vercel` MCP server is unavailable, so Vercel `59.23.2` CLI (`inspect`, `logs`) was used in read-only mode.

---

## 3. Hero Scroll Performance Investigation (Deep Dive)

### 3A. Hero Image Sequence Asset Audit (`public/hero-sequence/`)
Programmatic inspection of every file (`repo_audit.json`) establishes the exact physical asset load:

| Metric | Measured Value |
|---|---|
| Total files (`frame-0001.webp` .. `frame-0960.webp`) | **`960` WebP images** |
| Total compressed disk footprint | **`150.22 MB` (`157,517,158` bytes)** |
| Average file size | **`160.23 KB`** |
| Smallest / Largest frame | `frame-0090.webp` (**`71.76 KB`**) / `frame-0005.webp` (**`255.28 KB`**) |
| Size buckets | `<50 KB: 0` \| `50–100 KB: 80` \| `100–150 KB: 205` \| `150–250 KB: 669` \| `>250 KB: 6` |
| Dimensions & Bitstream | **`960/960` (`100%`) are `1920×1080` (`VP8`, `alpha: false`)** |
| Exact duplicate frames (SHA-256) | **`0` duplicates** (`960` unique binary files) |
| Uncompressed RGBA RAM per decoded `ImageBitmap` | `1920 × 1080 × 4 = 8,294,400 B` (**`7.91 MiB`**) |
| Peak decoded RGBA footprint (Desktop cap `48` / Mobile cap `32`) | **`~379.7 MiB` desktop** / **`~253.1 MiB` mobile** (`7.42 GiB` full sequence) |

Even with zero duplicate frames, forcing mobile viewports (`390×844` or `360×800`) to download and decode full **`1920×1080`** bitmaps means each scrolled frame decompresses `8.29 MB` of pixel data off the JS heap in Chromium's image decoder / GPU compositor, and wastes ~4–6× excess resolution relative to displayed pixels.

### 3B. Exact Causal Chain Explaining All User-Reported Symptoms

By correlating `src/sections/home/ScrollyHero.tsx`, `src/layouts/RootLayout.tsx`, live `__TMR_HERO_TELEMETRY__()`, Chrome DevTools traces, and Playwright CDP traces, **five interacting root causes** produce the exact symptoms described ("laggy when scrolling", "frames appear to freeze", "scrolling feels heavy", "doesn't follow scroll position"):

#### Root Cause 1 — Hard `1`-Frame-Per-`rAF` Pacing Ceiling (`>=16.0 s` Fixed Playback) & `MAX_LEAD = 12` Permanent Stall
- **Where:** `src/sections/home/ScrollyHero.tsx:373-389, 457-459, 820-833`
- **Mechanism:** `advanceOneFrameIfPossible` advances `const next = current + direction` (**strictly `1` frame per animation frame**). At `60 Hz`, scrubbing `960` frames requires a **mathematical minimum of `960 / 60 = 16.0 seconds`**, completely ignoring how fast the user scrolls. Worse, `onUpdate` (`lines 820-833`) truncates the target itself:
  ```ts
  const MAX_LEAD = 12;
  const boundedDest = Math.min(cur + MAX_LEAD, Math.max(cur - MAX_LEAD, dest));
  destinationFrameRef.current = boundedDest;
  ```
  Whenever `ScrollTrigger.onUpdate` stops firing (after a fast flick settles or a keyboard `PageDown`/scrollbar drag), `destinationFrameRef` remains frozen at `cur + 12`, so `advanceOneFrameIfPossible` steps `12` frames and **stops cleanly (`playheadGap === 0`) hundreds of frames behind the actual scroll position**.
- **Live Proof:**
  - In Chrome DevTools (`PageDown` -> `scrollY = 1280`, `rawProgress = 0.3497`, expected frame `~402`), live telemetry reported `displayedFrame: 72`, `destinationFrame: 72`, `playheadGap: 0`.
  - In Playwright Scenario 5 (`PageDown` -> `scrollY = 1574`, `rawProgress = 0.3498`, expected frame `403`), telemetry reported **`displayedFrame: 32`, `destinationFrame: 32` (`-371` frames desynchronized!)**.

#### Root Cause 2 — Lenis `virtualScroll` Backpressure Clamping Makes Scrolling "Heavy" & Physically Blocks Navigation
- **Where:** `src/sections/home/ScrollyHero.tsx:147-171, 717-719` & `src/layouts/RootLayout.tsx:85-169`
- **Mechanism:** Every time `displayedFrame` updates, `updateScrollBackpressure` computes a maximum allowed physical `scrollY` bounded by `(currentDisplayed + forwardLead) / 959 * gateScrollY` (typically `12`–`20` frames ahead = `~47–78 px`!) and passes it to `RootLayout.setHeroBackpressure`, which overwrites `lenis.targetScroll = constraints.maxScrollY` AND calls `data.event.preventDefault(); return false;` in Lenis `virtualScroll` whenever the user scrolls past that narrow ceiling. Additionally, `ScrollyHero.tsx:717-719` registers a second set of non-passive `wheel` and `touchmove` listeners on `window`.
- **Live Proof (Playwright CDP Scenarios):**
  - **`desktop_1440_fast_scroll`:** `40` wheel bursts of `250 px` (`10,000 px` total scroll input!) only moved the page to **`scrollY = 289 px` (`displayedFrame = 74`, `rawProgress = 0.0642`)** and stayed completely stuck at `y = 289, disp = 74` for all `8,000 ms` of post-burst observation!
  - **`desktop_1440_full_page_and_return`:** `240` rapid wheel events of `120 px` (`28,800 px` input!) were clamped to **`scrollY = 860 px` (`displayedFrame = 220`)** out of `18,748 px` document height—preventing automated fast wheel input from ever escaping the hero!
  - **`heroMemorySweeps` (3 identical `1,440 px` down-sweeps):** Scroll traveled `43 px` (frame `11`) on sweep 1, `155 px` (frame `36`) on sweep 2, and `203 px` (frame `44`) on sweep 3 solely because more frames happened to be cached!
- **Contributing Conflict (`dist/index.html:2`, `src/styles/index.css:73`):** `<html>` carries Tailwind's `scroll-smooth` (`scroll-behavior: smooth`), while `src/styles/index.css:73` attempts to override it with `.lenis.lenis-smooth { scroll-behavior: auto !important; }`. However, Lenis `1.3.26` attaches `class="lenis lenis-scrolling"` on `<html>` (verified live on `/contact`), **never `.lenis-smooth`**, leaving native CSS `scrollBehavior: "smooth"` active (`"smooth"` confirmed in Playwright)!

#### Root Cause 3 — Heavy WebP Decoding, LRU Eviction Thrash & Main-Thread Saturation
- **Where:** `src/sections/home/ScrollyHero.tsx:74-123, 281-368` & `fetchAndDecodeFrame`
- **Mechanism:** `MAX_CONCURRENT_FETCHES = 4` fetches `160 KB` WebP files over HTTPS and runs `createImageBitmap(blob)`. Although bitmap decode begins off-thread, Chromium trace events show massive **`Decode Image`** CPU cost (`50–80 ms` per decode on desktop, up to **`1,382.59 ms`** under `4x` mobile CPU throttling) plus `RasterTask` and `Paint` work.
- Worse, `purgeDistantFrames` (`lines 98-123`) caps cache at **`48` frames desktop / `32` mobile** (and has an edge bug on mobile: the guard `Math.abs(furthestKey - centerIndex) <= RUNWAY_FORWARD + 2` plus frames `0` and `959` protects up to `39` frames, exceeding the `32`-frame mobile target). On any slight up/down scroll reversal (`desktop_1440_up_down_oscillation`), evicted frames must be re-fetched/re-decoded—triggering **`181` `Decode Image` calls consuming `9,374.39 ms`** (`~9.37 s` of image decode work inside a `12.6 s` test!) and dropping desktop frame rate to **`46.3 FPS`** (`42` frames `>33 ms`, `12` stalls `>50 ms`).

#### Root Cause 4 — Initial Load Bandwidth Competition & Mobile LCP Overlay Occlusion
- **Where:** `src/sections/home/ScrollyHero.tsx:881-889`, `src/sections/home/FinalCtaSection.tsx:21-23`, `src/sections/home/GalleryRevealItem.tsx:116-127`, `src/sections/home/ManifestoSection.tsx:232`
- **Mechanism:**
  1. `FinalCtaSection.tsx` has `<video preload="none">` in markup, **but calls `videoRef.current.play()` unconditionally in `useEffect` on `/` mount (`L21-23`)**, immediately initiating a `19.0 MB` (`19,452,658 B`, `206` status) download of `/videos/cta/cta-cinematic.mp4` during initial homepage load!
  2. `GalleryRevealItem.tsx` renders all `4` homepage gallery images (`~2.6 MB` total) `13,000+ px` below the fold **without `loading="lazy"`**, so they start downloading on initial mount alongside `manifesto-editorial.webp` (`1,996,687 B`) and `ppf-surface.webp` (`124,104 B`).
  3. On Slow 4G + `4x` CPU (`390×844`), `ScrollyHero.tsx:882-889` paints a fullscreen `z-50` `bg-tmr-black` blocker until `frame-0001.webp` finishes fetching & decoding—hiding the Hero `<h1>` (`z-10`) and causing Mobile **LCP = `10,212 ms` (`9,643 ms` element render delay)**.

#### Root Cause 5 — Per-Scroll React Re-renders, Forced Reflows & Fixed Glass Overdraw
- **Where:** `src/components/Navbar.tsx:22-53`, `src/context/NavbarThemeContext.tsx:22-77`, `src/components/LiquidGlassSurface.tsx:35-58`, `src/components/FloatingWhatsApp.tsx:21-109`
- **Mechanism:**
  - `Navbar.tsx` attaches a passive `window` `scroll` handler that calls `centerDockRef.current.getBoundingClientRect()` + `setDockRect(...)` **unconditionally on every scroll tick** (`L45`), forcing React state updates with a new `DOMRect` object during scroll!
  - `NavbarThemeProvider` (`NavbarThemeContext.tsx:22-41, 70`) attaches **both** an `IntersectionObserver` AND a `window` `scroll` listener running `document.querySelectorAll('[data-navbar-theme]')` + `getBoundingClientRect()` + `setTheme(currentTheme)` on every scroll tick.
  - Chrome DevTools Insights confirm the cost: **`ForcedReflow` = `213 ms` desktop (`167 ms` + `60 ms`), escalating to `2,770 ms` total reflow on `4x` CPU mobile** (`Layout update: 2,471 ms`, `Style recalculation: 1,012 ms`).
  - Meanwhile, the sticky `<canvas>` (`1440×900` or up to `3840×2160` at DPR `2`, styled with Tailwind `transition-transform duration-100` at `ScrollyHero.tsx:870` while also driven by GSAP/RAF) sits permanently beneath:
    1. `Navbar` (`LiquidGlassSurface` applying `backdrop-filter: blur(20px) url(#lg-nav-filter) brightness(1.08) saturate(1.4)` with SVG `<feDisplacementMap scale={-35}>`, plus nested `backdrop-blur-md` on active pill—`9` `backdrop-filter` elements counted live on `/`), and
    2. `FloatingWhatsApp` (`fixed z-40` animating `transform`, **`box-shadow`** (`tmrLiquidShadow`, non-composited!), expanding pulse ring `scale`/`opacity`, AND `backdrop-blur-2xl` on a continuous 60 FPS keyframe loop!).

---

## 4. Core Web Vitals & Performance Test Results

### 4A. Chrome DevTools MCP Traces & Audits (`/`, Live Production)

| Metric | Desktop `1440×900` (`1x` CPU, No Throttle) | Mobile `390×844` DPR `3` (`4x` CPU, Slow 4G) | Verdict |
|---|---|---|---|
| **LCP** | **`1,365 ms`** (TTFB `366 ms`, Render delay `999 ms`) | **`10,212 ms`** (TTFB `569 ms`, Render delay **`9,643 ms`**) | Mobile Critical (`>4.0 s`) |
| **LCP Element** | Hero `<h1>` (`THE ART OF CAR CARE.`) | Hero `<h1>` (`THE ART OF CAR CARE.`) | Occluded by `!isFirstFrameLoaded` `z-50` overlay |
| **CLS** | `0.00` | `0.01` | Pass |
| **RenderBlocking Savings** | `261 ms` (Google Fonts 8-family CSS + `index-B91ypwNb.css`) | `107 ms` | Optimization target |
| **ForcedReflow** | **`213 ms`** (`167 ms` across `765/765` nodes + `60 ms`) | **`2,770 ms`** (Layout **`2,471 ms`** + Style **`1,012 ms`** across `1,086` els) | Major main-thread bottleneck |
| **Max Critical Path Latency** | `1,345 ms` | **`10,345 ms`** | Driven by JS/CSS + hero/fonts waterfall |
| **ImageDelivery Savings** | `106.3 kB` (two `1024×341` logo PNGs shown at `~180×60`) | Measured | Subpages waste multi-MB (see Sec. 5) |
| **DOMSize** | `614` elements, max depth `17` | Measured | Elevated further on `/products` (`2,812` els) |
| **Lighthouse Scores** | Acc **`96`** \| BP **`100`** \| SEO **`100`** \| Agent **`50`** | Acc **`96`** \| BP **`100`** \| SEO **`100`** \| Agent **`50`** | `54` passed, `4` failed (`113` total checks) |

### 4B. Playwright CDP Scenario Results (`audit_hero_perf.mjs`, Live `/`)

| Scenario | Scroll Input & Conditions | End `scrollY` / Frame (`expected`) | Avg FPS / p50 / p95 / Max Frame ms | Dropped `>33ms` / Stalls `>50ms` (`>100ms`) | Trace `Decode Image` | Trace `UpdateLayoutTree` / `Paint` / `RasterTask` | Long Tasks `>50ms` (Max ms) |
|---|---|---|---|---|---|---|---|
| **1. Slow Scroll** (`1440×900`) | `40 × 40 px` wheel (`1,600 px`) | `y=138` / `frame 35` (`35`) | **`46.4`** / `16.7` / `33.4` / `83.4` | `15` / `6` (`0`) | `35` calls / **`2,026.86 ms`** (max `79.75`) | `236.97 ms` / `84.99 ms` / `586.64 ms` | `1` (`64.7 ms`) |
| **2. Fast Scroll Burst** (`1440×900`) | `40 × 250 px` wheel (`10,000 px`) + `8 s` settle | **`y=289` / `frame 74`** (flat `8,000 ms`) | `59.1` / `16.7` / `16.8` / `66.6` | `2` / `2` (`0`) | `40` calls / **`1,650.70 ms`** (max `52.66`) | `595.11 ms` (`675`) / `253.22 ms` / `1,531.04 ms` | `3` (`83.1 ms`) |
| **3. Up/Down Oscillation** (`1440×900`) | `4 × (15×120 + 15×-120)` wheel | `y=270` / `frame 69` (`up-0/1/2` hit `revGate`) | **`46.3`** / `16.7` / `49.9` / `83.4` | **`42`** / `12` (`0`) | `181` calls / **`9,374.39 ms`** (max `79.78`) | `481.64 ms` / `196.94 ms` / `1,430.79 ms` | `3` (`95.6 ms`) |
| **4. Full-Page & Return** (`1440×900`) | `120 × 120 px` down (`14.4k px`) + `120 × -120 px` up | Peak bottom `y=860` / `frame 220`; End `0` | **`54.0`** / `16.7` / `33.3` / `200.0` | **`35`** / `12` (`1`) | `332` calls / **`15,804.69 ms`** (max `75.65`) | `1,315.80 ms` (`1,305`) / `495.08 ms` / `3,424.81 ms` | `6` (`111.4 ms`) |
| **5. Mobile Touch + 4x CPU + Slow 4G** (`390×844`) | Touch swipe steps (`10` swipes) | **`y=70` / `frame 13`** (`dest=19`, `gap=6`) | **`7.5`** / `50.0` / **`533.4`** / **`2,150.0`** | **`244`** / `207` (**`143`**) | `12` calls / **`1,952.61 ms`** (max **`1,382.59`**) | **`5,929.75 ms`** / **`3,199.29 ms`** / `505.33 ms` | **`194`** (**`1,834.2 ms`**) |

### 4C. Additional Playwright Checks (`hero_perf_results.json` & `sitewide_audit_results.json`)
- **`PageDown` Jump Desync:** Jumping to `scrollY = 1,574 px` (`rawProgress = 0.3498`) yielded expected frame `403`, but `displayedFrame = 32` & `destinationFrame = 32` (**`371` frames behind**).
- **Repeated Hero Sweeps Memory Check (`3 × 1,440 px` down/up sweeps):** V8 `usedJSHeapMB` stayed flat at **`9.54 MB`**, while `decodedCacheSize` ramped cleanly **`5 -> 13 -> 16 -> 37 -> 41 -> 45 -> 48`** (confirming no V8 JS object leak; the `~379.7 MiB` decoded `ImageBitmap` weight sits off-heap in GPU/Skia bitmap memory and triggers frequent GPU/Skia allocation + eviction churn instead).
- **Resize Stability (`1920×1080`, `1366×768`, `768×1024`):** Canvas backing dimensions updated to exact `1920×1080`, `1366×768`, `768×1024` at `DPR=1`, with `0` horizontal overflow (`scrollWidth === innerWidth`).
- **`prefers-reduced-motion: reduce`:** At `scrollY = 1200 px`, `rawProgress = 0`, `displayedFrame = 0`, `gateScrollY = 0` (no Lenis scroll clamp blocking the user; hero headline remains visible, canvas locked cleanly on frame 0).

---

## 5. Website-Wide Code & Asset Findings

### 5A. Initial Network Contention on `/` (`hero_perf_results.json`)
Despite `ScrollyHero` attempting to dedicate concurrency (`MAX_CONCURRENT_FETCHES = 4`) to frame 1–16, a cold desktop visit opened **10 non-hero heavy media requests alongside initial mount**:
- `/videos/cta/cta-cinematic.mp4` (**`19,452,658 B` / `19.0 MB`**, `206`, triggered by `FinalCtaSection.tsx:21-23` `videoRef.current.play()` on mount!)
- `/images/manifesto/manifesto-editorial.webp` (**`1,996,687 B` / `1.95 MB`**)
- `/images/gallery/team/tmr-ai-car-care-technician-door-jamb-cleaning.png` (`967,701 B`)
- `/images/gallery/team/tmr-ai-car-care-full-detailing-team.png` (`927,565 B`)
- `/images/gallery/workshop/tmr-ai-car-care-wash-bay-ramp.jpg` (`437,433 B`)
- `/images/gallery/workshop/tmr-ai-car-care-workshop-innova-xuv700-bay.jpg` (`256,771 B`)
- `/images/ppf/ppf-surface.webp` (`124,104 B`), `/images/process/polisher-object.webp` (`122,610 B`), plus both logo PNGs (`54.99 KB` + `54.72 KB`).

### 5B. Non-Hero Media Weight Audit (`157` files = `147.34 MB` outside `hero-sequence/`)
- **10 MP4 Video Files (`51.9 MB` total):**
  - `/videos/cta/cta-cinematic.mp4` (`18,996.7 KB`), `/videos/approach/approach-cinematic.mp4` (`10,551.5 KB`), `/videos/products/products-paint-correction-practice.mp4` (`4,849.1 KB`), `/videos/services/sun-control.mp4` (`2,721.2 KB`), `/videos/about/about-belief-cinematic.mp4` (`2,683.6 KB`), `/videos/services/detailing.mp4` (`2,683.6 KB` — **exact byte-size duplicate `2,748,049 B`** of `about-belief-cinematic.mp4`!), `/videos/services/ppf.mp4` (`2,600.2 KB`), `/videos/services/accessories.mp4` (`2,514.0 KB`), `/videos/services/ceramic-coating.mp4` (`2,505.7 KB`), `/videos/services/car-wash.mp4` (`2,430.1 KB`).
- **25 Largest Uncompressed Still Images (`~1.96–2.87 MB` EACH):**
  - `/images/services/car-wash/car-wash-stitch-05.jpg` (`2,869.9 KB`), `...-06.jpg` (`2,750.5 KB`), `...-03.jpg` (`2,616.3 KB`), `...-01.jpg` (`2,595.4 KB`), `/images/protection/protection-hero.webp` (`2,524.9 KB`), `/images/services/ppf/ppf-detail.jpg` (`2,486.8 KB`), `ceramic-hero.jpg` (`2,478.9 KB`), `ppf-hero.jpg` (`2,463.4 KB`), `sun-control-detail.jpg` (`2,453.5 KB`), `ceramic-detail.jpg` (`2,370.6 KB`), `accessories-detail.jpg` (`2,369.2 KB`), `ppf-feature.jpg` (`2,366.7 KB`), `ceramic-feature.jpg` (`2,283.1 KB`), `accessories-hero.jpg` (`2,277.3 KB`), `/images/process/reveal.webp` (`2,194.8 KB`), `/images/services-hero-gloss.jpg` (`1,869.6 KB` / `1,914,424 B`), etc.
- **Unreferenced asset on disk:** `/favicon.png` (`30,228 B` / `29.5 KB`) is unreferenced in `index.html` or `src/`.

### 5C. Non-Hero Components & Dead/Leaking Rendering Loops
1. **`ServiceIndexStage.tsx` (`src/sections/services/ServiceIndexStage.tsx:361-382, 492-502`):**
   - Renders **6 hidden `<video>` tags** with no `preload="none"`, triggering multi-MB media preloads on `/services` (causing **`36,078.1 KB` / `35.23 MB`** page weight!).
   - Runs an infinite `requestAnimationFrame(render)` loop uploading both `prevVid` and `currVid` via `gl.texImage2D` every frame while onscreen—even after transition (`progress === 1.0`).
   - Dependency array `[activeIndex, prevIndex]` re-creates WebGL shaders, program, vertex buffers, and textures on **every hover/click index change**, while the cleanup (`L378-381`) **only cancels `rAF` and `IntersectionObserver`**, leaking GPU WebGL buffers/programs/textures!
2. **`ServicesLiquidHeroCanvas.tsx` (`260-317`) & `PpfInteractiveSurface.tsx` (`235-305`):**
   - Both run unconditional infinite `60 FPS` `requestAnimationFrame` loops whenever intersecting—even at zero mouse velocity (`hoverValue = 0`)!
   - `ServicesLiquidHeroCanvas` has **no `<img>`/CSS fallback behind `<canvas>` while `services-hero-gloss.jpg` (`1.87 MB`) loads**. As captured visually in `services_mobile_390.png`, mobile visitors initially see a **pure `#000000` empty hero background** behind "SERVICES"!
   - Neither deletes GPU WebGL programs/textures/buffers in `useEffect` cleanup.
3. **`ProductsPage.tsx` (`src/pages/ProductsPage.tsx:881-917`):**
   - `infiniteProducts` clones the filtered array `3x`, rendering **`2,812` DOM nodes** and **`201` `<img>` tags** (`107` oversized, `201` missing `width`/`height`, zero `loading="lazy"`).
4. **Unused Code & Dependencies:**
   - `package.json` lists `three` (`0.185.1`) and **`@types/three` (`0.185.4`) inside runtime `dependencies`** (though Vite tree-shakes `three` out of `dist/assets/index-FxbeB2w5.js`).
   - `src/sections/home/HeroSection.tsx`, `src/sections/home/StandardSection.tsx` (references an external `lh3.googleusercontent.com` AI URL on `L87`), and `src/sections/home/TestimonialsSection.tsx` are unused by `HomePage.tsx`.
5. **`Logo.tsx` (`6-7, 27-43`):** Simultaneously mounts two **`1024×341`** PNGs (`~55 KB` each) in both `Navbar` and `Footer` (`4` logo `<img>` elements per route at `175×48 px` / `185×50 px`), and switches `LOGO_LIGHT_TRANSPARENT_SRC` / `LOGO_DARK_TRANSPARENT_SRC` invertedly between `-dark.png` and `-light.png`.

---

## 6. Functional Testing Results (Across All 16 Audited Routes)

### 6A. Route-by-Route Telemetry Matrix (`1440×900`, `sitewide_audit_results.json`)

| Route | Load (`ms`) | Requests | Transferred (`KB`) | DOM Nodes | Imgs (`Missing Dims` / `Oversized`) | JS/Net Errors |
|---|---|---|---|---|---|---|
| `/` | `2,444` | `7` (`load` snapshot) | `801.3` | `640` | `19` (`19` / `0`) | `0` |
| `/services` | `5,370` | `32` | **`36,078.1`** | `579` | `15` (`15` / `10`) | `0` |
| `/services/car-wash-cleaning` | `4,732` | `18` | **`17,390.8`** | `545` | `8` (`8` / `5`) | `1` aborted (`detailing.mp4`) |
| `/services/detailing-paint-care` | `2,396` | `14` | `7,171.4` | `447` | `6` (`6` / `4`) | `0` |
| `/services/ceramic-coating` | `1,516` | `13` | `5,034.5` | `428` | `6` (`6` / `4`) | `0` |
| `/services/ppf-paint-protection` | `1,434` | `13` | `5,135.2` | `505` | `6` (`6` / `4`) | `0` |
| `/services/sun-control-films` | `1,618` | `12` | `4,814.5` | `482` | `6` (`6` / `4`) | `0` |
| `/services/car-accessories` | `1,503` | `13` | `4,831.5` | `432` | `6` (`6` / `4`) | `0` |
| `/products` | `1,425` | `43` | `4,465.2` | **`2,812`** | **`201`** (`201` / **`107`**) | `0` |
| `/products/3m-perfect-it-ex-ac-rubbing-compound` | `2,513` | `47` | **`7,943.0`** | `453` | `8` (`8` / `8`) | `1` aborted (`products-paint-correction-practice.mp4`) |
| `/gallery` | `1,435` | `24` | `4,940.6` | `849` | `36` (`36` / `9`) | `0` |
| `/about` | `2,431` | `30` | **`10,026.3`** | `435` | `9` (`9` / `4`) | `0` |
| `/contact` | `1,521` | `18` | `2,285.7` | `469` | `5` (`5` / `4`) | `0` (`5` orphaned inputs) |
| `/privacy-policy` | `1,517` | `17` | `319.3` | `418` | `4` (`4` / `4`) | `0` |
| `/terms` | `1,522` | `16` | `317.9` | `425` | `4` (`4` / `4`) | `0` |
| `/this-route-does-not-exist-404` | `1,528` | `16` | `317.9` | `297` | `4` (`4` / `4`) | `0` |

### 6B. Interactive Flows & Functional Bugs Observed
- **Working Flows Tested Live:**
  - Desktop MegaMenu opens cleanly on hover over `/services` (`desktopMegaMenuVisible: true`).
  - Mobile drawer opens (`document.body.style.overflow === 'hidden'`) and closes cleanly on `390×844`.
  - Contact FAQ accordion (`#faq-btn-1`) toggles `aria-expanded` cleanly; empty form fails HTML5 validation (`formValidWhenEmpty: false`, `nameRequired: true`).
  - Gallery category filter (`WORKSHOP`) filters cards (`28 -> 6`) and opens lightbox modal (`lightboxOpen: true`, confirmed visually in `gallery_lightbox.png`: navbar hidden properly, prev/next/close visible).
  - `/products` search (`M210` -> `3` matches) and empty state (`zzzznonexistent` -> `Reset` button rendered) work properly.
- **Confirmed Functional Defects:**
  1. **Invalid Product Slugs Silently Fall Back Instead of 404 (`ProductDetailPage.tsx:13`):** Navigating to `/products/invalid-non-existent-sku` renders **`3M™ PERFECT-IT™ EX AC RUBBING COMPOUND (PN 36060)`** with HTTP `200` and canonical `.../products/3m-perfect-it-ex-ac-rubbing-compound` (`invalidProductSlugFallback` verified in Playwright).
  2. **`18` Raw `<a href="/...">` Internal Route Links Force Full Page Reloads:** Instead of `<Link to="...">`, raw `<a href="/services/...">` anchors appear in `CeramicCoatingPage.tsx:73,364`, `ContactPage.tsx:92,95,98,101,114,127,140,153`, `DetailingPage.tsx:40,72,76,385,393`, `PpfPage.tsx:76,475`, and `SunControlFilmsPage.tsx:94`—triggering full cold reloads of the `936 KB` SPA + `19 MB` homepage CTA video fetch if returning to `/`.
  3. **Malformed FAQ Object IDs:** `CeramicCoatingPage.tsx:81` uses `id: "faq-[#duration]"` and `DetailingPage.tsx:67` uses `id: "faq-[#ceramic]"` (literal `[#...]` leftover tokens).
  4. **Artificial `480 ms` Navigation Curtain (`PageTransition.tsx:26-40`):** Every client-side `<Link>` transition covers the screen with a fixed `z-[9999]` `#090909` fake loading bar overlay for `480 ms` even though all routes are bundled locally in RAM.
  5. **Post-Async Popup Window (`ContactPage.tsx:247`):** Calls `window.open(url, '_blank')` after `await fetch('/api/contact')`, outside synchronous user-gesture activation, making WhatsApp auto-launch vulnerable to popup blockers on iOS Safari and desktop browsers (though `SubmissionSuccessState` provides a fallback button).
  6. **Maps Embed Lazy Paint (`contact_desktop.png`) vs Lenis CSS:** Google Maps `<iframe>` on `/contact` had `computedPointerEvents: "auto"` (so `.lenis.lenis-smooth iframe { pointer-events: none }` in `index.css:85` is dead CSS with Lenis `1.3.26`), while `loading="lazy"` left the map box blank briefly when jumped directly into view.
  7. **External Links Check (`GET` status codes):**
     - `instagram.com/tmraicarcare/`: `200`; `facebook.com/...`: `301`; `youtube.com/@tmrcarcare`: `301 -> www.youtube.com`; `maps.app.goo.gl/...`: `302 -> Google Maps place`; `wa.me/919655626217`: `302 -> api.whatsapp.com`; `meguiarsdirect.com/`: `200`; `wuerth.in/`: `301 -> eshop.wuerth.in`; `3m.com/`: `403` (Akamai/bot WAF); **`3mtamilmani.com/`: `406` (`Not Acceptable`)** to non-browser Node fetch headers (`ExternalProductSalesSection.tsx:4` store CTA—recommend browser/cPanel WAF verification).

---

## 7. Mobile & Cross-Viewport Responsiveness Audit

### `9`-Viewport × `8`-Route Responsive Matrix (`360×800` through `1920×1080`)

| Viewport (`W×H`) | Routes Tested (`8`) | Horizontal Overflow (`overflowX`) | Small Tap Targets (`<40px` on Mobile/Tablet) | Key Visual / UX Observation |
|---|---|---|---|---|
| `mobile-360` (`360×800`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 360`) | **`18–29`** per route | CTA links (`h=22px`) & footer nav/service links (`16–33px`) below `40–44px` |
| `mobile-375` (`375×812`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 375`) | **`18–30`** per route | Same small tap targets; `/services` black hero canvas pre-load |
| `mobile-390` (`390×844`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 390`) | **`18–30`** per route | Simulated `4x` CPU hero touch scroll collapses to **`7.5 FPS`**; LCP **`10.21 s`** |
| `mobile-414` (`414×896`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 414`) | **`18–30`** per route | Clean column stacking; hero headline readable |
| `tablet-768` (`768×1024`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 768`) | **`18–28`** per route | Shows mobile trigger + pill indicators in `ProcessTheatreSection` |
| `laptop-1024` (`1024×768`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 1024`) | Desktop layout (`lg:`) | Desktop pill dock appears at `lg:` (`1024px`) |
| `laptop-1366` (`1366×768`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 1366`) | Desktop layout | Notice `ProcessTheatreSection.tsx:165` uses conflicting `max-h-[42vh] max-h-[420px]` |
| `desktop-1440` (`1440×900`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 1440`) | Desktop layout | Primary audit baseline; MegaMenu & 4-col Footer crisp |
| `desktop-1920` (`1920×1080`) | All `8` (`navOk: true`) | **`0 / 8`** (`scrollWidth = 1920`) | Desktop layout | Sticky hero canvas scales up cleanly (`1920×1080` DPR `1`) |

**Mobile-Specific Measured Defects:**
- `hero_mobile_390_scrolled.png`, `hero_desktop_1440_init.png`, `hero_desktop_1440_after_slow.png`, `hero_reduced_motion.png`, and `services_mobile_390.png` were visually inspected: hero typography stays within viewport margins with crisp readability on `/`, whereas `/services` at `390×844` initially paints an **untextured solid `#000000` canvas box** while `1.87 MB` `services-hero-gloss.jpg` loads.
- Mobile tap target inspection on `/` (`390×844`) identified exact sub-`40px` elements: inline footer nav links (`58–90×16px`), footer tel link (`114×20px`), footer service links (`350×33px`), and editorial CTA links (`214–289×22px`).

---

## 8. Accessibility Audit (`WCAG 2.1 AA`, Keyboard, ARIA & Lighthouse `96`)

| Finding | Severity | Exact Location & Measured Evidence |
|---|---|---|
| **Orphaned `<label>` Form Inputs (`5` controls)** | `P1` | `ContactPage.tsx:464-536` — Name, Phone, Vehicle `input`s, `select`, and `textarea` lack `htmlFor`/`id` or `aria-label` (ironically, only the hidden honeypot at `L541-543` has `htmlFor`/`id`). Screen readers announce unlabeled inputs; clicking labels fails to focus controls. |
| **Insufficient Color Contrast (`6+` elements on `#f6d9e2`)** | `P1` | `ProcessTheatreSection.tsx:113-162` (`div.sticky` at `rgb(246, 217, 226)`): Lighthouse flagged `#FF4B00` on `#f6d9e2` = **`2.54`** (`< 4.5:1` for `STUDIO RECEPTION & INITIAL PROTOCOL`, `< 3:1` for large `"01"` step indicators), `text-black/30` (`#ac989e`) = **`2.05`**, `text-black/35` (`#a08d93`) = **`2.37`**, and mobile pill `text-black/40` on `#ddc3cb` = **`2.64`**. |
| **Label-Content-Name Mismatch (`4` CTA Links)** | `P2` | `ScrollyHero.tsx:911`, `PpfSection.tsx` CTA, `TransformationSection.tsx:73`, `GalleryShowcaseSection.tsx:108` — `aria-label` (e.g. `"Explore TMR self-healing paint protection film packages"`) omits the visible label text (`"EXPLORE PPF"`), failing WCAG 2.5.3 Label in Name (voice control activation). |
| **Non-Semantic Interactive `<div>` Elements** | `P2` | `ProcessTheatreSection.tsx:103-110` — desktop step rows use `<div onClick={...}>` with no `<button>`, `role="button"`, `tabIndex={0}`, or `onKeyDown` handler, making them unreachable by keyboard. |
| **Heading Level Skipped (`H1 -> H3`)** | `P2` | `ProductsPage.tsx:463-534` — Hero `<h1>` jumps directly to `<h3>` feature columns without an `<h2>`. |
| **Missing `aria-expanded` on Mobile Menu Button** | `P2` | `Navbar.tsx:243-249` — Toggle button exposes `aria-label` but omits `aria-expanded={isMobileOpen}` (`null` in Playwright check). |
| **Screen-Reader Word Concatenation in Stacked `H1`s** | `P3` | `AboutPage.tsx:150-156` reads as `"BUILTAROUNDTHE craft."`, `CarWashPage` reads `"...CLEANINGin tiruppur."`, and `ProductsPage.tsx:463-470` reads `"...DetailingProducts..."` because `span.block` elements lack trailing whitespace. |
| **Mobile Touch Target Heights (`<44px`)** | `P2` | Footer navigation/service links (`16–33px`), some editorial CTAs (`22px` height when `py-2 min-h-[44px]` is omitted, e.g., `GalleryShowcaseSection.tsx:109`). |

---

## 9. SEO & Crawlability Audit

- **`robots.txt` & `sitemap.xml`:** Both return HTTP `200 OK` (`public/robots.txt` permits `/` and disallows `/api/`, `/admin/`, referencing `Sitemap: https://tmraicarcare.com/sitemap.xml`; `public/sitemap.xml` lists canonical `https://tmraicarcare.com/...` URLs for `/` + services + products + gallery/about/contact/legal). Canonical mismatch from earlier (`tmrcarcare.com`, which now returns `ENOTFOUND` in DNS!) has been resolved cleanly.
- **Confirmed SEO Gaps:**
  1. **Pure CSR Metadata (`vercel.json:14-19`):** All non-`/api/` routes rewrite to the static `dist/index.html` containing homepage `<title>`, `<meta name="description">`, `<link rel="canonical" href="https://tmraicarcare.com/">`, and `/` `AutoRepair`/`LocalBusiness` JSON-LD. Non-JS crawlers (social preview scrapers, `curl`, WhatsApp/LinkedIn/X cards, lightweight bots) receive homepage metadata on every subpage.
  2. **Stale `og:url` & `og:title` Across SPA Routes (`15 / 16` Routes):** Every route except `/gallery` leaves `meta[property="og:url"]` pointing to `"https://tmraicarcare.com/"`, and service/contact/legal pages leave `og:title` pointing to the homepage string (`sitewide_audit_results.json`).
  3. **Soft `404` Returning HTTP `200 OK` + Homepage Canonical (`NotFoundPage.tsx`, `vercel.json`):** `/this-route-does-not-exist-404` responds HTTP `200` and retains `<link rel="canonical" href="https://tmraicarcare.com/">` alongside client-injected `noindex, follow`—plus breaks JSON fetches like `/ard-manifest.json` (`Lighthouse` `ard-schema` failed with `Unexpected token '<', "<!doctype "...`).
  4. **Invalid Product Slug Serves Duplicate Content (`ProductDetailPage.tsx:13`):** `/products/invalid-non-existent-sku` renders the first product (`3M™ Perfect-It™ EX AC Rubbing Compound`) with HTTP `200` and canonical URL `.../3m-perfect-it-ex-ac-rubbing-compound`.
  5. **Canonical Tag Deletion on Unmount (`CarWashPage.tsx:34-37`):** Unmounting `/services/car-wash-cleaning` calls `can.remove()`, temporarily stripping `<link rel="canonical">` during route transitions.
  6. **Duplicate & Conflicting JSON-LD Entities:** `index.html` (`AutoRepair`/`LocalBusiness`, `priceRange: "₹₹₹"`, `logo: .../tmr-ai-car-care-logo.png`) remains in `<head>` permanently when navigating, stacking with `HomePage.tsx` (`AutomotiveBusiness`, `"TMR AI Car Care Studio Tiruppur"`, `priceRange: "$$"`, `logo: ...-dark.png`), `AboutPage`, `ProductsPage`, and `GalleryPage` (`ImageGallery.image` also includes relative `/images/...` paths at `L708` instead of `https://tmraicarcare.com/...`).

---

## 10. Security, Privacy & Backend (`/api/contact`) Audit

### Backend Endpoint Review (`api/contact.ts`)
1. **Stored/Email HTML Injection via Unescaped Interpolation (`api/contact.ts:158-176`):** User inputs (`trimmedName`, `trimmedPhone`, `trimmedVehicle`, `trimmedService`, `trimmedMessage`) are interpolated raw into HTML email markup (`<td>${trimmedMessage}</td>`, `<a href="tel:${trimmedPhone}">`), and `trimmedName` is placed in the Resend email `subject`. A malicious payload renders raw HTML/links inside the recipient studio email client.
2. **Broken Allowlist Boolean Logic (`api/contact.ts:95`):**
   ```ts
   if (!trimmedService || (!allowedServices.includes(trimmedService) && trimmedService.length > 100))
   ```
   Using `&&` instead of `||` means **any arbitrary string under 100 characters bypasses `allowedServices` validation!**
3. **Ephemeral In-Memory Rate Limit & Spoofable IP (`api/contact.ts:14-49`):** `rateLimitMap` resets on every serverless cold start / concurrent Vercel Lambda instance and never prunes expired keys; `x-forwarded-for` is trusted directly (`split(',')[0]`) without CAPTCHA/Turnstile or `Origin` checking.
4. **Upstream Error Reflection (`api/contact.ts:218-223`):** Propagates raw `errorData?.message` from Resend REST responses directly to the public JSON response.

### HTTP Security Headers & Dependencies (`sitewide_audit_results.json`, `npm audit`)
- **Missing Security Headers on `/`:** Live response includes `strict-transport-security: max-age=63072000` (Vercel default) + `HTTP/www -> apex 308`, **but returns `null` for:**
  - `Content-Security-Policy`
  - `X-Frame-Options` (or `frame-ancestors`)
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy`
  - `Permissions-Policy`
- **Permissive CORS on Static Assets:** Vercel edge serves `/`, `/assets/*`, `/robots.txt`, `/sitemap.xml` with `access-control-allow-origin: *` (`/api/contact` returns `null` ACAO).
- **`npm audit` (`5` total advisories: `2 High`, `3 Moderate`):**
  - **High:** `vite <=6.4.3` (Windows `launch-editor` escapes & dev server `fs.allow` / cross-origin middleware advisories—dev/build time); `source-map-js 1.0.0–1.2.1` (DoS via indexed source-map offsets).
  - **Moderate:** `react-router-dom 6.0.0-alpha.0–7.17.0` + `react-router 6.0.0–7.17.0` (`GHSA-jjmj-jmhj-qwj2`, `GHSA-wrjc-x8rr-h8h6` open redirect via backslash in `<Link>`/`useNavigate`, `GHSA-337j-9hxr-rhxg`); `postcss-selector-parser <6.1.5`.

---

## 11. Build, Bundle & Deployment Configuration Audit

- **TypeScript (`npx tsc --noEmit`):** Exits cleanly with code **`0`** (`0` type errors).
- **Production Bundle (`dist/assets/`):**
  - `index-FxbeB2w5.js`: **`958,593 B` (`936.1 KB`, `957,409 B` min)** — single monolithic bundle with **zero dynamic imports / `React.lazy()` code splitting** (`16` pages + `productsData` catalog + `GalleryPage` data + GSAP + Lenis + `react-compare-slider` loaded upfront on `/`).
  - `index-B91ypwNb.css`: **`105,852 B` (`103.4 KB`)**, render-blocking in `<head>`.
- **Vercel Caching Misconfiguration (`vercel.json` vs Live Headers):**
  - `vercel.json` only sets `Cache-Control: public, max-age=31536000, immutable` on `/hero-sequence/(.*)`.
  - Live HTTP checks confirm **`/assets/index-FxbeB2w5.js`**, **`/assets/index-B91ypwNb.css`**, **`/images/protection/protection-hero.webp`**, and **`/videos/cta/cta-cinematic.mp4`** are all served with **`Cache-Control: public, max-age=0, must-revalidate`**—forcing conditional edge revalidation on every repeat visit despite Vite content hashes!
- **Vercel CLI & DNS Status:** Deployment `tmraicarcare-w7iefu5d2-balashanmugam-ss-projects-171c4097.vercel.app` (`Ready`, `45s` build, `2 vCPU / 8192 MiB`), lambda `GET /api/contact` logs confirmed `405` cleanly. `vercel inspect` notes external GoDaddy nameservers (`ns59.domaincontrol.com`, `ns60.domaincontrol.com`) pointing `tmraicarcare.com` cleanly at Vercel edge, though `vercel` CLI flags external NS config status (`☓`).

---

## 12. Complete Issue Register (`P0`–`P3` — Every Verified Finding)

### 1. `P0-01` — Hard 1-Frame/rAF Playhead Ceiling & `MAX_LEAD = 12` Clamp Freeze Hero Playback Behind Scroll
- **Issue ID:** `P0-01`
- **Title:** Sequential 1-Frame/rAF Ceiling + `boundedDest` Truncation Freeze Hero Sequence Behind Scroll
- **Severity:** `P0`
- **Category:** Hero Engine / Animation Synchronization
- **Affected Page(s) / Component(s):** `/` — `ScrollyHero` (`ScrollyHero.tsx`)
- **Exact File Path & Line Number(s):** `src/sections/home/ScrollyHero.tsx:373-389, 457-459, 820-833`
- **Evidence / Metrics:** At `scrollY = 1280` (`rawProgress = 0.3497`, expected ~`402`), live `__TMR_HERO_TELEMETRY__()` showed `displayedFrame: 72, destinationFrame: 72, playheadGap: 0`. In Playwright `pageDownDesyncCheck` (`scrollY = 1574`, expected `403`), `displayedFrame = 32` (`-371` frames behind). Minimum theoretical traversal = `960 / 60 = 16.0 s`.
- **Symptoms Observed:** Hero frames lag behind slow/fast scroll and freeze permanently at `cur + 12` when scrolling pauses after jumps (`PageDown`, scrollbar drag, fast touchpad).
- **Technical Root Cause:** `advanceOneFrameIfPossible` only increments `next = current + direction` (`1` frame per rAF), while `onUpdate` clamps `destinationFrameRef.current = Math.min(cur + 12, Math.max(cur - 12, dest))`, discarding the true target frame whenever `onUpdate` stops firing.
- **User & Business Impact:** Users perceive a broken, unresponsive flagship hero (`0` response to scroll position after flicks) and must wait >=16 s of continuous scrolling to reach section 2.
- **Recommended Fix:** Replace the `960`-frame sequential WebP state machine with velocity/progress-direct rendering of a lightweight video stream (`<video>` seek / WebCodecs) or a ~`120`–`180` frame keyframe sequence that maps `scrollProgress` -> `targetFrame` directly without `MAX_LEAD` truncation or 1-frame-per-rAF throttling.
- **Concrete Verification Method:** Jump `scrollY` to `25%`, `50%`, `75%` via `PageDown` and `mouse.wheel`; assert `Math.abs(displayedFrame - expectedFrameForScroll) <= 2` within `250 ms` of settle.
- **Effort Estimate:** `L` (with Option A/B refactor) / `M` (to remove `MAX_LEAD` clamp)
- **Risk / Regression Notes:** Removing `MAX_LEAD` without replacing 960 separate uncached WebPs increases HTTP cache-miss stalls; pair with asset reduction (`P0-03`).
- **Priority Order:** `1`

### 2. `P0-02` — Lenis `virtualScroll` Backpressure Clamping Physically Locks Wheel/Touch Scrolling
- **Issue ID:** `P0-02`
- **Title:** Resource-Aware Backpressure Overwrites `lenis.targetScroll` & Cancels Wheel Input
- **Severity:** `P0`
- **Category:** Hero Engine / Scroll Physics
- **Affected Page(s) / Component(s):** `/` (`ScrollyHero` + `RootLayout`)
- **Exact File Path & Line Number(s):** `src/sections/home/ScrollyHero.tsx:126-172, 717-719`; `src/layouts/RootLayout.tsx:85-169`
- **Evidence / Metrics:** `40 × 250 px` fast wheel (`10,000 px`) moved page only to **`scrollY = 289 px` (`frame 74`)** and stalled `8,000 ms`. `240 × 120 px` (`28,800 px`) reached only **`860 px` (`frame 220`)** out of `18,748 px` page height. `3` identical `1,440 px` sweeps moved inconsistently (`43 px -> 155 px -> 203 px`).
- **Symptoms Observed:** Scrolling feels heavy, sluggish, resisted, or completely stuck; fast wheel swipes barely advance the page.
- **Technical Root Cause:** `updateScrollBackpressure` caps `maxScrollY` to ~`12–20` frames (`~47–78 px`) ahead of `displayedFrame`, forcing `lenis.targetScroll` backward and calling `data.event.preventDefault(); return false;` in Lenis `virtualScroll` alongside duplicate non-passive `wheel`/`touchmove` listeners in `ScrollyHero`.
- **User & Business Impact:** Breaks native browser/trackpad scroll momentum, causing user frustration and high bounce rate on landing.
- **Recommended Fix:** Eliminate `setHeroBackpressure`, `heroCompletionGate`, `heroReverseGate`, and non-passive `window` wheel/touch hijacking; let native/Lenis scroll run unthrottled while syncing visual media cleanly to `ScrollTrigger` progress (rendering nearest decoded keyframe or seeked video frame on miss).
- **Concrete Verification Method:** Dispatch `10,000 px` wheel burst over `1.5 s` in Playwright; confirm `window.scrollY` reliably crosses `gateScrollY` (`>= 3750 px`) into `ManifestoSection` without cancelled wheel events.
- **Effort Estimate:** `M`
- **Risk / Regression Notes:** Nearest-frame or video-poster fallback must handle slow networks gracefully so rapid scroll jumps never show blank black canvas frames.
- **Priority Order:** `2`

### 3. `P0-03` — `960` Full-HD WebP Assets (`150.22 MB` / `7.91 MiB` Decoded Each) Saturate Decode CPU & GPU/Bitmap Memory
- **Issue ID:** `P0-03`
- **Title:** Oversized `960`-Frame `1920×1080` WebP Pipeline Causes `9.37–15.80 s` Decode Thrash & LRU Churn
- **Severity:** `P0`
- **Category:** Hero Assets / Decoding & Memory
- **Affected Page(s) / Component(s):** `/` — `public/hero-sequence/*.webp`, `ScrollyHero`
- **Exact File Path & Line Number(s):** `public/hero-sequence/frame-0001.webp`..`frame-0960.webp`; `src/sections/home/ScrollyHero.tsx:9-20, 74-123`
- **Evidence / Metrics:** `960` unique files = `150.22 MB` (`160.23 KB` avg), 100% `1920×1080` (`7.91 MiB` decoded RGBA each; `~379.7 MiB` desktop `48`-frame cache). Full scroll trace: **`332` `Decode Image` calls / `15,804.69 ms`** (`111.4 ms` max long task); oscillation trace: **`181` decodes / `9,374.39 ms`** at `46.3 FPS`; mobile (`32`-cap guard at `L113` actually protects up to `39` frames!).
- **Symptoms Observed:** Choppy playback (`46.3 FPS` desktop, `7.5 FPS` mobile), repeated stalls (`194` long tasks `>50 ms` on simulated mobile), high data transfer, constant re-decoding when reversing scroll direction.
- **Technical Root Cause:** 60fps-style frame count (`960` HTTP fetches for `~16 s` sequence) + serving unscaled `1920×1080` bitmaps to small mobile viewports + `48`-frame LRU eviction (`purgeDistantFrames` sorting `Map` keys on every arrival) forcing continuous eviction and re-decoding.
- **User & Business Impact:** Severe jank/stuttering, massive mobile cellular data burn (`up to 150 MB` per hero pass), battery drain, and compositor stalls on low/mid-tier devices.
- **Recommended Fix:** Migrate hero media to **Option A** (segmented/faststart H.264/HEVC/AV1 `<video>` or WebCodecs/MediaSource scrub) or **Option B** (`120–160` keyframe WebP sequence at `1280×720` desktop / `720×405` mobile, reducing total transfer by `90–95%`).
- **Concrete Verification Method:** Measure `Decode Image` trace total `< 400 ms` across oscillation/full scroll, total hero transfer `< 12 MB`, and `>= 55 FPS` on desktop / `>= 30 FPS` on `4x` CPU simulated mobile.
- **Effort Estimate:** `L`
- **Risk / Regression Notes:** H.264 intra-frame (`GOP = 1` or dense keyframes `keyint=2–4`) encoding is critical if using `<video>.currentTime` scrubbing so random reverse seeks are instantaneous.
- **Priority Order:** `3`

### 4. `P0-04` — Mobile Simulated Experience Collapses (`LCP 10,212 ms`, `7.5 FPS`, `2,770 ms` Forced Reflow)
- **Issue ID:** `P0-04`
- **Title:** Mobile Hero Render-Blocked LCP `10.2 s` (`9.6 s` Render Delay) & `7.5 FPS` Touch Scroll Collapse
- **Severity:** `P0`
- **Category:** Mobile Performance / LCP & Compositor
- **Affected Page(s) / Component(s):** `/` (`ScrollyHero.tsx` + `FinalCtaSection.tsx` + global listeners)
- **Exact File Path & Line Number(s):** `src/sections/home/ScrollyHero.tsx:882-889`; `src/sections/home/FinalCtaSection.tsx:21-23`; `src/components/GalleryRevealItem.tsx:116`
- **Evidence / Metrics:** Chrome DevTools `4x` CPU / Slow 4G (`390×844` DPR `3`): **`LCP = 10,212 ms`** (`TTFB 569 ms`, **render delay `9,643 ms`**), **`ForcedReflow = 2,770 ms`**, `Critical Path = 10,345 ms`. Playwright simulated touch scroll: **`7.5 FPS`**, `p95 = 533.4 ms`, `max = 2,150 ms`, `194` long tasks `>50 ms` (`max 1,834.2 ms`), `UpdateLayoutTree = 5,929.75 ms`, `Paint = 3,199.29 ms`.
- **Symptoms Observed:** Blank black loader locks mobile screen for ~10 s; touch swipes drop >80% of frames.
- **Technical Root Cause:** (1) `!isFirstFrameLoaded` `z-50` black overlay hides `<h1>` (`z-10`) until `frame-0001.webp` downloads + decodes; (2) `FinalCtaSection` downloads `19.0 MB` `cta-cinematic.mp4` on mount alongside un-lazy gallery PNGs (`2.6 MB`), starving `frame-0001.webp` bandwidth; (3) per-scroll `getBoundingClientRect()` forced layout + fixed glass SVG filters choke mobile rasterizer.
- **User & Business Impact:** Mobile visitors on Indian 4G networks face a ~10 s black splash screen and nearly unusable scroll jitter.
- **Recommended Fix:** Remove `z-50` splash overlay (render `<h1>` and lightweight `<picture>`/`<img>` inline poster immediately in SSR/initial DOM with `fetchpriority="high"`), fix `FinalCtaSection` eager `.play()`, add `loading="lazy"` to below-fold images, and replace SVG glass filters on mobile with static translucent backgrounds.
- **Concrete Verification Method:** Re-run Chrome DevTools `4x` CPU + Slow 4G trace on `/` mobile; target `LCP <= 2,500 ms` (`render delay <= 600 ms`), `ForcedReflow < 150 ms`, touch scroll `>= 30 FPS`.
- **Effort Estimate:** `M`
- **Risk / Regression Notes:** Ensure first frame image matches hero aspect/crop (`object-cover`) to avoid visual pop when canvas initializes.
- **Priority Order:** `4`

### 5. `P1-01` — `FinalCtaSection` Forces Eager Download of `19.0 MB` Video on Every `/` and `/services` Load
- **Issue ID:** `P1-01`
- **Title:** Unconditional `videoRef.current.play()` Overrides `preload="none"` and Downloads `19.0 MB` MP4 at Page Load
- **Severity:** `P1`
- **Category:** Network Contention / Media Loading
- **Affected Page(s) / Component(s):** `/` (`FinalCtaSection`), `/services` (`FinalCtaSection` / `ConsultationCtaSection`)
- **Exact File Path & Line Number(s):** `src/sections/home/FinalCtaSection.tsx:21-23, 83-94`
- **Evidence / Metrics:** Network captures on both `/` (`reqid=42` Chrome DevTools & `hero_perf_results.json`) and `/services` (`sitewide_audit_results.json`) show **`https://tmraicarcare.com/videos/cta/cta-cinematic.mp4` (`19,452,658 B` / `18,996.7 KB`, status `206`)** downloading immediately at `scrollY = 0` (`14,000+ px` above the CTA section).
- **Symptoms Observed:** Bandwidth contention delays hero frame-0001 and wastes ~19 MB per homepage/services bounce.
- **Technical Root Cause:** `useEffect` lines `21-23` unconditionally call `videoRef.current.play()` on mount—even though a separate `ScrollTrigger` at `L45-63` already handles playing on viewport entry (`onEnter` / `onEnterBack`)!
- **User & Business Impact:** Massive data waste on metered mobile connections and delayed hero/LCP readiness.
- **Recommended Fix:** Remove `L21-23` unconditional `.play()` on mount, defer `src` injection via `IntersectionObserver` (`rootMargin: '400px'`), and transcode `cta-cinematic.mp4` to `720p` muted CRF `28` WebM/MP4 (`<= 2–3 MB`).
- **Concrete Verification Method:** Load `/` at `scrollY = 0` in Playwright/DevTools network panel and verify `0` requests for `cta-cinematic.mp4` until scrolled within `500 px` of `FinalCtaSection`.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Provide a compressed WebP `<video poster="...">` so fast scrollers see crisp background before playback buffers.
- **Priority Order:** `5`

### 6. `P1-02` — Per-Scroll `getBoundingClientRect()` & React `setState` Calls Cause `213–2,770 ms` Forced Reflows
- **Issue ID:** `P1-02`
- **Title:** Unthrottled `window.scroll` Listeners Trigger Layout Reads & State Re-Renders on Every Tick
- **Severity:** `P1`
- **Category:** Main-Thread Scripting / Layout Thrashing
- **Affected Page(s) / Component(s):** Global (`Navbar`, `NavbarThemeContext`) & `/services` (`StudioProcessTimeline`)
- **Exact File Path & Line Number(s):** `src/components/Navbar.tsx:30-49`; `src/context/NavbarThemeContext.tsx:22-77`; `src/sections/services/StudioProcessTimeline.tsx:48-73`
- **Evidence / Metrics:** Chrome DevTools `ForcedReflow` Insight: **`213 ms` desktop** (`167 ms` across `765/765` nodes), **`2,770 ms` mobile** (`Layout: 2,471 ms`, `Style recalculation: 1,012 ms`, `UpdateLayoutTree: 5,929.75 ms`).
- **Symptoms Observed:** Main-thread stutter during scroll across all routes, amplifying hero rAF frame drops.
- **Technical Root Cause:** `Navbar` allocates a new `DOMRect` via `setDockRect(centerDockRef.current.getBoundingClientRect())` on **every scroll event** (even when `MegaMenu` is closed!); `NavbarThemeProvider` re-runs `document.querySelectorAll('[data-navbar-theme]')` + `getBoundingClientRect()` on every scroll event alongside its `IntersectionObserver` and calls `setTheme()` redundantly.
- **User & Business Impact:** Wasted main-thread frame budget on every scroll event across every page of the site.
- **Recommended Fix:** Measure `dockRect` only on MegaMenu open / `ResizeObserver`; remove the `scroll` listener in `NavbarThemeContext` (rely cleanly on `IntersectionObserver` + functional guard `setTheme(prev => prev === next ? prev : next)`); throttle `Navbar` visibility direction checks via a `rAF` tick.
- **Concrete Verification Method:** Record DevTools Performance trace during scroll and verify `ForcedReflow` drops `< 30 ms` and `Navbar` re-render count drops to `0` during normal hero scroll.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Verify MegaMenu alignment on hover after scroll and dark/light logo switching across sticky bands (`/about`, `/contact`).
- **Priority Order:** `6`

### 7. `P1-03` — Stacked `backdrop-filter` SVG `feDisplacementMap` + Infinite Non-Composited `FloatingWhatsApp` Animations Overdraw Canvas
- **Issue ID:** `P1-03`
- **Title:** Fixed Chromium SVG Displacement `backdrop-filter` + Continuous `box-shadow` Animation Forces Full-Screen Rasterization
- **Severity:** `P1`
- **Category:** Compositing & GPU Overdraw
- **Affected Page(s) / Component(s):** Global (`LiquidGlassSurface`, `Navbar`, `FloatingWhatsApp`)
- **Exact File Path & Line Number(s):** `src/components/LiquidGlassSurface.tsx:35-51`; `src/components/Navbar.tsx:107-141, 196`; `src/components/FloatingWhatsApp.tsx:21-66, 98-115`; `src/sections/home/ScrollyHero.tsx:870`
- **Evidence / Metrics:** `9` `backdrop-filter` layers measured on `/`; desktop `Paint` `495 ms` (`2,045` ops) / `RasterTask` `3,424.8 ms`; mobile `Paint` **`3,199.29 ms`**. `FloatingWhatsApp` animates **`box-shadow`** continuously (`tmrLiquidShadow` infinite 3.4 s keyframe) over `backdrop-blur-2xl`.
- **Symptoms Observed:** Continuous compositor invalidation and sluggish painting when scrolling video/canvas elements underneath fixed nav & WhatsApp pill.
- **Technical Root Cause:** In Chromium, `backdrop-filter: blur(20px) url(#lg-nav-filter)` samples & blurs dynamic pixels from `ScrollyHero`'s 60fps canvas every frame; `Navbar` nests an additional `backdrop-blur-md` (`L196`); `FloatingWhatsApp` repaints main-thread/GPU shadow blur every frame (`box-shadow` is not compositor-only). Also `ScrollyHero.tsx:870` places `transition-transform duration-100` on sticky wrapper updated synchronously by JS.
- **User & Business Impact:** High GPU fill-rate tax, thermal throttling, and jank on integrated GPUs & mobile viewports.
- **Recommended Fix:** Replace SVG `feDisplacementMap` backdrop filter with lightweight CSS blur (`<=12px`) or solid/semi-transparent surface; replace animated `box-shadow` in `FloatingWhatsApp` with an opacity-animated pseudo-layer; remove `transition-transform duration-100` from `ScrollyHero` sticky container.
- **Concrete Verification Method:** Enable "Paint flashing" in Chrome DevTools / measure trace `Paint` duration over `3 s` idle + hero scroll; verify `0` continuous repaints from `FloatingWhatsApp`.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Slight visual softening of refracted glass highlight on top pill bar.
- **Priority Order:** `7`

### 8. `P1-04` — `/services` Transfers `35.23 MB` & `ServiceIndexStage` Leaks WebGL Contexts/Textures
- **Issue ID:** `P1-04`
- **Title:** `/services` Loads 6 Unbuffered `<video>`s (`35.23 MB` Total), Leaks WebGL Resources & Shows Blank Black Mobile Hero
- **Severity:** `P1`
- **Category:** Subpage Performance & GPU Memory
- **Affected Page(s) / Component(s):** `/services` (`ServiceIndexStage`, `ServicesLiquidHeroCanvas`, `DiagnosticsSection`, `StudioProcessTimeline`) & `/` (`PpfInteractiveSurface`)
- **Exact File Path & Line Number(s):** `src/sections/services/ServiceIndexStage.tsx:318-382, 470-503`; `src/sections/services/ServicesLiquidHeroCanvas.tsx:260-317`; `src/sections/home/PpfInteractiveSurface.tsx:235-305`
- **Evidence / Metrics:** `/services` loaded **`36,078.1 KB` (`35.23 MB`, `5,370 ms`)**; `car-wash-cleaning` aborted `detailing.mp4` (`ERR_ABORTED`); `services_mobile_390.png` captured pitch-black `#000000` hero background before `1.87 MB` `services-hero-gloss.jpg` decoded.
- **Symptoms Observed:** Extreme mobile bandwidth usage on `/services`, GPU memory growth on repeated category clicks (`activeIndex`/`prevIndex`), idle `60 FPS` WebGL shader execution even when static, and blank hero flash on mobile.
- **Technical Root Cause:** (1) `ServiceIndexStage` omits `preload="none"` on 6 `<video>` elements, keeps uploading both video textures per `rAF` indefinitely after transition finishes, and recreates WebGL programs/buffers/textures inside `useEffect(..., [activeIndex, prevIndex])` without calling `gl.deleteProgram`/`deleteTexture`/`deleteBuffer`; (2) `ServicesLiquidHeroCanvas` & `PpfInteractiveSurface` never pause their `rAF` loop when hover/velocity settle to `0`, and `ServicesLiquidHeroCanvas` renders no `<img>` fallback under `<canvas>`.
- **User & Business Impact:** `35+ MB` download drives severe latency/cost on mobile `/services` visits and risks WebGL context/memory pressure on long sessions.
- **Recommended Fix:** Create WebGL context/program once (`useEffect(..., [])`) and dispose buffers/textures cleanly on unmount; pause `rAF` when idle (`velocity < 0.001 && !hoverDelta && progress === 1`); load only the active service video on demand (`preload="none"`); render a fast compressed `<img src="/images/services-hero-gloss.webp">` behind `<canvas>` in `ServicesLiquidHeroCanvas`; compress `1.87–2.87 MB` service JPEGs to `<250 KB` WebP/AVIF.
- **Concrete Verification Method:** Load `/services` on `390×844`; verify initial transfer `< 2.5 MB`, hero background image visible `< 1.0 s`, and `0` idle `rAF` frames when cursor is stationary.
- **Effort Estimate:** `M`
- **Risk / Regression Notes:** Ensure smooth shader fade when switching from `<img>` poster to ready WebGL canvas.
- **Priority Order:** `8`

### 9. `P1-05` — Unescaped Email HTML Injection & Broken Service Allowlist Check in `/api/contact`
- **Issue ID:** `P1-05`
- **Title:** Raw HTML Interpolation in Resend Email Body + Faulty Boolean Allowlist Condition (`&&` vs `||`)
- **Severity:** `P1`
- **Category:** Security / Backend API
- **Affected Page(s) / Component(s):** `api/contact.ts` (`POST /api/contact`)
- **Exact File Path & Line Number(s):** `api/contact.ts:14-49, 95, 158-176, 212, 221-223`
- **Evidence / Metrics:** Line `95`: `(!allowedServices.includes(trimmedService) && trimmedService.length > 100)` accepts any unlisted string `<= 100` chars. Lines `158-176` interpolate `${trimmedName}`, `${trimmedPhone}`, `${trimmedVehicle}`, `${trimmedService}`, `${trimmedMessage}` directly inside HTML `<td>` and `href="tel:..."` without escaping `< > & " '`.
- **Symptoms Observed:** Arbitrary HTML tags/links submitted through the API payload render directly inside TMR studio inbox emails; in-memory rate limiter resets across Lambda cold starts (`map` also never evicts expired entries); `L222` leaks raw Resend API errors to client.
- **Technical Root Cause:** Missing HTML entity sanitizer (`escapeHtml`), logical operator mistake (`&&` instead of `||`), stateless serverless `Map` rate limiting without distributed backing store (Redis/KV/Upstash), and lack of `Origin`/Turnstile verification.
- **User & Business Impact:** Phishing/HTML-spoofing risk against business staff reading enquiry emails; automated spam vulnerability.
- **Recommended Fix:** Escape all HTML-interpolated fields and strip CR/LF from email subjects; fix line `95` to `!allowedServices.includes(trimmedService)`; validate strict E.164/numeric pattern for `tel:`; strip upstream error details (`return res.status(500).json({ error: '...' })`); enforce `Origin`/`Referer` + Turnstile CAPTCHA + Redis/Edge rate limiting.
- **Concrete Verification Method:** Unit test `handler` (mocked `fetch`) verifying `<script>`/`<a href>` entities are encoded (`&lt;...&gt;`), unknown `service` `"Foo"` (`len=3`) returns `400`, and `500` responses mask upstream Resend messages.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Keep `service` `<select>` labels in `ContactPage.tsx` strictly aligned with `allowedServices` strings.
- **Priority Order:** `9`

### 10. `P1-06` — Missing HTTP Security Headers (`CSP`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`) & Broken Immutable Asset Caching
- **Issue ID:** `P1-06`
- **Title:** Live Edge Lacks Standard Security Headers and Serves Hashed `/assets/*.js|css` + `/images` With `max-age=0`
- **Severity:** `P1`
- **Category:** Security / Caching & Deployment
- **Affected Page(s) / Component(s):** Sitewide (`vercel.json` -> Vercel Edge Responses)
- **Exact File Path & Line Number(s):** `vercel.json:1-20`
- **Evidence / Metrics:** Verified live HTTP headers (`sitewide_audit_results.json`): `/`, `/assets/index-FxbeB2w5.js` (`936 KB`), `/assets/index-B91ypwNb.css` (`103 KB`), `/images/protection/protection-hero.webp`, `/videos/cta/cta-cinematic.mp4` ALL return **`cache-control: public, max-age=0, must-revalidate`**, **`content-security-policy: null`**, **`x-frame-options: null`**, **`x-content-type-options: null`**, **`referrer-policy: null`**, **`permissions-policy: null`**, **`access-control-allow-origin: *`**.
- **Symptoms Observed:** Repeat visitors re-validate every CSS, JS bundle, image, and video on navigation/reload; clickjacking/MIME-sniffing/XSS defense-in-depth headers are absent.
- **Technical Root Cause:** `vercel.json` defines `headers` ONLY for `/hero-sequence/(.*)`, omitting `/assets/(.*)` (content-hashed Vite output), `/images/(.*)`, `/videos/(.*)`, and global `/(.*)` security headers.
- **User & Business Impact:** Worse repeat-visit TTFB/revalidation latency and elevated clickjacking/XSS risk surface.
- **Recommended Fix:** Add `vercel.json` rules: `Cache-Control: public, max-age=31536000, immutable` for `/assets/(.*)`, long TTL (e.g., `max-age=2592000, stale-while-revalidate=86400`) for `/images/(.*)` and `/videos/(.*)`, and global `/(.*)` security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, scoped `Content-Security-Policy` allowing Google Fonts & Google Maps frame).
- **Concrete Verification Method:** Run `curl -I` / fetch header check across `/`, `/assets/*.js`, `/images/*`, `/videos/*` after deploy and assert `200` + expected header values.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Test CSP carefully against inline JSON-LD `<script>`, Google Maps `<iframe>`, and `LiquidGlassSurface` SVG `data:image/svg+xml` `<feImage>`.
- **Priority Order:** `10`

### 11. `P1-07` — Monolithic `958.6 KB` Single-Chunk JS Bundle Without Route Code-Splitting (`React.lazy`)
- **Issue ID:** `P1-07`
- **Title:** All 16 Pages + Full Product & Gallery Data Bundled Eagerly Into One `936.1 KB` JS Payload
- **Severity:** `P1`
- **Category:** Build / JavaScript Payload
- **Affected Page(s) / Component(s):** Global (`App.tsx`, `vite.config.ts`)
- **Exact File Path & Line Number(s):** `src/App.tsx:5-20`; `dist/assets/index-FxbeB2w5.js` (`958,593 B` raw / `957,409 B` transferred metric)
- **Evidence / Metrics:** `dist/assets/` contains only `2` files (`index-FxbeB2w5.js` `958.6 KB`, `index-B91ypwNb.css` `105.9 KB`). All `50+` `productsData` entries, `GalleryPage` captions/arrays, and all `6` service pages load upfront on `/`!
- **Symptoms Observed:** Inflates initial critical-path latency (`10,345 ms` mobile max critical path) and main-thread parse/compile time on first `/` load.
- **Technical Root Cause:** `src/App.tsx` statically imports every page component instead of `React.lazy(() => import(...))` + `<Suspense>`, and `vite.config.ts` lacks `manualChunks` vendor splitting.
- **User & Business Impact:** Slow initial TTI/LCP on mobile devices and wasted parsing of code for unvisited pages.
- **Recommended Fix:** Convert subpages (`ProductsPage`, `ProductDetailPage`, `GalleryPage`, `AboutPage`, `ContactPage`, `/services/*`, legal pages) to `React.lazy()` + `Suspense`; split `gsap`/`lenis` and `react-router` into vendor chunks; remove unused `three` and `@types/three` from `package.json`.
- **Concrete Verification Method:** Run `npm run build` and inspect `dist/assets/` chunk graph; verify initial `/` JS chunk `< 300 KB` uncompressed (`< 100 KB` gzip/br).
- **Effort Estimate:** `M`
- **Risk / Regression Notes:** Ensure graceful fallback UI (instead of `480 ms` black `PageTransition` curtain!) during lazy route load.
- **Priority Order:** `11`

### 12. `P1-08` — Unassociated Form Labels (`5` Inputs) & ProcessTheatre Color Contrast Failures (`2.05–2.64`)
- **Issue ID:** `P1-08`
- **Title:** `/contact` Form Inputs Lack Programmatic Labels; `ProcessTheatreSection` Fails WCAG Contrast (`2.05–2.64`)
- **Severity:** `P1`
- **Category:** Accessibility (`WCAG 2.1 Level A/AA`)
- **Affected Page(s) / Component(s):** `/contact` (`ContactPage`), `/` (`ProcessTheatreSection`)
- **Exact File Path & Line Number(s):** `src/pages/ContactPage.tsx:464-536`; `src/sections/home/ProcessTheatreSection.tsx:103-162`
- **Evidence / Metrics:** Playwright `orphanedInputs` found all `5` visible form controls (`name`, `phone`, `vehicle`, `service`, `message`) on `/contact` unlabelled. Lighthouse `color-contrast` failed on both desktop & mobile for `ProcessTheatreSection` on `#f6d9e2` (`rgb(246, 217, 226)`): `#FF4B00` = **`2.54`**, `text-black/30` (`#ac989e`) = **`2.05`**, `text-black/35` (`#a08d93`) = **`2.37`**, mobile `text-black/40` on `#ddc3cb` = **`2.64`**.
- **Symptoms Observed:** Screen readers cannot identify Contact form fields; orange/muted step labels disappear against the pink stage background for low-vision users.
- **Technical Root Cause:** `<label>` tags omit `htmlFor`/`id` pairs; bright orange `#FF4B00` and low-opacity black (`black/30`, `black/40`) lack sufficient luminance contrast against pastel `#f6d9e2`.
- **User & Business Impact:** Blocks assistive technology users from submitting leads cleanly; degrades readability during Process Theatre scroll stage 1–5.
- **Recommended Fix:** Add unique `id` + matching `htmlFor` to all `5` inputs in `ContactPage.tsx` (plus `autoComplete="name"`, `"tel"`); darken accent text in `ProcessTheatreSection` on light pastel stages (`#B83200` or `#111111` badge pill) and raise inactive text opacity from `black/30` to `>= black/65` (`>= 4.5:1`).
- **Concrete Verification Method:** Re-run Lighthouse accessibility audit scrolled across `#process-theatre` (`score === 1.00`) and run Playwright label check on `/contact` (`orphanedInputs.length === 0`).
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Check brand palette consistency across all `5` `#process-theatre` background colors in `processSceneData.ts`.
- **Priority Order:** `12`

### 13. `P1-09` — Soft `404` Returns HTTP `200`, Broken Product Slugs Render Product #0 & CSR SEO Meta Stays Stale
- **Issue ID:** `P1-09`
- **Title:** Unknown URLs & Invalid Product Slugs Return HTTP `200`; `15/16` Routes Serve Home `og:url`; Raw `<a href>` Links Reload SPA
- **Severity:** `P1`
- **Category:** SEO / Routing / Navigation UX
- **Affected Page(s) / Component(s):** `ProductDetailPage`, `NotFoundPage`, `CarWashPage`, `CeramicCoatingPage`, `ContactPage`, `DetailingPage`, `PpfPage`, `SunControlFilmsPage`, `vercel.json`
- **Exact File Path & Line Number(s):** `src/pages/ProductDetailPage.tsx:13`; `src/pages/NotFoundPage.tsx:7-18`; `src/pages/CarWashPage.tsx:34-37`; `vercel.json:14-19`; raw `<a>` tags (`18` locations in Sec. 6B)
- **Evidence / Metrics:** `/this-route-does-not-exist-404` returns HTTP `200` + `canonical: "https://tmraicarcare.com/"`; `/products/invalid-non-existent-sku` renders `PN 36060` + `canonical: .../3m-perfect-it-ex-ac-rubbing-compound`; `15/16` routes keep `og:url = https://tmraicarcare.com/`; `<head>` accumulates stale `<script type="application/ld+json">` across SPA transitions; `18` internal `<a href="/...">` tags reload the full app (`CarWash` -> `ContactPage` etc.).
- **Symptoms Observed:** Dead/typo product URLs impersonate valid SKU pages; internal link clicks trigger slow full browser reloads; unauthenticated bots scraping subpages only see `/` meta/schema.
- **Technical Root Cause:** `|| productsData[0]` fallback masks invalid `:slug`; SPA routes mutate shared `<head>` elements selectively without unified `<Helmet>`/head manager or pre-rendering; `<a>` used instead of `<Link>`.
- **User & Business Impact:** Index bloat / duplicate-content dilution in Google Search Console, lost social link previews, and sluggish internal navigation.
- **Recommended Fix:** Return `<NotFoundPage />` when `productsData.find(...)` is undefined; set canonical/og:url consistently per route (and remove `/` canonical on 404); replace all `18` `<a href="/...">` with `<Link to="...">`; adopt static pre-rendering (`vite-plugin-ssg` / Vercel Build Output pre-rendered HTML per sitemap route) and proper `404.html` / explicit route rules.
- **Concrete Verification Method:** Crawl all sitemap routes + typo URLs; confirm valid routes emit unique static `<title>`, `canonical`, `og:url`, and schema in raw HTML, invalid product slug shows 404 + `noindex`, and clicking internal links triggers `0` `document` network reloads.
- **Effort Estimate:** `M`
- **Risk / Regression Notes:** Preserve smooth anchor hash scrolling (`ScrollToHash.tsx`) when switching raw `<a href>` to `<Link>`.
- **Priority Order:** `13`

### 14. `P2-01` — `147.34 MB` Non-Hero Uncompressed Media, Missing `width`/`height`/`loading="lazy"`, & `ProductsPage` 3x DOM Bloat
- **Issue ID:** `P2-01`
- **Title:** Oversized Multi-MB Stills/Videos Without Dimensions or Lazy Loading + `201` Eager Images on `/products`
- **Severity:** `P2`
- **Category:** Performance / Core Web Vitals (`CLS`, `LCP`, Bandwidth)
- **Affected Page(s) / Component(s):** `/products` (`ProductsPage`), `/` (`GalleryRevealItem`, `Logo`), all `/services/*` & `/about`
- **Exact File Path & Line Number(s):** `src/pages/ProductsPage.tsx:881-917`; `src/sections/home/GalleryRevealItem.tsx:116`; `src/components/Logo.tsx:6-44`; `public/images/**`, `public/videos/**`
- **Evidence / Metrics:** `157` non-hero media assets = `147.34 MB` (stills up to `2,869.9 KB`, `25` images `>= 1.96 MB`; `about-belief-cinematic.mp4` & `detailing.mp4` duplicated at `2,748,049 B`). `/products` mounts `2,812` DOM nodes and `201` `<img>` elements (`107` oversized, `201` missing `width`/`height`, none with `loading="lazy"`). `Logo` renders `1024×341` PNGs for `~180×48` boxes (`106.3 KB` wasted in Lighthouse `ImageDelivery`). `/` loads `4` gallery showcase images (`~2.6 MB`) eagerly.
- **Symptoms Observed:** Multi-megabyte subpage transfers (`4.5–17.4 MB`), high RAM/decode pressure on `/products` and `/gallery`, delayed hero readiness on `/`.
- **Technical Root Cause:** Unresized source photography/stock placed directly in `public/`, missing `loading="lazy"` + `decoding="async"` + intrinsic `width`/`height`, and triple-cloning product carousel items in `ProductsPage`.
- **User & Business Impact:** High bandwidth bills, slow LCP on subpages (`/about` `10.0 MB`, `/services/car-wash-cleaning` `17.4 MB`), sluggish carousel scrolling on mobile.
- **Recommended Fix:** Batch-convert stills to responsive WebP/AVIF (`<= 1600px` hero, `<= 800px` cards, `< 150 KB`), convert Logo to SVG or `360×120` WebP, add `width`/`height` + `loading="lazy"` to below-fold images, deduplicate `detailing.mp4`, and replace triple DOM cloning in `ProductsPage` with virtualized or single-list CSS scroll-snap carousel.
- **Concrete Verification Method:** Audit `pageReports` transfer sizes post-optimization; target `<= 1.5 MB` per subpage, `< 1,000` DOM nodes on `/products`, and `0` `ImageDelivery` warnings in Lighthouse.
- **Effort Estimate:** `M`
- **Risk / Regression Notes:** Verify `aspect-[...]` wrappers keep exact visual framing after adding explicit image dimensions.
- **Priority Order:** `14`

### 15. `P2-02` — Accessibility Semantic Gaps: Interactive `<div>`s, `label-content-name-mismatch`, Missing `aria-expanded`, `H1->H3` Skip & Sub-40px Mobile Tap Targets
- **Issue ID:** `P2-02`
- **Title:** Keyboard Traps, Mismatched `aria-label`s, Skipped Heading Levels, & Small Mobile Links
- **Severity:** `P2`
- **Category:** Accessibility / Mobile Usability
- **Affected Page(s) / Component(s):** `ProcessTheatreSection`, `Navbar`, `ProductsPage`, `Footer`, CTA links
- **Exact File Path & Line Number(s):** `src/sections/home/ProcessTheatreSection.tsx:103-110`; `src/components/Navbar.tsx:243`; `src/pages/ProductsPage.tsx:508,518,528`; `src/sections/home/ScrollyHero.tsx:911`, `PpfSection.tsx`, `TransformationSection.tsx:73`, `GalleryShowcaseSection.tsx:108`; `src/components/Footer.tsx:139,160,188`
- **Evidence / Metrics:** Lighthouse `label-content-name-mismatch`: `4` failed links (`EXPLORE SERVICES`, `EXPLORE PPF`, `SEE OUR WORK`, `VIEW FULL GALLERY ARCHIVE`). Playwright: `18–30` elements `<40px` across `360–768px` (footer nav `16px`, tel `20px`, gallery CTA `22px`, footer services `33px`); `mobileTriggerAriaExpanded: null`; `/products` `skippedHeadings: ["H1->H3"]`.
- **Symptoms Observed:** Keyboard-only users cannot trigger desktop ProcessTheatre steps; mobile users have tiny footer/CTA hitboxes; voice-control tools cannot click CTA links by visible text.
- **Technical Root Cause:** Interactive `<div onClick>` instead of `<button>`, `aria-label` phrasing differing from visible link copy, `min-h-[44px]` missing on text links/footer links, `h3` used directly under `h1`.
- **User & Business Impact:** Reduced WCAG compliance (`Lighthouse Acc 96 -> 100` achievable) and mobile tap accuracy errors.
- **Recommended Fix:** Convert `ProcessTheatreSection` step items to `<button type="button">`; align CTA `aria-label` strings to begin with the exact visible label or remove redundant `aria-label`; add `aria-expanded={isMobileOpen}` to mobile menu button; change `ProductsPage` `<h3>` highlights to `<h2>`; pad mobile links to `min-h-[44px]`/`py-2.5`.
- **Concrete Verification Method:** Achieve Lighthouse Accessibility **`100`** (`0` failing audits) and `0` interactive targets `<44px` vertically on `390×844`.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Ensure extra footer vertical padding preserves clean mobile spacing.
- **Priority Order:** `15`

### 16. `P2-03` — Render-Blocking `8`-Family Google Fonts Sheet, `480 ms` Artificial Navigation Curtain & Conflicting `scroll-smooth`
- **Issue ID:** `P2-03`
- **Title:** 8 Render-Blocking Google Fonts, Artificial 480 ms Full-Screen Route Loader, and Live `html.scroll-smooth` Fighting Lenis
- **Severity:** `P2`
- **Category:** Rendering Latency & Smooth Scroll UX
- **Affected Page(s) / Component(s):** `index.html`, `PageTransition`, `src/styles/index.css`
- **Exact File Path & Line Number(s):** `index.html:38`; `src/components/PageTransition.tsx:26-40`; `src/layouts/RootLayout.tsx` / `src/styles/index.css:73-75, 85`; `dist/index.html:2`
- **Evidence / Metrics:** Chrome DevTools `RenderBlocking` Insight: **`261 ms` desktop / `107 ms` mobile savings** (`fonts.googleapis.com` loads 8 font families across dozens of weights). `html` computed `scrollBehavior === "smooth"` (`sitewide` check), `.lenis-smooth` never applied by Lenis `1.3.26`. Every SPA link triggers `480 ms` dark curtain.
- **Symptoms Observed:** Delayed FCP/LCP typography paint, half-second black screen between instant client-side routes, and potential smooth-scroll fighting during `window.scrollTo(0, 0)`.
- **Technical Root Cause:** Legacy typography imports accumulated in `<head>`; synthetic loader intended for visual polish masks instant React Router transitions; Lenis `1.3.26` class name change broke CSS override `.lenis.lenis-smooth`.
- **User & Business Impact:** Slower perceived navigation and unnecessary font download bytes.
- **Recommended Fix:** Audit & self-host (or trim to `2–3` active fonts/weights: `Manrope`, `Inter Tight`, `Instrument Serif`) via `@fontsource` or preloaded `.woff2`; remove or reduce `PageTransition` blocking overlay (`0–120 ms` hairline top bar); remove `class="scroll-smooth"` from `index.html` and drop dead `.lenis.lenis-smooth` rules.
- **Concrete Verification Method:** Check `RenderBlocking` Insight `< 50 ms`, instant `< 50 ms` route transitions, and `getComputedStyle(document.documentElement).scrollBehavior === 'auto'` when Lenis is active.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Audit font-family usages in `AboutPage` (`Syncopate`, `Bricolage Grotesque`, `Plus Jakarta Sans`, `Geist`) and `Shrikhand` before pruning fonts.
- **Priority Order:** `16`

### 17. `P3-01` — Minor Cleanup, Dependency Hygiene & AI Browsing Files (`three`, Unused Sections, `favicon.png`, `llms.txt`, FAQ IDs, `H1` Spacing, `npm audit`, DNS NS)
- **Issue ID:** `P3-01`
- **Title:** Unused `three` Dependency, Dead Components/Assets, Malformed FAQ IDs, `npm audit` Advisories, Missing `llms.txt` & External NS Config
- **Severity:** `P3`
- **Category:** Code Hygiene / Security Advisories / Agentic Discovery
- **Affected Page(s) / Component(s):** `package.json`, `src/sections/home/`, `public/`, `CeramicCoatingPage`, `DetailingPage`, `ProcessTheatreSection`, `AboutPage`, `CarWashPage`, `ProductsPage`
- **Exact File Path & Line Number(s):** `package.json:12,22`; `src/sections/home/HeroSection.tsx`, `StandardSection.tsx:87`, `TestimonialsSection.tsx`; `public/favicon.png`; `src/pages/CeramicCoatingPage.tsx:81`; `src/pages/DetailingPage.tsx:67`; `src/sections/home/ProcessTheatreSection.tsx:165`; `src/pages/AboutPage.tsx:150-156`
- **Evidence / Metrics:** `npm audit` reports `5` advisories (`vite <=6.4.3`, `source-map-js`, `react-router`, `react-router-dom`, `postcss-selector-parser`). Lighthouse `Agentic Browsing = 50` (`llms-txt` missing `H1`/links because SPA returns HTML, `ard-schema` HTML 200 error). `ProcessTheatreSection.tsx:165` applies conflicting `max-h-[25vh] sm:max-h-[32vh] lg:max-h-[42vh] max-h-[420px]`. Screen-reader text omits spaces in stacked `H1`s (`BUILTAROUNDTHE`, `CLEANINGin`, `DetailingProducts`).
- **Symptoms Observed:** Cluttered dependencies, broken external `lh3.googleusercontent.com` risk in unused `StandardSection`, inconsistent FAQ element IDs, minor tailwind height override.
- **Technical Root Cause:** Incremental iterations left unused dependencies/components, hardcoded string typos, and uncleaned static metadata.
- **User & Business Impact:** Low immediate customer impact; increases maintenance friction, supply-chain warning noise, and minor visual/a11y polish gaps.
- **Recommended Fix:** Remove `three` & `@types/three` and unused `StandardSection`/`TestimonialsSection`/`HeroSection`/`favicon.png`; fix FAQ IDs to `faq-duration`/`faq-ceramic`; fix `H1` trailing spaces; clean conflicting `max-h-[420px]`; upgrade `vite`, `react-router-dom`, `postcss-selector-parser`; optionally add valid static `public/llms.txt`; confirm GoDaddy `A`/`CNAME` vs Vercel NS preference.
- **Concrete Verification Method:** Run `npm audit` (`0` vulnerabilities), validate clean `git` grep for unused files, and check Lighthouse `Agentic Browsing` & WCAG heading text output.
- **Effort Estimate:** `S`
- **Risk / Regression Notes:** Upgrading `react-router-dom` from `v6` to `v7` is a major bump—patch within safe `v6` minor/patch or audit `v7` breaking changes if upgrading major.
- **Priority Order:** `17`

---

## 13. Hero Optimization & Architecture Comparison (Options A–E)

| Dimension | Current Architecture (`960` WebPs) | **Option A: Dense-Keyframe HTML5 `<video>` / WebCodecs** *(Recommended Primary)* | **Option B: Adaptive `120–160` WebP Sequence** | **Option C: Hybrid Ambient Loop + Scroll Keyframe Snap** | **Option D: GPU Sprite Sheet / Compressed Texture Atlas** | **Option E: Static High-Res Hero + Motion Parallax/Shader** |
|---|---|---|---|---|---|---|
| **Network Weight (Hero)** | **`150.22 MB`** (`960` HTTP reqs) | **`4–9 MB`** (`1` progressive MP4/WebM `faststart`, range-streamed) | **`8–14 MB`** (`120–160` WebP frames; `720p` mobile / `1080p` desktop) | **`3–6 MB`** (short `3 s` ambient loop + `20` scrub keyframes) | **`6–12 MB`** (`4–6` packed texture sheets) | **`150–300 KB`** (single WebP/AVIF + Motion overlays) |
| **Max Scroll Latency / Freedom** | Clamped (`1` frame/rAF `>=16 s`, stalls `-371` frames) | **Instant 1:1 follow** (`currentTime` mapped to progress, `0` clamps) | **Instant 1:1 follow** (step skipping allowed, `0` clamps) | Instant (`0` clamps) | Instant GPU UV offset | Instant (`0` latency) |
| **Decoded Memory Footprint** | **`~379.7 MiB`** (`48` `1080p` bitmaps; `7.42 GiB` full) | **`~15–30 MiB`** hardware video decoder ring buffer | **`~35–70 MiB`** (`15–20` mobile / `30` desktop scaled bitmaps) | **`~25–45 MiB`** | `~80–150 MiB` WebGL atlas (mobile VRAM limits risky) | **`< 10 MiB`** |
| **Main-Thread `Decode Image` Cost** | **`9.37–15.80 s`** across scroll/oscillation | **Near `0 ms`** (hardware video decode off-main-thread!) | Low (`3–6x` fewer `720p` decodes, preloaded via idle queue) | Near `0 ms` | Upload stall once at start; near `0 ms` runtime | Near `0 ms` |
| **Mobile `4x` CPU Smoothness** | **`7.5 FPS`**, LCP **`10.2 s`** | **`30–60 FPS`** (hardware decode + `<img>` LCP poster `< 2.0 s`) | **`30–50 FPS`** (with `720p` frames & no backpressure) | **`50–60 FPS`** | Prone to WebGL texture-size limits (`>4096px`) on Safari/Android | **`60 FPS`** guaranteed |
| **Visual Fidelity / Scrub Feel** | Exact video motion (when un-stalled) | Identical cinematic camera motion (requires tight `GOP = 2–4` MP4 encode!) | Very smooth (`24–30 FPS` equivalent across `500vh` scroll) | Different creative feel (ambient + snapshots) | Slight compression artifacts at high zoom | Loses 360°/dolly video scrub feel |
| **Implementation Effort** | — | **`M` (`2–4` days incl. FFmpeg GOP encode & cross-browser QA)** | **`S–M` (`1–2` days via asset script + removing gates/caps)** | `M` | `L` | `S` (Redesign) |

### Recommended Hero Strategy
- **Best Short-Term Guarantee (`Option A` with `Option B` as Fallback):** Encode the master hero video at **`1920×1080` desktop / `1280×720` mobile** with **`H.264` dense keyframes (`-g 2` or `-keyint_min 2`, `-movflags +faststart`, muted, `< 8 MB`)** rendered onto a `<video>` or `Canvas2D` buffered by WebCodecs / range preloading, paired with an immediate inline **`<img>` LCP poster** (`frame-0001.webp`, no `z-50` black blocker!) and **zero `Lenis` wheel clamping**.
- **If Keeping WebP Frames (`Option B`):** Downsample `960 -> 140` keyframes (`1280×720` desktop / `720×405` mobile, `< 60 KB`/frame -> `~6–8 MB` total), remove `MAX_LEAD`, `1`-frame/rAF ceiling, and `setHeroBackpressure`, and render the nearest ready frame so fast scrolling (`PageDown`, wheel flick) always snaps to the user's true scroll position without freezing.

---

## 14. Prioritized Fix Roadmap

### Phase 1 — Immediate `P0`/`P1` Unblockers (Restore Fluid Scrolling & Security)
1. **Unblock Hero Scroll (`ScrollyHero.tsx`, `RootLayout.tsx`):** Remove `setHeroBackpressure`, `heroCompletionGate`/`heroReverseGate` `virtualScroll` cancellations, duplicate `wheel`/`touchmove` listeners, `MAX_LEAD = 12` truncation, and `1`-frame/rAF restriction. Remove `z-50` black splash blocking `<h1>` (mount lightweight poster `<img>` behind `<canvas>` so Mobile LCP drops from `10.2 s` to `< 2.5 s`).
2. **Stop Eager `19.0 MB` Video Load (`FinalCtaSection.tsx`):** Delete `videoRef.current.play()` on mount (`L21-23`); defer video loading via `IntersectionObserver`. Add `loading="lazy"` to `GalleryRevealItem.tsx`.
3. **Eliminate Per-Scroll Reflows (`Navbar.tsx`, `NavbarThemeContext.tsx`):** Remove `window.scroll` `getBoundingClientRect()`/`setState` calls; fix `.lenis.lenis-smooth` + remove `html.scroll-smooth` conflict (`index.html`).
4. **Fix `/api/contact` Security Bugs & Edge Headers (`api/contact.ts`, `vercel.json`):** Escape HTML email fields, fix line `95` boolean condition (`||`), mask raw Resend errors, add `Cache-Control: immutable` on `/assets/(.*)` + security headers (`CSP`, `nosniff`, `X-Frame-Options`, `Referrer-Policy`) in `vercel.json`.

### Phase 2 — Media, Bundle & Subpage Architecture Optimization
1. **Refactor Hero Media Pipeline (`Option A` `<video>` or `Option B` `140`-frame Adaptive WebP):** Cut hero payload from `150.22 MB` (`960` `1080p` frames) down to **`4–9 MB`**.
2. **Compress `147.34 MB` Non-Hero Media & Deduplicate Video:** Batch-convert `1.9–2.87 MB` JPEGs/WebPs (`car-wash-stitch-*`, `protection-hero.webp`, service heroes/details, `Logo` PNGs) to properly sized WebP/AVIF (`< 200 KB`), compress MP4s, and deduplicate `detailing.mp4` (`2.68 MB` clone).
3. **Fix `/services` & `PpfInteractiveSurface` WebGL Leaks + Idle `rAF` Loops:** Pause WebGL loops when stationary, add `preload="none"` + on-demand video loading in `ServiceIndexStage`, dispose WebGL buffers/programs in cleanup, and mount fallback `<img>` behind `ServicesLiquidHeroCanvas`.
4. **Code-Split Monolithic `958.6 KB` Bundle:** Implement `React.lazy()` + `<Suspense>` in `App.tsx`, remove `480 ms` `PageTransition` black blocker, remove `three` & `@types/three` from `package.json`, and fix `ProductsPage` `3x` DOM duplication (`2,812 -> <900` nodes).

### Phase 3 — Accessibility, Routing & SEO Hardening
1. **Fix `ContactPage` Form Labels (`5` controls), `ProcessTheatreSection` Contrast (`2.05–2.64` -> `>= 4.5:1`) & `<button>` Semantics**, `label-content-name-mismatch` CTAs, `Navbar` `aria-expanded`, `ProductsPage` `H1->H2` heading order, and mobile `44 px` tap targets.
2. **Fix Broken Slugs, Internal Links & Head Hygiene:** Return `<NotFoundPage />` on unknown `/products/:slug`, swap all `18` internal `<a href="/...">` tags to `<Link>`, update `og:url`/`og:title` & cleanup JSON-LD per route, remove `/` canonical from 404, unify `AutoRepair` schema (`priceRange`), and adopt static pre-rendering (`404.html` + sitemap URLs) so non-JS crawlers receive route-accurate HTML.

### Phase 4 — Maintenance, Dependency Patches & Automated Verification Gates
1. **Dependency Upgrades & Cleanup:** Upgrade `vite`, `postcss-selector-parser`, and patch `react-router-dom`; delete unused `StandardSection`, `TestimonialsSection`, `HeroSection`, and `favicon.png`; trim/self-host `8` Google Fonts; fix `faq-[#...]` IDs & stacked `H1` spaces.
2. **CI Quality Gates:** Add Playwright regression checks asserting `heroScrollDistance >= 3750 px` on fast wheel burst, `LCP < 2.5 s` mobile simulated, `/services` transfer `< 2.5 MB`, `0` Lighthouse accessibility failures, and `0` console/page errors before production deploys.

---

## 15. Final Verdict — Answering Key Client Questions Directly

1. **Why is the hero section laggy when scrolling?**  
   Three mechanisms compound simultaneously: (**a**) `ScrollyHero` decodes up to `960` separate `1920×1080` WebP images (`7.91 MiB` uncompressed each, causing **`9.37–15.80 s`** of `Decode Image` work and **`194` mobile long tasks up to `1,834 ms`**); (**b**) `Navbar` + `NavbarThemeContext` force **`213 ms` desktop / `2,770 ms` mobile `ForcedReflow`** on every scroll event while SVG glass filters + animated `box-shadow` (`FloatingWhatsApp`) repaint over the full-screen canvas; and (**c**) `FinalCtaSection` saturates startup bandwidth by downloading a **`19.0 MB`** video immediately on mount.

2. **Why do frames appear to freeze and fail to follow the scroll position?**  
   `ScrollyHero.tsx` restricts frame advancement to **strictly `1` frame per `rAF`** (`>= 16.0 seconds` minimum playback for `960` frames regardless of scroll speed) and truncates `destinationFrame` to `current ± 12` (`MAX_LEAD = 12`). When you fast-scroll or press `PageDown`, `onUpdate` stops firing and the playhead stops cleanly at `cur + 12`—measured live at **`frame 72`** (at `35%` scroll, expecting `~402`) and **`frame 32`** (`-371` frames behind expected `403`).

3. **Why does scrolling feel heavy on `/`, and worse on mobile/touchpads?**  
   `updateScrollBackpressure` + `RootLayout.virtualScroll` physically overwrite `lenis.targetScroll` and **cancel `wheel`/`touchmove` events** whenever scroll outruns the tiny `~12–20` frame decoded buffer—proven when **`10,000 px` of wheel input moved the page only `289 px` (`frame 74`)** and `240` full-page wheel events stalled at `860 px`. On mobile (`4x` CPU + Slow 4G), heavy `1080p` decodes + `5.9 s` style recalcs drop touch scrolling to **`7.5 FPS` (`2,150 ms` max frame)**.

4. **Is `960` separate WebP frames (`150.22 MB`) architectural overkill?**  
   **Yes.** Serving `150.22 MB` of unique `1920×1080` files (`7.42 GiB` full uncompressed footprint) for a `~600vh` section creates unsustainable bandwidth, LRU eviction churn (`48`-frame cap = constant re-fetching on reverse scroll), and off-heap bitmap pressure—even with CDN `immutable` caching.

5. **What else on `/` and across subpages is hurting performance?**  
   `FinalCtaSection` fetching **`19.0 MB`** `cta-cinematic.mp4` on `/` mount; `/services` downloading **`36.08 MB`** across 6 unbuffered videos & multi-MB photos while leaking WebGL resources; `/about` (`10.0 MB`), `/services/car-wash-cleaning` (`17.4 MB`), and `/products` (`2,812` DOM nodes, `201` non-lazy images); a single monolithic **`958.6 KB`** JS bundle (`0` lazy routes); missing CDN immutable cache headers on `/assets/**`, `/images/**`, `/videos/**`; and an `8`-family render-blocking font CSS request.

6. **Are there serious bugs in functionality, mobile responsiveness, accessibility, SEO, security, or deployment?**  
   Layout width responsiveness passes (`0` horizontal overflow across `72/72` checks from `360px` to `1920px`), **but** clear functional/compliance bugs exist: **`/contact` has `5` unlabelled inputs**; **`ProcessTheatreSection` fails WCAG contrast (`2.05–2.64`)**; **`api/contact.ts` has raw HTML email injection and a broken `&&` allowlist check**; security headers (`CSP`, `nosniff`, `X-Frame-Options`, `Referrer-Policy`) are absent; `/products/<invalid>` silently renders product `#0` with HTTP `200`; `18` internal `<a>` links trigger hard browser reloads; and `15/16` routes leave `og:url` stuck on `/`.

7. **Can performance be fixed while preserving the smooth cinematic luxury feel?**  
   **Yes.** Replacing the backpressure-gated `960`-frame WebP loop with either a **dense-keyframe `H.264` `<video>` scrub (`~4–9 MB`, hardware-decoded)** or an **adaptive `120–160` keyframe WebP sequence (`~6–12 MB`)** paired with an inline hero poster preserves the exact visual dolly motion, cuts initial load delay dramatically, removes artificial scroll friction, and restores fluid `1:1` scroll-to-motion synchronization.

8. **What are the top `5` highest-ROI fixes to implement first?**  
   1. **Remove hero `MAX_LEAD = 12`, `1`-frame/rAF cap, `z-50` splash blocker, and `Lenis` scroll backpressure locking; migrate to `<video>` dense-keyframe scrub (`Option A`) or compressed `~140`-frame sequence (`Option B`).**  
   2. **Fix `FinalCtaSection.tsx` eager `19.0 MB` `.play()` on mount & add `loading="lazy"` to below-fold gallery/product images.**  
   3. **Remove per-scroll `getBoundingClientRect()` / `setState` in `Navbar` & `NavbarThemeContext`, and remove fixed SVG displacement glass filters / animated `box-shadow`.**  
   4. **Harden `api/contact.ts` (escape HTML, fix `&&` allowlist bug, strip upstream errors) and add `/assets/**` immutable cache + HTTP security headers in `vercel.json`.**  
   5. **Fix `ContactPage` input labels, `ProcessTheatreSection` contrast (`2.05 -> >=4.5:1`), `/services` WebGL leak + `36 MB` media diet, and add `React.lazy()` route code-splitting.**
