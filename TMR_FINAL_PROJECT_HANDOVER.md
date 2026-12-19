# TMR AI Car Care — Final Project Handover Document

**Client Website:** `https://tmraicarcare.com/`  
**Apex Domain:** `tmraicarcare.com` *(primary canonical; `www.tmraicarcare.com` redirects HTTP `308` -> `https://tmraicarcare.com`)*  
**GitHub Repository:** `https://github.com/Balashanmugam30/Tmr` (`main`)  
**Vercel Project:** `tmraicarcare` (`prj_F3I3O5OWbjPvhbMfCx1xWdESo2dK` under team `balashanmugam-ss-projects-171c4097`)  
**Production Branch:** `main` @ `55a5542d12066e8ef04121f103980f9c4a3c1e3b` *(plus this handover doc & final production telemetry commit)*  
**Active Production Deployment:** `dpl_YWZ9hjMXD7egssQH6MwdMGbwkWYR` (`READY`, region `iad1`)  
**Rollback Baseline Deployment:** `dpl_45udTmD49jASCFVMd79wSvjraFJq` (`main` @ `ea3da97c4090b30df73587542c78d6c20066560a`)

---

## 1. Architecture Summary Across Phases 1–3

- **Hero Cinematic Engine (`src/sections/home/ScrollyHero.tsx`, `heroEngine.ts`):**
  - Preserves all `960` desktop (`public/hero-sequence/`) and `960` mobile (`public/hero-sequence-mobile/`) WebP frames bit-for-bit vs `ea3da97c4090b30df73587542c78d6c20066560a`.
  - Renders an optimized Frame-0 AVIF/WebP LCP backdrop (`public/opt/hero/poster-*`), defers atlas/frame booting until scroll/idle past LCP (`poster.decode()` protected), adapts concurrency/memory caps to viewport tier and measured runtime RTT/decode latency, uses `16`-frame mobile bootstrap atlas (`hero-bootstrap-atlas-16`) & `60`-frame full fallback atlas (`hero-fallback-atlas-60`) with directional monotonicity and anti-downgrade guards, and converges to exact high-res target frames on settle without blocking native scrolling or Lenis.
- **Media, Fonts & Code-Splitting (`vite.config.ts`, `src/utils/media.ts`, `src/utils/productLoader.ts`, `src/styles/fonts-*.css`):**
  - All `139` non-hero images optimized into responsive `<picture>` AVIF/WebP variants (`public/opt/images/`); all `10` videos faststart-encoded with stripped audio (`public/opt/videos/`) and viewport-aware lazy switching (`LazyVideo.tsx`, `useVideoViewportPlayback.ts`).
  - All Google Fonts self-hosted in `public/opt/fonts/*.woff2` (`0` external Google Fonts requests).
  - `63` product detail catalogs split into per-slug dynamic JSON chunks (`src/data/products/details/*.json`), keeping `src/data/productsIndex.json` outside non-`/products` JS chunks.
  - Critical `index-*.css` (`17.05 kB` gzip) and route-specific `/about` CSS inlined into `<style data-tmr-inline-css>` at build time, with Vite's `__vitePreload` patched cleanly to avoid duplicate fetches on deferred chunks (`HomeBelowFold.tsx`).
- **Navigation, Scroll & Chunk Recovery (`src/layouts/RootLayout.tsx`, `ScrollManager.tsx`, `ChunkErrorBoundary.tsx`):**
  - Persistent header & footer shell (`headerSameNode: true`, `footerSameNode: true`).
  - Intent-based route prefetching (`src/utils/routePrefetch.ts`) and automatic `sessionStorage`-cooldown chunk reload recovery on transient offline/stale-deploy failures.
  - `ScrollManager.tsx` preserves per-history-key scroll across SPA Back/Forward (`lenis.resize()` + `restorePendingRef` + `settledKeyRef` guards) and resolves hash anchors cleanly.
- **Technical SEO, Structured Data & HTTP Correctness (`vite.config.ts`, `src/utils/seo.ts`, `src/utils/seoSchemas.ts`, `vercel.json`, `api/404.ts`):**
  - `77` statically pre-built canonical HTML routes (`public/sitemap.xml` & `public/robots.txt` aligned on `https://tmraicarcare.com`), per-route `<link rel="canonical">`, Open Graph/Twitter tags, and Schema.org JSON-LD (`AutoRepair`, `WebSite`, `Service`, `Product`, `BreadcrumbList`).
  - Unknown HTML paths return real HTTP `404` via `dist/404.html` (`noindex, follow`, no canonical, `0` business JSON-LD). Unknown `/api/*` endpoints fall through `/api/(.*)` rewrite in `vercel.json` to `api/404.ts` returning HTTP `404` JSON.
- **Security & Contact API (`api/contact.ts`, `vercel.json`):**
  - `vercel.json` enforces `Content-Security-Policy` (`script-src 'self' https://va.vercel-scripts.com`, `object-src 'none'`, `frame-ancestors 'self'`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, and `Permissions-Policy`.
  - `api/contact.ts` enforces `POST`-only (`405`), `application/json` (`415`), `16 KB` payload cap (`413`), malformed-JSON guard (`400`), honeypot trap, strict schema validation, HTML & header-injection sanitization, UTF-16 lone-surrogate normalization (`toWellFormedString`), sanitized `Idempotency-Key` forwarding across a single transient `502`/`503`/`504`/`429` retry, `6s` Resend fetch timeout (`504`), and per-IP sliding rate limiting (`429` + `Retry-After`). `RESEND_API_KEY` is stored encrypted in Vercel Project Environment Variables across `production`, `preview`, and `development`.

---

## 2. Key Commands for Ongoing Maintenance

| Purpose | Command |
|---|---|
| Type-check & Production Build | `npx tsc --noEmit && npm run build` |
| Unit & Asset Integrity Tests | `npm run test:unit` *(33 subtests: `heroEngine`, `previewAuth`, hero/media/font/SKU integrity)* |
| Contact API Security Tests *(mocked)* | `node tests/contact-api.test.mjs` *(12 subtests; sends zero live emails)* |
| Static & Live SEO Check | `node tests/seo.test.mjs` *(add `PRODUCTION_AUDIT=1 BASE_URL=https://tmraicarcare.com` for live checks)* |
| Live Production Read-Only Smoke | `PRODUCTION_AUDIT=1 node tests/production-smoke.spec.mjs` *(Linux/macOS)* / PowerShell `$env:PRODUCTION_AUDIT="1"; node tests/production-smoke.spec.mjs` |
| Live WCAG 2.2 AA Audit | `PRODUCTION_AUDIT=1 BASE_URL=https://tmraicarcare.com node tests/accessibility.spec.mjs` |
| Official Lighthouse Benchmark | `PRODUCTION_AUDIT=1 BASE_URL=https://tmraicarcare.com node tests/benchmarks/lighthouse-audit.mjs --routes all --reps 3 --secondary-reps 3 --profiles all --out reports/phase3/prod-lighthouse.json` |
| Hero Convergence Regression | `BASE_URL=https://tmraicarcare.com node tests/hero-convergence.spec.mjs` |

> **Preview Auth Security Rule:** Never commit `VERCEL_BYPASS_TOKEN`, `VERCEL_SHARE_URL`, or `_vercel_jwt`, and never pass preview bypass tokens during `PRODUCTION_AUDIT=1`. Use temporary `VERCEL_SHARE_URL` or `VERCEL_BYPASS_TOKEN` via environment variables only against authorized `tmraicarcare-*.vercel.app` previews (`tests/lib/previewAuth.mjs`).

---

## 3. Rollback & Emergency Recovery Procedures

If a future regression occurs in production on `https://tmraicarcare.com/`:

1. **Instant Vercel Alias Rollback (Recommended, < 10 seconds):**
   - Previous verified production baseline deployment ID: `dpl_45udTmD49jASCFVMd79wSvjraFJq` (`main` @ `ea3da97c4090b30df73587542c78d6c20066560a`)
   - Current Phase 3 release deployment ID: `dpl_YWZ9hjMXD7egssQH6MwdMGbwkWYR` (`main` @ `55a5542d12066e8ef04121f103980f9c4a3c1e3b`)
   ```bash
   vercel rollback dpl_45udTmD49jASCFVMd79wSvjraFJq --scope balashanmugam-ss-projects-171c4097 --yes
   ```
   *(Or promote/rollback inside Vercel Dashboard -> `tmraicarcare` -> Deployments.)*
2. **Git Rollback on `main` (Preserves History):**
   ```bash
   git checkout main
   git pull origin main
   git revert -m 1 55a5542d12066e8ef04121f103980f9c4a3c1e3b
   git push origin main
   ```

---

## 4. Developer Manual Acceptance Checklist

The following three operational checks were **intentionally not automated** in order to respect real-hardware and live client-email boundaries:

- [ ] **Live Contact Form E2E Delivery Check (`https://tmraicarcare.com/contact`):**
  Submit one real test enquiry via the live `/contact` form and confirm delivery arrives cleanly in the client inbox from Resend using the configured verified sending domain (`tmraicarcare.com` / `RESEND_API_KEY` verified in Vercel `production` environment).
- [ ] **Physical Mobile Device QA (`iOS Safari` & `Android Chrome`):**
  Open `https://tmraicarcare.com/` on physical Android (`0` physical `adb` devices were attached during automation) and iOS hardware over cellular 4G/Wi-Fi, scrub forward/reverse through all `960` hero frames, tap `SKIP INTRO` and the floating WhatsApp CTA, test the mobile navigation drawer and `/gallery` lightbox, and verify smooth touch inertia without viewport jump (`100svh`).
- [ ] **Search Console Coverage & CrUX Monitoring:**
  Verify `https://tmraicarcare.com/sitemap.xml` (`200 OK`, `77` URLs) inside Google Search Console and monitor Core Web Vitals field telemetry over the first 28 days.
