# TMR AI Car Care — Phase 3 Production Engineering, SEO, Security, Accessibility & Release Report

**Project:** TMR AI Car Care (`https://tmraicarcare.com/`)  
**GitHub Repository:** `Balashanmugam30/Tmr`  
**Vercel Project:** `tmraicarcare` (`prj_F3I3O5OWbjPvhbMfCx1xWdESo2dK`)  
**Production Branch:** `main`  
**Released Production Commit SHA:** `55a5542d12066e8ef04121f103980f9c4a3c1e3b` *(verified preview application commit `2d426f39b7a6ab77b79b99b1cdfa086b1adefb92` + preview reports `466b7351fc52ee02ec3e124d4f8f6f8477098639`; this report & production telemetry synced on top)*  
**Live Production Vercel Deployment:** `dpl_YWZ9hjMXD7egssQH6MwdMGbwkWYR` (`https://tmraicarcare.com/`)  
**Verified Phase 3 Preview Deployment:** `dpl_H8yEB8qcPntcjnsLmEoqVRhBuMej` (`https://tmraicarcare-ioyh6hkcs-balashanmugam-ss-projects-171c4097.vercel.app`)  
**Previous Production Rollback Baseline:** `ea3da97c4090b30df73587542c78d6c20066560a` (`dpl_45udTmD49jASCFVMd79wSvjraFJq`)  
**Phase 1 Reference:** `f7b5aefc3a072189432e0aed7fe7b96b2d436d7a` (`perf/phase-1-mobile-rendering`)  
**Phase 2 Reference:** `500582033ebe3d5497a491f7db569729d0952fa5` (`perf/phase-2-media-navigation`)

---

## A. Executive Summary & Preservation Guarantees

Phase 3 completed end-to-end technical SEO (`77` canonical static routes, JSON-LD schema hygiene, real HTTP `404` & `308` routing), WCAG 2.2 AA accessibility hardening (`35/35` `axe-core` scans with `0` violations across preview and live production; `100` Accessibility score on all `36/36` live production Lighthouse runs), Contact API & CI/test-harness security hardening, mobile/desktop Core Web Vitals optimization (`100` Desktop Performance median across all `6` primary routes on `https://tmraicarcare.com/`, `92–96` Mobile Performance median across all `6` primary routes), controlled merge to `main`, and live production verification.

### Non-Negotiable Preservation Verified
- **Original Hero Frames Untouched (`0` diffs):** `git diff ea3da97c4090b30df73587542c78d6c20066560a -- public/hero-sequence public/hero-sequence-mobile` returned **`0`** changes across all `960` desktop frames and `960` mobile frames (`1,920` original WebP assets preserved bit-for-bit).
- **Content & Routes Intact:** All `63` product pages, all service routes, visual identity, native scroll independence, and reduced-motion behavior remain intact.
- **Zero Production Secret Leakage & Zero Real Emails Sent:** All automated contact tests (`tests/contact-api.test.mjs`) use mocked `fetch`; live `/api/contact` verification sent only non-delivering invalid/method checks (`GET` -> `405`, invalid JSON / `{}` -> `400`). No `_vercel_share`, `_vercel_jwt`, bypass tokens, or `RESEND_API_KEY` values appear in committed files or `reports/phase3/*.json`.
- **Preview vs Production Scope Guard:** `PRODUCTION_AUDIT=1` in `tests/seo.test.mjs`, `tests/accessibility.spec.mjs`, and `tests/production-smoke.spec.mjs` explicitly rejects preview credentials (`VERCEL_BYPASS_TOKEN`, `VERCEL_AUTOMATION_BYPASS_SECRET`, `VERCEL_SHARE_URL`).

---

## B. Key Engineering Fixes Delivered in Phase 3

### 1. Technical SEO, Canonical Domain & Real HTTP Status Architecture
- **Split Product Index vs SEO Schemas:** Moved `src/data/productsIndex.json` out of `src/utils/seoSchemas.ts` so non-`/products` pages avoid loading the full 63-SKU product catalog in the `seo` chunk (`55.33 kB` -> `21.14 kB`, `5.91 kB` gzip). `ProductsPage.tsx` supplies `productsIndex`, and `vite.config.ts` supplies `productsIndex` during static route HTML generation.
- **Exact Build-Time Head & Route Shells:** `vite.config.ts` generates static route HTML for all `77` canonical indexable routes (`/` + top-level routes + `6` service routes + `63` product routes + `/404.html`), enforcing canonical `https://tmraicarcare.com/...`, `robots` meta (`index, follow` vs `noindex, follow` and omitted canonical on `404.html`), JSON-LD structured data, and static above-the-fold Hero shells across `/`, `/services`, `/products`, `/gallery`, `/about`, and `/contact`.
- **Official Vercel Fallback Rewrites (`vercel.json` & `api/404.ts`):** Updated `vercel.json` fallback rewrite to official `"source": "/api/(.*)", "destination": "/api/404"` (replacing PCRE negative lookahead rejected by Vercel with `400 invalid_rewrite`), returning real HTTP `404` JSON on unknown `/api/*` paths while keeping `/api/contact` routed directly to `api/contact.ts`, plus `cleanUrls`, `trailingSlash: false`, `/404.html` on unknown frontend routes (`404`), and `www.tmraicarcare.com` -> `https://tmraicarcare.com` `308` redirect.
- **Local Preview Parity (`vite.config.ts`):** Added control-character `400` handling, multi-slash normalization, `.html`/`/` `308` redirects, `/api/*` JSON `404`, and static `.html` resolution in `configurePreviewServer`.

### 2. Core Web Vitals, Reduced Motion & Scroll Coordination
- **Render-Blocking CSS Elimination & Inline-CSS Preload Patch (`vite.config.ts`):** Inlined `/assets/index-*.css` (`112.47 kB` raw / `17.05 kB` gzip) across static route HTML and `/about` CSS (`AboutPage-*.css` + `fonts-bricolage-*.css`) on `/about` inside `<style data-tmr-inline-css>` (explicitly allowed by `vercel.json` `style-src 'self' 'unsafe-inline'`), preloaded `syncopate-normal-700.8a462650.woff2` on `/about`, and patched Vite's dynamic chunk `__vitePreload` helper at build time (asserted fail-loud via `patchedPreloadHelperCount >= 1`) so deferred chunks like `HomeBelowFold` skip re-fetching stylesheets already present in `<style data-tmr-inline-css="...">`. This eliminated redundant `112 kB` CSS fetches and fixed Firefox `Error: Unable to preload CSS` failures on remote deferred hydration.
- **Homepage Reduced Motion, Below-Fold Deferral & Hero Continuity (`HomePage.tsx`, `HomeBelowFold.tsx`, `HomeHeroStaticFallback.tsx`, `FaqCtaSection.tsx`):**
  - Used `motion-safe:-mt-[100svh] min-h-[100svh] scroll-mt-16` so reduced-motion mode never covers or overlaps the full-viewport hero, omitted duplicate `id="manifesto"` from Suspense/placeholder wrappers, detected saved `sessionStorage` (`tmr_scroll_positions_v1 > 40`) on `POP` mount, and deferred `HomeBelowFold` until interaction or `2800ms`.
  - Matched `HomeHeroStaticFallback.tsx` and build-time `homeRootShell` Frame-0 `EXPLORE SERVICES` CTA + bottom bar to hydrated markup (`0` layout jump on hydration).
  - Wired `tmr:below-fold-mounted` + `scheduleScrollSyncRefresh` in `HomeBelowFold.tsx` and `FaqCtaSection.tsx` (`320ms` refresh).
- **WebGL & Layout Overhead Reduction (`PpfInteractiveSurface.tsx`, `ScrollyHero.tsx`, `Navbar.tsx`, `FloatingWhatsApp.tsx`):**
  - Deferred `PpfInteractiveSurface.tsx` WebGL context creation and shader compilation into its `IntersectionObserver` (`rootMargin: '550px 0px'`).
  - Removed `getBoundingClientRect()` forced layout reads from `__TMR_HERO_TELEMETRY__()` (`ScrollyHero.tsx`), synchronized mobile `estContainerFactor` (`4.2` / `4.8`), deferred neighbor prefetch around frame `0` until scroll, protected frame-0 LCP `poster.decode()` + `140ms` (`2200ms` Slow-4G cap) before atlas boot, and aborted Stage-2 full-atlas upgrade on active mobile scrub.
  - Deferred `Navbar.tsx` `updateDockRect()` until hover and removed the `50ms` timer state update in `FloatingWhatsApp.tsx`.
- **Lenis POP Back-Scroll Restoration (`ScrollManager.tsx`):** Fixed initial-mount reset to apply only on `reload`, called `lenis.resize()` before `lenis.scrollTo(...)` on POP/hash jumps (eliminating stale `ProductDetailPage` height clamping of `/products` back-scroll from `1604 -> 900` down to exact `1604 -> 1604`), and added `restorePendingRef` + `settledKeyRef` guards against transient scroll overwrites.

### 3. WCAG 2.2 AA Accessibility Fixes
- **Carousel Target-Size & Keyboard Integrity (`ProductHeroCarousel.tsx`):** Set DOM `.inert = !isInteractiveCard`, `style.pointerEvents`, and `tabIndex={isActive ? 0 : -1}` on non-active background cards so overlapping mobile 3D strips never trigger `axe-core` `target-size` violations while retaining all `<button aria-pressed>` elements in DOM order for arrow-key navigation.
- **Deferred Hydration Heading Hierarchy & Contrast (`Footer.tsx`):** Updated footer section headings (`NAVIGATION`, `SERVICES`, `CONTACT`, `CONNECT`) from `<h3>` to `<h2>` (resolving `H1 -> H3` heading-order skips when `HomeBelowFold` is deferred) and raised Zone 1–3 label opacity (`#F5F4EF/75`).
- **CSP-Safe `axe-core` Evaluation (`tests/accessibility.spec.mjs`, `tests/production-smoke.spec.mjs`):** Switched `axe-core` injection from `page.addScriptTag({ path })` to `page.evaluate(axeSource)` via CDP `Runtime.evaluate`, allowing full WCAG 2.2 AA auditing on live Vercel preview and production without weakening `vercel.json` strict `script-src 'self' https://va.vercel-scripts.com`.

### 4. Security Hardening (`api/contact.ts`, `tests/`, `.github/workflows/ci.yml`)
- **Contact API (`api/contact.ts` & `tests/contact-api.test.mjs`):** Added `toWellFormedString` normalization for lone UTF-16 surrogates prior to `encodeURIComponent`, tightened `sanitizeHeaderValue` (`[\x00-\x1F\x7F\u0085\u2028\u2029]+`) and `sanitizeIdempotencyKey` (`^[\x21-\x7E]{8,256}$`), verified `12/12` unit subtests (`405`/`415`/`413`/`400`/honeypot/missing key/`502` retry w/ preserved `Idempotency-Key`/`504` timeout/`429` rate limit/`nosniff` + UTF-16 safety).
- **Preview Auth & CI Hardening (`tests/lib/previewAuth.mjs`, `tests/seo.test.mjs`, `.github/workflows/ci.yml`):**
  - Routed `tests/seo.test.mjs` through `tests/lib/previewAuth.mjs` (`assertSafePreviewTarget`, `resolveOriginScopedPreviewCookies`, `PRODUCTION_AUDIT=1` lock).
  - Fixed `\b` regex boundary in `_vercel_share=` redaction, failed closed in `resolveOriginScopedPreviewCookies` when non-loopback metadata verification is disabled without supplied metadata, and added `15s` transient timeout retries on Vercel edge `307` share-cookie handshakes.
  - Applied `redactSecrets(..., getEnvPreviewSecrets())` across failure logs in `accessibility.spec.mjs`, `e2e-phase3.spec.mjs`, and `seo.test.mjs`, and scoped `.github/workflows/ci.yml` with `permissions: contents: read`.

---

## C. Performance & Quality Results by Environment

> **Environment Attribution:** Baseline production (`ea3da97c`), Final Local (`http://127.0.0.1:4177`), Final Vercel Preview (`dpl_H8yEB8qcPntcjnsLmEoqVRhBuMej`), and Live Production (`55a5542` / `dpl_YWZ9hjMXD7egssQH6MwdMGbwkWYR`) metrics are reported separately from actual archived JSON/trace runs.

### 1. Official Google Lighthouse Comparison: Production Baseline (`ea3da97c`) vs Final Production (`55a5542`)

#### Desktop (`reports/phase2/corrections/prod-baseline-lighthouse.json` vs `reports/phase3/prod-lighthouse.json`, 3 reps per route)
| Route | Baseline Perf (`ea3da97c`) | Final Perf (`55a5542`, Runs) | Final A11y / BP / SEO | Baseline LCP -> Final LCP | Baseline TBT -> Final TBT | Baseline Bytes -> Final Bytes |
|---|---:|---:|---:|---:|---:|---:|
| `/` | `99` `[92,99,100]` | **`100`** `[87,100,100]` | **100 / 100 / 100** | `606 ms` -> **`560 ms`** | `80 ms` -> **`0 ms`** | `14,457 KB` -> **`1,059 KB`** |
| `/services` | `85` | **`100`** `[100,100,100]` | **100 / 100 / 100** | `2,436 ms` -> **`497 ms`** | `70 ms` -> **`9 ms`** | `13,258 KB` -> **`303 KB`** |
| `/products` | `99` | **`100`** `[100,100,100]` | **100 / 100 / 100** | `900 ms` -> **`513 ms`** | `27 ms` -> **`5 ms`** | `12,189 KB` -> **`216 KB`** |
| `/gallery` | `97` | **`100`** `[100,100,100]` | **100 / 100 / 100** | `1,131 ms` -> **`526 ms`** | `15 ms` -> **`6 ms`** | `19,022 KB` -> **`226 KB`** |
| `/about` | `86` | **`100`** `[100,90,100]` | **100 / 100 / 100** | `2,519 ms` -> **`500 ms`** | `48 ms` -> **`0 ms`** | `6,597 KB` -> **`378 KB`** |
| `/contact` | `86` | **`100`** `[100,100,100]` | **100 / 100 / 100** *(rep 3 SEO `92`)* | `2,442 ms` -> **`451 ms`** | `57 ms` -> **`0 ms`** | `3,120 KB` -> **`272 KB`** |

#### Mobile (`reports/phase2/corrections/prod-baseline-lighthouse.json` vs `reports/phase3/prod-lighthouse.json`, 3 reps per route)
| Route | Baseline Perf (`ea3da97c`) | Final Perf (`55a5542`, Runs) | Final A11y / BP / SEO | Baseline LCP -> Final LCP | Baseline TBT -> Final TBT | Final CLS | Baseline Bytes -> Final Bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| `/` | `87` `[89,79,87]` | **`93`** `[87,93,95]` | **100 / 100 / 100** | `1,702 ms` -> **`1,526 ms`** | `456 ms` -> **`229 ms`** | **`0`** | `5,124 KB` -> **`284 KB`** |
| `/services` | `60` | **`92`** `[95,91,92]` | **100 / 100 / 100** | `11,854 ms` -> **`1,408 ms`** | `455 ms` -> **`349 ms`** | **`0`** | `12,418 KB` -> **`1,280 KB`** |
| `/products` | `80` | **`96`** `[96,96,97]` | **100 / 100 / 100** | `3,072 ms` -> **`1,634 ms`** | `527 ms` -> **`209 ms`** | **`0`** | `12,237 KB` -> **`266 KB`** |
| `/gallery` | `85` | **`92`** `[92,96,90]` | **100 / 100 / 100** | `3,277 ms` -> **`1,721 ms`** | `295 ms` -> **`338 ms`** | **`0`** | `18,679 KB` -> **`196 KB`** |
| `/about` | `65` | **`96`** `[96,86,98]` | **100 / 100 / 100** | `12,466 ms` -> **`1,621 ms`** | `393 ms` -> **`202 ms`** | **`0`** | `6,241 KB` -> **`329 KB`** |
| `/contact` | `55` | **`94`** `[96,94,94]` | **100 / 100 / 100** | `12,954 ms` -> **`1,592 ms`** | `364 ms` -> **`277 ms`** | **`0`** | `2,797 KB` -> **`261 KB`** |

- **Local Lighthouse (`reports/phase3/local-lighthouse.json`, 36 runs):** Desktop Perf median **`100`** on all `6` routes (`/` `[96,100,100]`, others `[100,100,100]`, TBT `0 ms`); Mobile Perf **`98`** on `/`, **`96`** on `/services`, **`95`** on `/products`, **`97`** on `/gallery`, **`95`** on `/about`, **`96`** on `/contact`; **A11y=100, BP=100, SEO=100, CLS=0** on all `36/36` runs.
- **Vercel Preview Lighthouse (`reports/phase3/preview-lighthouse.json`, `dpl_H8yEB8qcPntcjnsLmEoqVRhBuMej`):** Desktop Perf median **`100`** on `/`, `/services`, `/products`, `/gallery`, `/about` (`90` on `/contact`), Mobile Perf **`95`** median on `/` (`[95,96,93]`, LCP `1,757–1,788 ms`), **`92–95`** on secondary routes, **`A11y=100`** across all runs *(Preview `BP=92` / `SEO=69` are expected from Vercel's `X-Robots-Tag: noindex` preview header and injected `vercel.live` preview toolbar blocked cleanly by CSP).*

### 2. Chrome DevTools MCP Real-Browser Performance Traces
| Environment | Desktop `1440×900` (1× CPU) | Mobile `390×844` (Slow 4G + 4× CPU) | Console Errors |
|---|---|---|---|
| **Local Dist (`127.0.0.1:4177/`)** | LCP `720 ms`, CLS `0.00`, `0` RenderBlocking | LCP `2,344 ms` (`TTFB 571`, `LoadDelay 191`, `Load 1379`, `RenderDelay 203`), CLS `0.00` | `0` |
| **Vercel Preview (`dpl_H8yEB8qcPntcjnsLmEoqVRhBuMej`)** | LCP **`432 ms`** (`TTFB 76`, `RenderDelay 356`), CLS `0.00`, `0` RenderBlocking | LCP **`1,408 ms`** (`TTFB 568`, `LoadDelay 122`, `Load 41`, `RenderDelay 677`), CLS `0.00` | Preview CSP block on `vercel.live` toolbar only |
| **Live Production (`https://tmraicarcare.com/`)** | LCP **`367 ms`** (`TTFB 88`, `RenderDelay 279`), CLS `0.00`, `0` RenderBlocking | LCP **`1,015 ms`** (`TTFB 566`, `LoadDelay 136`, `Load 7`, `RenderDelay 306`), CLS `0.00` | **`0`** (`<no console messages found>`) |

### 3. Route Loading, Soft Navigation & Hero Sequence Telemetry
- **Soft Navigation & Scroll Restoration (`reports/phase3/prod-loading.json` & `preview-loading.json`):**
  - Persistent shell: `headerSameNode: true`, `footerSameNode: true`.
  - Production route transitions: `homeToServicesMs: 394 ms`, `servicesToProductsMs: 516 ms` (`384 ms` / `440 ms` on preview).
  - `/products` Back navigation (`POP`): `1,604 px -> 0 px (/products/:slug) -> 1,604 px`, **`backScrollRestoredWithin40Px: true`** (`0 px` delta).
  - Live Production Mobile Slow-4G Playwright LCP: `/` `1,924 ms` (`385.1 KB`, `CLS 0.0016`, `0` failed requests), `/about` `1,928 ms`, `/products` `1,196 ms`, `/services` `3,348 ms`, `/gallery` `3,420 ms`, `/contact` `3,356 ms`.
- **Hero Convergence Regression (`tests/hero-convergence.spec.mjs`):** Passed against Local, Vercel Preview (`49s`), and **Live Production `https://tmraicarcare.com/` (`30.8s`)** — including Mobile Slow 4G + 4x CPU slow forward, stop-and-resume, multi-pause, reverse, mid-flight override, endpoints, and Desktop cold idle cap + 60-frame atlas upgrade.
- **Hero Benchmark (`reports/phase3/local-hero.json` & `prod-hero.json`):**
  - **Local (`127.0.0.1:4177`):** **`43/43` scenarios passed** (`functionalGatePassed: true`, `qualityGatePassed: true`, `gateFailures: []`), Mobile Slow 4G `fastForward` `highResConvergeHoldMaxMs` p50 `2,024.6 ms` / max `3,409.6 ms`, `0` aborts, `0` retries.
  - **Live Production (`https://tmraicarcare.com/`, `prod-hero.json`):**
    - `Desktop Cold` (3/3): `fastForward 25.48 fps`, `fastReverse 28.65 fps`, `slowForward 13.33 fps`, `stopAndResume 16.72 fps`, `burstsAndReversal 17.05 fps` — **`100%` converged & settled, `0` aborts, `0` retries**.
    - `Mobile Slow 4G + 4x CPU` (3/3): `fastForward 5.93 fps (holdMax p50 849.3 ms)`, `fastReverse 16.54 fps (131.8 ms)`, `slowForward 3.10 fps (1,281 ms)`, `stopAndResume 4.26 fps (1,640.5 ms)`, `burstsAndReversal 11.62 fps (120.7 ms)` — **`100%` converged & settled, `0` retries**.
    - `Mobile Mid-Tier`, `Mobile Reduced Motion`, and `Desktop Cold Extended` passed.
    - **Transparent Failure Disclosure:** In remote Playwright `phase1-rendering.mjs` runs against Vercel (`preview-hero.json` on `dpl_H8yEB8qcPntcjnsLmEoqVRhBuMej` and `prod-hero.json` on `https://tmraicarcare.com/`), prolonged rapid-fire scenario loops experienced isolated TCP/HTTP2 socket stalls in single scenarios (`prod-hero.json`: `desktop-warm.stopAndResume` `fetchStarted: 304`, `retryCount: 4`, `finalInFlight: 2`, `tgt=779 / disp=764`, `highResConvergeHoldMaxMs=7,366.1 ms > 2500`; `preview-hero.json`: `desktop-cold-2` & `mobile-slow4g-4x-3`), whereas targeted `slowForward` live preview checks (`48/48` frames, `0` retries, `0` aborts) and `hero-convergence.spec.mjs` converged cleanly.

---

## D. Automated Verification Ledger (Post-Final Code Edits)

| Suite / Check | Target | Outcome | Scope / Notes |
|---|---|---|---|
| `npx tsc --noEmit` & `npm run build` | Local source -> `dist/` | **Passed** | Strict TS, 77 canonical HTML + `404.html`, patched `__vitePreload` assertion |
| `npm run test:unit` | Local | **33 / 33 passed** | `heroEngine.test.mjs`, `previewAuth.test.mjs`, `asset-integrity.test.mjs` |
| `node tests/contact-api.test.mjs` | Mocked handler | **12 / 12 passed** | Validation, escaping, honeypot, UTF-16 surrogates, `502` retry, `504`, `429` (`0` real emails) |
| `node tests/seo.test.mjs` | Preview (`dpl_H8yEB8`) & Prod (`tmraicarcare.com`) | **Passed** | `77` canonical routes (`200`), unknown paths (`404` + `noindex`), `/api/*` (`404`), `/services/` (`308`), `robots.txt` (`200`), `sitemap.xml` (`200`) |
| `node tests/accessibility.spec.mjs` | Preview & Live Prod | **35 / 35 passed (0 violations)** | Desktop (`1440×900`) & Mobile (`390×844`) WCAG 2.2 AA (`reports/phase3/prod-a11y.json`) |
| `node tests/production-smoke.spec.mjs` | Live Prod (`PRODUCTION_AUDIT=1`) | **Passed (`0` violations)** | HTTP/CSP/HSTS/XCTO/RP/PP headers, live `404`, `GET /api/contact` (`405`), invalid POST (`400`), `0` console/page errors |
| `node tests/e2e-phase3.spec.mjs` | Preview & Live Prod | **Passed** | Chromium desktop, Chromium mobile reduced motion, WebKit desktop (`reports/phase3/prod-e2e.json`) |
| `node tests/hero-convergence.spec.mjs` | Preview (`49s`) & Live Prod (`30.8s`) | **Passed** | Desktop idle cap + Mobile Slow 4G + 4x CPU |
| `node tests/e2e-phase2.spec.mjs` | Preview (`dpl_H8yEB8`) | **Passed (`95.6s`)** | Persistent shell, prefetch, chunk recovery, POP back-scroll, reduced motion, WebKit |
| `node tests/e2e-phase1.spec.mjs` | Preview (`dpl_H8yEB8`) | **Passed (`279.9s`)** | Desktop Hero, Touch Scroll, Reduced Motion, Fault Recovery, `300`-cell matrix, `63` SKUs, Firefox, WebKit |
| `npm audit --omit=dev` | Production deps | **0 vulnerabilities** | Clean production dependency tree |
| Live Vercel Runtime Logs (`dpl_YWZ9hj`) | Live Prod | **0 error logs** | Clean serverless runtime during audit window |
| Physical Android Hardware | N/A | **Not connected (`0` `adb` devices)** | Tested via Chromium/Playwright/Lighthouse mobile emulation (`390×844`, `412×823`, Slow 4G + 4× CPU) |
