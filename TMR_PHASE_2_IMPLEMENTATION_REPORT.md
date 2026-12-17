# TMR AI Car Care — Phase 2 Media Optimization, Loading, Navigation & Corrections Report

**Project:** TMR AI Car Care (`https://tmraicarcare.com/`)  
**Repository:** `Balashanmugam30/Tmr`  
**Phase 2 Branch:** `perf/phase-2-media-navigation`  
**Verified Application Commit SHA:** `e7efd782b8c4b7afdea0ce57a79509c8fdd40275` *(with `reports/phase2/corrections/*`, `tests/benchmarks/phase1-rendering.mjs` timeout/cooldown hardening, and documentation synced in `HEAD`)*  
**Verified Vercel Preview Deployment:** `dpl_BXc7V5XG6iD6L1jwc8aT8KXCFB99` (`https://tmraicarcare-f64yta72i-balashanmugam-ss-projects-171c4097.vercel.app`, Branch Alias: `https://tmraicarcare-git-perf-c8dc59-balashanmugam-ss-projects-171c4097.vercel.app`)  
**Phase 1 Reference Baseline:** `perf/phase-1-mobile-rendering` @ `f7b5aefc3a072189432e0aed7fe7b96b2d436d7a`  
**Production Baseline (Untouched):** `main` @ `ea3da97c4090b30df73587542c78d6c20066560a` (Vercel Deployment `dpl_45udTmD49jASCFVMd79wSvjraFJq`)

---

## A. Executive Summary & Preservation Guarantees

Phase 2 media optimization, route-shell splitting, persistent chrome navigation, scroll restoration, self-hosted fonts, preview-authentication isolation, and the follow-up **`P2-V01`–`P2-V12` Final Corrections & Quality Gate** have been implemented, built, and verified end-to-end against both local production builds and the live Vercel preview (`dpl_BXc7V5XG6iD6L1jwc8aT8KXCFB99`).

### Preservation & Isolation Verified
- **Hero Frame Assets Unchanged:** All `960` desktop frames and `960` mobile hero frames (`1,920` files total) remain untouched, bit-for-bit, with identical Git blob hashes relative to `ea3da97c`. Zero video conversion or AI image regeneration occurred.
- **Content & Catalog Intact:** All `63` product routes, all service pages, and visual branding remain intact (`tests/e2e-phase1.spec.mjs` verified all `15` route templates × `20` viewport widths and `63/63` product routes across Chromium, Firefox, and WebKit).
- **Production & Protection Untouched:** `origin/main` remains cleanly at `ea3da97c4090b30df73587542c78d6c20066560a` (`dpl_45udTmD49jASCFVMd79wSvjraFJq`). Vercel Deployment Protection remains enabled (`ssoProtection` enforced on preview domains).
- **Zero Credential Leakage:** All automated runners (`phase1-rendering.mjs`, `phase2-loading.mjs`, `lighthouse-audit.mjs`, `e2e-phase1.spec.mjs`, `e2e-phase2.spec.mjs`, `hero-convergence.spec.mjs`) use `tests/lib/previewAuth.mjs` for origin-scoped cookie initialization (`addCookies` or origin-filtered headers) with no global `extraHTTPHeaders`, no cross-origin bypass headers, and zero committed bypass secrets or JWTs.
- **Strict Hero Quality Gate (`methodologyVersion: phase2-corrections-v3`):** Both `reports/phase2/corrections/local-hero.json` (`e7efd78`) and `reports/phase2/corrections/preview-hero.json` (`dpl_BXc7V5XG6iD6L1jwc8aT8KXCFB99`) achieved **`gatePassed: true`** (`gateFailures: []`, `44/44` total scenario runs settled and converged to exact high-resolution frames, `0` retries across preview scenarios).

### Six-Environment Attribution (`P2-V08`)
To prevent cross-environment conflation, all measurements in this report are attributed explicitly to one of six labeled environments:
1. **Production Baseline (`main`):** `ea3da97c4090b30df73587542c78d6c20066560a` (`dpl_45udTmD49jASCFVMd79wSvjraFJq`, `https://tmraicarcare.com`) — recorded in `reports/phase1/baseline-summary.json`, `reports/phase2/corrections/prod-baseline-routes.json`, and `reports/phase2/corrections/prod-baseline-lighthouse.json`.
2. **Phase 1 Local Reference:** `f7b5aefc3a072189432e0aed7fe7b96b2d436d7a` (`http://127.0.0.1:4173`) — recorded in `reports/phase2/baseline-routes.json`.
3. **Pre-Correction Phase 2 Local Candidate:** `8a68c880978a9ef7fc46b80c6f1809d5d28a39f7` (`http://127.0.0.1:4173`) — preserved in `reports/phase2/local-hero-candidate.json` and `reports/phase2/local-routes.json`.
4. **Pre-Correction Phase 2 Preview Candidate:** `8a68c880978a9ef7fc46b80c6f1809d5d28a39f7` (`dpl_AG1pHzhvA43wtqyMrGUPLrmp3naN`) — preserved in `reports/phase2/preview-hero.json` and `reports/phase2/preview-routes.json` (retains recorded mobile Slow-4G non-convergence failures).
5. **Corrected Phase 2 Local Verification:** `e7efd782b8c4b7afdea0ce57a79509c8fdd40275` (`http://127.0.0.1:4173`) — recorded in `reports/phase2/corrections/local-*.json`.
6. **Corrected Phase 2 Preview Verification:** `e7efd782b8c4b7afdea0ce57a79509c8fdd40275` (`dpl_BXc7V5XG6iD6L1jwc8aT8KXCFB99`) — recorded in `reports/phase2/corrections/preview-*.json`.

---

## B. Phase 2 Corrections Matrix (`P2-V01` – `P2-V12`)

| ID | Finding | Root Cause & Engineering Fix | Verified Before (`8a68c88` / Prior Baseline) | Verified After (`e7efd78` Preview & Local) |
|---|---|---|---|---|
| **P2-V01** | Mobile Slow-4G `slowForward` non-convergence | `findNearestAtlasTile` allowed directional overshoot beyond the target frame while uncached exact targets were starved behind speculative neighbors and permanently locked by strict `MAX_RETRIES_PER_FRAME` (`2`). Fixed in `src/sections/home/heroEngine.ts` (`approachingMonotonic` `<=55` frame radius, `deferNeighborsForSlowTarget`, `reserveTargetLane`, `isRetryExhausted(idx, isTarget)` giving active targets `5` retries) and `src/sections/home/ScrollyHero.tsx`. | Preview `8a68c88` `mobileSlow4G[0]`: `1.36 fps`, `4,532.1 ms` `holdMax`, `finalDisplayedFrame: 448` vs `target: 434` (`atlas: true`, `settled: false`, `finalConverged: false`). | Preview `dpl_BXc7V5` p50: **`5.42 fps`**, `holdMax: 1,025.7 ms`, `convMs: 950 ms`, **`100%` exact/settled**, `0` retries (`tests/hero-convergence.spec.mjs`: `841 ms`). Local p50: **`5.40 fps`**, `holdMax: 1,023.2 ms`, `convMs: 971 ms`, **`100%` settled**. |
| **P2-V02** | Mobile Slow-4G `stopAndResume` non-convergence | Resumed scrubs left background jobs queued behind stale positions while `ScrollyHero.tsx` skipped exact target redraws or starved after transient socket timeouts. Added settled queue pruning (`maxLocalRetentionRadius = 4`, `signedOffset < -2` trimmed on settle, `boundedAhead = 4`, `boundedReverse = 2`, `aheadBackfillRadius = 3`, `reverseBackfillRadius = 2`), byte-0 timeout retry restoration, `decodeGraceMs = 3600`, EWMA adaptation on timeout/error, and exact-target redraw protection. | Preview `8a68c88` `mobileSlow4G[0]`: `1.51 fps`, `4,564.8 ms` `holdMax`, `finalDisplayedFrame: 767` vs `target: 781` (`atlas: true`, `settled: false`, `finalConverged: false`). | Preview `dpl_BXc7V5` p50: **`6.73 fps`**, `holdMax: 1,144.7 ms` (rep2 max `1,260.0 ms`), `convMs: 1,209 ms`, **`100%` exact/settled**, `0` retries (`tests/hero-convergence.spec.mjs`: `3,060 ms`). Local p50: **`7.06 fps`**, `convMs: 1,044 ms`, **`100%` settled**. |
| **P2-V03** | Benchmark convergence & aggregation integrity | Updated `tests/benchmarks/phase1-rendering.mjs` to `schemaVersion: 3` (`methodologyVersion: phase2-corrections-v3`): separated `indexConverged` vs `exactHighResConverged` vs `neighborRequestsDrained`, excluded intentional user pauses from hold timers, executed extended scenarios across all `3` reps of `desktopCold` and `mobileSlow4G`, fixed `reducedMotionStaticCheck` gate validation, and enforced non-zero exit via `collectGateFailures`. | `8a68c88` omitted `gatePassed`, aggregated only 2 scenarios for desktop/mobile reps, and had a gate-check mismatch on `reducedMotionStaticCheck`. | **`gatePassed: true`**, `gateFailures: []`, exit `0` across both `local-hero.json` and `preview-hero.json` (`3` reps × full scenarios + `desktopWarm` + `desktopExtended` + `mobileMidTier` + `mobileReducedMotion`). |
| **P2-V04** | Desktop rendering regressions (`fastForward`, `slowForward`, `stopAndResume`, atlas trap) | Fixed desktop direct `FALLBACK_ATLAS_URL` (`60`-frame atlas) loading (`preferDirectFullAtlas`) avoiding the `16`-frame bootstrap atlas trap; pruned stale scrub jobs when settled so background fetches cannot stall new targets; added byte-0 timeout retry protection under HTTPS keepalive drops. | Preview `8a68c88` `desktopCold` p50 `fastForward: 9.26 fps` (`holdMax 283.8 ms`), `rep0 settled: false`; `desktopWarm` `slowForward settled: false` (`433.5 ms`), `stopAndResume settled: false` (`582.1 ms`). | Preview `dpl_BXc7V5` `desktopCold` p50: `fastForward` **`23.03 fps`** (`holdMax 249.1 ms`, `conv 1,141 ms`), `fastReverse` **`24.88 fps`** (`152.1 ms`), `slowForward` **`11.98 fps`** (`217.0 ms`), `stopAndResume` **`21.94 fps`** (`198.7 ms`), `burstsAndReversal` **`13.25 fps / 22.55 idx/s`** (`201.9 ms`); `desktopWarm` **`100%` settled (`133–198.9 ms` max hold)**; `0` retries. |
| **P2-V05** | Mobile reverse & mid-tier regressions | Fixed reverse atlas overshoot (`findNearestAtlasTile` directional guard + `selectBestRenderSource` anti-downgrade `<=8`) and upgraded Slow-4G fallback convergence. | Phase 1 baseline `ea3da97c` Mobile `fastForward`: `1.13 fps` (`1,862.4 ms`), `fastReverse`: `5.14 fps` (`499.5 ms`); `8a68c88` preview `fastReverse`: `14.90 fps`. | Preview `dpl_BXc7V5`: Mobile Slow-4G `fastReverse` **`15.35 fps`** (`131.4 ms` p50 holdMax, `170 ms` conv), `burstsAndReversal` **`13.46 fps` / `23.56 idx/s`** (`83.3 ms` holdMax, `183 ms` conv); `mobileMidTier` (`4.5 Mbps / 70 ms / 4x`) `fastForward` **`14.27 fps`** (`138.9 ms`), `fastReverse` **`18.65 fps`** (`119.3 ms`), `100%` settled, `0` retries. |
| **P2-V06** | LCP startup contention & initial paint regression | Deferred hero multi-frame & atlas boot past LCP (`startHeroMediaBoot` triggered on scroll/idle callback) and eliminated pre-scroll warmup bursts (`idleAhead <= 2` + poster bitmap reuse). | `ea3da97c` Desktop Cold `/` LCP `4,220 ms` (Playwright routes); `8a68c88` Preview `mobileSlow4G` LCP `2,684 ms` / `preview-routes` mobile `/` `3,096 ms`. | Preview Chrome DevTools MCP Desktop `/`: **`832 ms`** (`H1`, `TTFB 70 ms`, `Render delay 762 ms`); Lighthouse Desktop `/` **`688 ms`** preview / **`785 ms`** local; Lighthouse Mobile `/` **`1,894 ms`** preview / **`2,369 ms`** local. Raw CDP Playwright Slow-4G mobile `/`: `3,284 ms` (`hero`) / `3,196 ms` (`routes`) — transparently diagnosed in Section E. |
| **P2-V07** | Official Google Lighthouse Performance Category | Added `tests/benchmarks/lighthouse-audit.mjs` (`lighthouse@^13.9.0`, `chrome-launcher@^1.2.3`, `npm audit`: `0` vulnerabilities) with host-only `_vercel_jwt` cookie injection (`resolveOriginScopedPreviewCookies`) and `disableStorageReset: true` on protected previews only. | No official Lighthouse Category scores in pre-correction `8a68c88` artifacts. Production `ea3da97c` Mobile secondary routes scored **`55–85`** (`/services 60`, `/about 65`, `/contact 55`). | Full 6-route Desktop & Mobile Lighthouse audits recorded across Production, Local (`e7efd78`), and Preview (`dpl_BXc7V5`): Preview Desktop **`100` median** on `/` (`[67, 100, 100]`) & **`99–100`** secondary; Local Desktop **`100` median** across all `6` routes (`[90, 100, 100]` on `/`); Preview Mobile **`90–97`** (`/` **`90`**, secondary **`92–97`**); Local Mobile **`94–98`**. |
| **P2-V08** | Baseline attribution discipline | Enforced explicit git commit + deployment ID + base origin tagging in every benchmark schema and separated untouched production `ea3da97c` (`dpl_45udTm`), Phase 1 `f7b5aefc`, pre-correction `8a68c88` (`dpl_AG1pHz`), and corrected `e7efd78` (`dpl_BXc7V5`). | Single mixed baseline table without separated `ea3da97c` Lighthouse & route captures. | Six cleanly labeled environment baselines archived under `reports/phase1/`, `reports/phase2/`, and `reports/phase2/corrections/`. |
| **P2-V09** | Failed lazy route-chunk recovery | Updated `src/components/ChunkErrorBoundary.tsx` with `sessionStorage`-cooldown (`15s`) automatic hard reload on chunk import failures when `navigator.onLine` is true (clearing broken ES module cache), while rendering an accessible `role="alert"` fallback (`Retry Loading`, `Reload Page`, `Back Home`) without reload loops when offline or throttled in cooldown. | Transient chunk abort left user stuck on fallback UI unless manually reloading. | Verified in `tests/e2e-phase2.spec.mjs`: aborted `GalleryPage-*.js` automatically recovers to rendered `"Automotive in Focus"` heading with `0` `[role="alert"]` elements; persistent `AboutPage-*.js` abort performs `1` guarded reload and `0` further reloads inside cooldown. |
| **P2-V10** | Desktop homepage initial transfer bloat | Eliminated eager pre-scroll background hero frame fetches at `scrollY = 0` (`hasStartedScrolling` guard, idle cap, poster reuse). | `8a68c88` Desktop Cold `/` transfer was `4,494.1 KB` (local) / `4,501.1 KB` (preview); `ea3da97c` production was `9,359.4 KB` (`55` reqs). | Preview Desktop Cold `/`: **`1,287.6 KB`** (`22` reqs, `0` external); Local Desktop Cold `/`: **`1,281.2 KB`** (`23` reqs, **`-71.5%`** vs `8a68c88`, **`-86.2%`** vs `ea3da97c`); `tests/hero-convergence.spec.mjs` verified `preScrollFrameRequests: 2` and `idleDrawDelta: 0`. |
| **P2-V11** | Responsive video viewport swaps & viewport playback | Hardened `src/components/LazyVideo.tsx` and `src/hooks/useVideoViewportPlayback.ts`: reactive `matchMedia('(max-width: 767px)')` & `navigator.connection` listeners, reactive `isConstrained` IntersectionObserver dependency, `key={isMobileViewport ? 'mobile' : 'desktop'}` remount, `resetKey: activeVideoSrc` IO re-attach, and `[showFallbackPoster, isMobileViewport]` imperative handle deps. | Static media/connection checks missed live desktop↔mobile resize swaps and left off-screen observers stale after source swap. | Verified in `tests/e2e-phase2.spec.mjs`: `#method` hero video swaps source cleanly across `1440px -> 390px` resize and pauses reliably when scrolled offscreen; zero broken images across Chromium and WebKit. |
| **P2-V12** | Benchmark evidence integrity & failed-run disclosure | Preserved pre-correction failing benchmarks (`reports/phase2/preview-hero.json`) untouched alongside clean new runs under `reports/phase2/corrections/`, and explicitly documented intermediate diagnostic failures during stabilization. | Only cherry-picked summary tables without explicit failed-run log. | Full failed & intermediate diagnostic history documented verbatim in Section D. |

---

## C. Official Google Lighthouse, Route Loading & Hero Telemetry Results

### 1. Official Google Lighthouse Audits (`reports/phase2/corrections/*-lighthouse.json`)

> **Methodology:** Cold HTTP cache via CDP `Network.clearBrowserCache` prior to every run (`/` run `3×` with median reported; `/services`, `/products`, `/gallery`, `/about`, `/contact` run `1×`). Desktop uses `1350×940` broadband emulation; Mobile uses Lighthouse Moto G Power `412×823` Slow-4G Lantern throttling. On protected `.vercel.app` preview URLs (`dpl_BXc7V5`), host-only `_vercel_jwt` cookie preservation (`disableStorageReset: true`) is used; Vercel preview headers/overlays result in preview `BP 92` and `SEO 69` vs `100 / 100` locally (`e7efd78`) and on `tmraicarcare.com` (`ea3da97c`).

#### Desktop Lighthouse (Median on `/`, Single Run on Secondary Routes)

| Route | Env | Perf (Runs) | A11y | BP | SEO | LCP (ms) | FCP (ms) | TBT (ms) | CLS | SI (ms) | Transfer (KB) | Reqs |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `/` | Prod (`ea3da97c`) | **99** `[92,99,100]` | 96 | 100 | 100 | 606 | 606 | 80 | 0 | 1,057 | 14,457 | 85 |
| `/` | Local (`e7efd78`) | **100** `[90,100,100]` | 96 | 100 | 100 | 785 | 259 | 27 | 0 | 618 | 1,283 | 24 |
| `/` | Preview (`dpl_BXc7V5`) | **100** `[67,100,100]`* | 96 | 92 | 69 | 688 | 330 | 26 | 0 | 746 | 1,141 | 24 |
| `/services` | Prod (`ea3da97c`) | **85** | 95 | 100 | 100 | 2,436 | 731 | 70 | 0 | 1,281 | 13,258 | 27 |
| `/services` | Local (`e7efd78`) | **100** | 95 | 100 | 100 | 587 | 262 | 7 | 0 | 566 | 448 | 23 |
| `/services` | Preview (`dpl_BXc7V5`) | **99** | 95 | 92 | 69 | 664 | 436 | 0 | 0 | 1,014 | 447 | 24 |
| `/products` | Prod (`ea3da97c`) | **99** | 95 | 100 | 100 | 900 | 627 | 27 | 0.02 | 1,055 | 12,189 | 82 |
| `/products` | Local (`e7efd78`) | **100** | 96 | 100 | 100 | 569 | 286 | 3 | 0 | 567 | 335 | 22 |
| `/products` | Preview (`dpl_BXc7V5`) | **99** | 96 | 92 | 69 | 638 | 443 | 104 | 0 | 986 | 334 | 23 |
| `/gallery` | Prod (`ea3da97c`) | **97** | 96 | 100 | 100 | 1,131 | 725 | 15 | 0 | 1,136 | 19,022 | 48 |
| `/gallery` | Local (`e7efd78`) | **100** | 96 | 100 | 100 | 539 | 273 | 4 | 0 | 666 | 339 | 16 |
| `/gallery` | Preview (`dpl_BXc7V5`) | **99** | 96 | 92 | 69 | 593 | 332 | 1 | 0 | 1,083 | 338 | 17 |
| `/about` | Prod (`ea3da97c`) | **86** | 96 | 100 | 100 | 2,519 | 686 | 48 | 0 | 1,092 | 6,597 | 30 |
| `/about` | Local (`e7efd78`) | **100** | 96 | 100 | 100 | 697 | 296 | 6 | 0.0004 | 579 | 511 | 27 |
| `/about` | Preview (`dpl_BXc7V5`) | **99** | 96 | 92 | 69 | 678 | 481 | 7 | 0.0004 | 1,058 | 509 | 28 |
| `/contact` | Prod (`ea3da97c`) | **86** | 97 | 100 | 100 | 2,442 | 600 | 57 | 0.01 | 1,170 | 3,120 | 37 |
| `/contact` | Local (`e7efd78`) | **100** | 97 | 100 | 100 | 613 | 287 | 0 | 0 | 529 | 405 | 18 |
| `/contact` | Preview (`dpl_BXc7V5`) | **100** | 97 | 92 | 69 | 660 | 496 | 0 | 0 | 869 | 404 | 19 |

*\*Note on Desktop `/` Run Variance:* On Preview (`dpl_BXc7V5`), Desktop `/` scored `[67, 100, 100]` (median **`100`**; Run 0 `tbtMs: 668`, `lcpMs: 1,210`, `1,289 KB` vs Runs 1–2 `tbtMs: 26/22`, `lcpMs: 688/676`, `1,141 KB`). Local Desktop `/` scored `[90, 100, 100]` (median **`100`**; Run 0 `tbtMs: 244`).

#### Mobile Lighthouse (Median on `/`, Single Run on Secondary Routes)

| Route | Env | Perf (Runs) | A11y | BP | SEO | LCP (ms) | FCP (ms) | TBT (ms) | CLS | SI (ms) | Transfer (KB) | Reqs |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `/` | Prod (`ea3da97c`) | **87** `[89,79,87]` | 100 | 100 | 100 | 1,702 | 1,702 | 456 | 0.01 | 1,982 | 5,124 | 60 |
| `/` | Local (`e7efd78`) | **94** `[94,94,94]` | 100 | 100 | 100 | 2,369 | 923 | 245 | 0 | 1,390 | 478 | 20 |
| `/` | Preview (`dpl_BXc7V5`) | **90** `[90,91,78]` | 100 | 92 | 69 | 1,894 | 850 | 411 | 0 | 1,691 | 336 | 21 |
| `/services` | Prod (`ea3da97c`) | **60** | 95 | 100 | 100 | 11,854 | 1,777 | 455 | 0 | 4,409 | 12,418 | 27 |
| `/services` | Local (`e7efd78`) | **96** | 95 | 100 | 100 | 2,534 | 931 | 120 | 0 | 1,600 | 1,425 | 24 |
| `/services` | Preview (`dpl_BXc7V5`) | **95** | 95 | 92 | 69 | 1,656 | 865 | 264 | 0 | 1,670 | 1,270 | 25 |
| `/products` | Prod (`ea3da97c`) | **80** | 95 | 100 | 100 | 3,072 | 1,707 | 527 | 0.01 | 2,083 | 12,237 | 84 |
| `/products` | Local (`e7efd78`) | **98** | 96 | 100 | 100 | 2,152 | 931 | 125 | 0 | 1,242 | 385 | 20 |
| `/products` | Preview (`dpl_BXc7V5`) | **93** | 96 | 92 | 69 | 1,799 | 1,302 | 292 | 0 | 1,476 | 251 | 21 |
| `/gallery` | Prod (`ea3da97c`) | **85** | 96 | 100 | 100 | 3,277 | 1,784 | 295 | 0 | 1,958 | 18,679 | 48 |
| `/gallery` | Local (`e7efd78`) | **98** | 96 | 100 | 100 | 2,144 | 922 | 112 | 0 | 1,228 | 308 | 15 |
| `/gallery` | Preview (`dpl_BXc7V5`) | **92** | 96 | 92 | 69 | 1,651 | 843 | 328 | 0 | 1,453 | 160 | 16 |
| `/about` | Prod (`ea3da97c`) | **65** | 96 | 100 | 100 | 12,466 | 1,742 | 393 | 0 | 1,896 | 6,241 | 30 |
| `/about` | Local (`e7efd78`) | **96** | 96 | 100 | 100 | 2,643 | 953 | 134 | 0 | 1,373 | 471 | 25 |
| `/about` | Preview (`dpl_BXc7V5`) | **96** | 96 | 92 | 69 | 1,894 | 1,233 | 214 | 0 | 1,505 | 343 | 26 |
| `/contact` | Prod (`ea3da97c`) | **55** | 97 | 100 | 100 | 12,954 | 1,871 | 364 | 0 | 29,488 | 2,797 | 36 |
| `/contact` | Local (`e7efd78`) | **96** | 97 | 100 | 100 | 2,523 | 927 | 137 | 0 | 1,186 | 402 | 17 |
| `/contact` | Preview (`dpl_BXc7V5`) | **97** | 97 | 92 | 69 | 1,935 | 828 | 178 | 0 | 1,658 | 276 | 18 |

---

### 2. Route Loading & Persistent Shell Telemetry (`reports/phase2/corrections/*-routes.json`)

| Route (`Desktop Cold`) | Prod `ea3da97c` KB (LCP / CLS / Ext) | Local `e7efd78` KB (LCP / CLS / Ext) | Preview `dpl_BXc7V5` KB (LCP / CLS / Ext) |
|---|---|---|---|
| `/` | `9,359.4 KB` (`4,220 ms` / `0.0018` / `4`) | `1,281.2 KB` (`484 ms` / `0` / `0`) | **`1,287.6 KB`** (`1,028 ms` / `0` / `0`) |
| `/services` | `17,043.1 KB` (`1,448 ms` / `0.0041` / `4`) | `723.1 KB` (`324 ms` / `0` / `0`) | **`722.0 KB`** (`792 ms` / `0` / `0`) |
| `/services/car-wash-cleaning` | `11,598.8 KB` (`1,564 ms` / `0.0272` / `5`) | `905.0 KB` (`292 ms` / `0.0001` / `0`) | **`903.9 KB`** (`760 ms` / `0.0001` / `0`) |
| `/products` | `7,951.1 KB` (`2,372 ms` / `0.0206` / `4`) | `369.1 KB` (`408 ms` / `0` / `0`) | **`368.4 KB`** (`880 ms` / `0` / `0`) |
| `/products/3m-perfect-it-ex-ac-rubbing-compound` | `650.0 KB` (`20,680 ms` / `0.0017` / `3`) | `313.3 KB` (`272 ms` / `0` / `0`) | **`312.6 KB`** (`768 ms` / `0` / `0`) |
| `/gallery` | `3,946.4 KB` (`1,156 ms` / `0.0020` / `4`) | `337.2 KB` (`352 ms` / `0` / `0`) | **`336.2 KB`** (`928 ms` / `0` / `0`) |
| `/about` | `6,692.2 KB` (`1,980 ms` / `0.0015` / `11`) | `606.6 KB` (`468 ms` / `0.0004` / `0`) | **`604.5 KB`** (`1,092 ms` / `0` / `0`) |
| `/contact` | `2,900.0 KB` (`2,040 ms` / `0.0070` / `11`) | `402.9 KB` (`308 ms` / `0` / `0`) | **`401.6 KB`** (`912 ms` / `0` / `0`) |
| `/privacy-policy` | `662.0 KB` (`1,248 ms` / `0.0008` / `3`) | `236.3 KB` (`252 ms` / `0` / `0`) | **`235.4 KB`** (`704 ms` / `0` / `0`) |
| `/terms` | `661.7 KB` (`1,300 ms` / `0.0012` / `3`) | `236.1 KB` (`252 ms` / `0` / `0`) | **`235.1 KB`** (`636 ms` / `0` / `0`) |

- **Self-Hosted Font Consolidation:** Production requested `3–11` external font/CDN assets per route (`7–21` font faces loaded). Both Local and Preview (`e7efd78`) load `2–8` subset local `.woff2` fonts with **`0` external requests**.
- **Persistent Shell & Scroll Restoration (`navigation`):**
  - Preview (`dpl_BXc7V5`): `headerSameNode: true`, `footerSameNode: true`, `/` → `/services` **`477 ms`**, `/services` → `/products` **`387 ms`**, `productsScrollBeforeDetail: 1604`, `detailScroll: 0`, `productsScrollAfterBack: 1604`, `backScrollRestoredWithin40Px: true`.
  - Local (`e7efd78`): `headerSameNode: true`, `footerSameNode: true`, `/` → `/services` **`229 ms`**, `/services` → `/products` **`289 ms`**, `1604 → 0 → 1604` (`backScrollRestoredWithin40Px: true`). (Compare Phase 1 reference `f7b5aefc`: `backScrollRestoredWithin40Px: false`, restored `0px`.)

---

### 3. Hero Animation Engine Benchmarks (`phase2-corrections-v3`)

All metrics below are `p50` across `3` repetitions for `desktopCold` and `mobileSlow4G` (plus single runs for `desktopWarm`, `desktopExtended`, `mobileMidTier`, and `mobileReducedMotion`).

#### Preview (`dpl_BXc7V5`) vs Local (`e7efd78`) Multi-Repetition Aggregates

| Profile & Scenario | Preview `uniqueFrameRate` | Preview `holdMax` | Preview `exactConvMs` | Local `uniqueFrameRate` | Local `holdMax` | Local `exactConvMs` | Settled & Exact (`100%`?) | Retries (p50) |
|---|---:|---:|---:|---:|---:|---:|---|---:|
| **Desktop Cold — `fastForward`** | `23.03 fps` | `249.1 ms` | `1,141 ms` | `28.66 fps` | `116.3 ms` | `1,140 ms` | **Yes (`3/3` both)** | `0` |
| **Desktop Cold — `fastReverse`** | `24.88 fps` | `152.1 ms` | `1,210 ms` | `32.13 fps` | `102.6 ms` | `1,252 ms` | **Yes (`3/3` both)** | `0` |
| **Desktop Cold — `slowForward`** | `11.98 fps` | `217.0 ms` | `1,048 ms` | `24.69 fps` | `100.2 ms` | `1,067 ms` | **Yes (`3/3` both)** | `0` |
| **Desktop Cold — `stopAndResume`** | `21.94 fps` | `198.7 ms` | `1,183 ms` | `34.00 fps` | `83.8 ms` | `1,188 ms` | **Yes (`3/3` both)** | `0` |
| **Desktop Cold — `burstsAndReversal`** | `13.25 fps` (`22.55 idx/s`) | `201.9 ms` | `1,111 ms` | `15.96 fps` (`25.46 idx/s`) | `132.6 ms` | `1,144 ms` | **Yes (`3/3` both)** | `0` |
| **Mobile Slow-4G — `fastForward`** | `11.00 fps` | `186.1 ms` | `2,429 ms` | `10.74 fps` | `207.1 ms` | `1,694 ms` | **Yes (`3/3` both)** | `0` |
| **Mobile Slow-4G — `fastReverse`** | `15.35 fps` | `131.4 ms` | `170 ms` | `13.52 fps` | `155.2 ms` | `166 ms` | **Yes (`3/3` both)** | `0` |
| **Mobile Slow-4G — `slowForward`** | `5.42 fps` | `1,025.7 ms` | `950 ms` | `5.40 fps` | `1,023.2 ms` | `971 ms` | **Yes (`3/3` both)** | `0` |
| **Mobile Slow-4G — `stopAndResume`** | `6.73 fps` | `1,144.7 ms` | `1,209 ms` | `7.06 fps` | `1,054.3 ms` | `1,044 ms` | **Yes (`3/3` both)** | `0` |
| **Mobile Slow-4G — `burstsAndReversal`** | `13.46 fps` (`23.56 idx/s`) | `83.3 ms` | `183 ms` | `13.36 fps` | `83.6 ms` | `169 ms` | **Yes (`3/3` both)** | `0` |

#### Extended, Warm, Mid-Tier & Reduced-Motion Runs (Preview `dpl_BXc7V5`)
- **`desktopWarm` (`lcpMs: 320 ms`):** `fastForward` `26.70 fps` (`133.0 ms`), `fastReverse` `27.79 fps` (`117.0 ms`), `slowForward` `14.01 fps` (`198.9 ms`), `stopAndResume` `25.41 fps` (`134.7 ms`), `burstsAndReversal` `17.91 fps` (`153.4 ms`) — **`5/5` settled & exact**, `0` retries.
- **`desktopExtended` (`lcpMs: 948 ms`):** `fastForward` `26.92 fps` (`185.1 ms`), `fastReverse` `28.10 fps` (`200.4 ms`), `slowForward` `13.29 fps` (`215.4 ms`), `stopAndResume` `20.17 fps` (`136.0 ms`), `burstsAndReversal` `13.11 fps` (`233.6 ms`) — **`5/5` settled & exact**, `0` retries.
- **`mobileMidTier` (`4.5 Mbps / 70 ms / 4x CPU`, `lcpMs: 1,992 ms`):** `fastForward` `14.27 fps` (`138.9 ms`, `convMs: 950 ms`), `fastReverse` `18.65 fps` (`119.3 ms`, `convMs: 180 ms`) — **`2/2` settled & exact**, `0` retries.
- **`mobileReducedMotion` (`lcpMs: 820 ms`):** `reducedMotionStaticCheck.allStaticChecksPassed: true`.

---

## D. Chrome DevTools MCP Trace, Automated Quality Gates & Audit Summary

### 1. Chrome DevTools MCP Live Preview Inspection (`dpl_BXc7V5XG6iD6L1jwc8aT8KXCFB99/?heroDebug=1`)
- **`performance_start_trace(autoStop: true, reload: true, ignoreCache: true)`:**
  - **LCP (`LCPBreakdown`):** **`832 ms`** (`H1` nodeId `87` — `TTFB: 70 ms` [`8.4%`], `Element render delay: 762 ms` [`91.6%`]).
  - **Render Blocking / CLS:** `0` render-blocking resources affecting FCP/LCP; visual layout stable.
  - **Forced Reflow:** `146 ms` total attributed in React/GSAP mount initialization.
  - **Idle State (`scrollY = 0`):** `fetchStarted: 3`, `fetchCompleted: 3`, `fetchAborted: 0`, `retryCount: 0`, `inFlightRequestCount: 0`, `queuedCount: 0`, `atlasLoaded: true` (`/hero-atlas/hero-fallback-atlas-60.5b9b8359.webp`, `8,847,360 B`), `decodedCacheSize: 3`, `cachedMiB: 20.27`, `displayedFrame: 0`.
  - **Live Mid-Hero Scroll After 33s Idle Trace (`scrollTo(0, 2745)`):** Initial stale HTTP/2 connection drops triggered `fetchTimedOut: 8` / `retryCount: 8` cleanly handled by the `ScrollyHero.tsx` retry & cooldown pipeline, fetching `frame-0480.webp [200]` and converging cleanly to **`displayedFrame: 479`**, `displayedIsAtlas: false`, `exactCacheHit: true`, `frameLag: 0`, verified visually via `take_screenshot`.
  - **Console on Protected Preview:** One CSP console notice blocking Vercel's injected preview toolbar script (`https://vercel.live/_next-live/feedback/feedback.js` blocked by `script-src 'self' https://va.vercel-scripts.com`); zero application errors.

### 2. Automated Verification Gate Results (`e7efd78`)
- `npm run test:unit`: **33 / 33 passed** (covers `tests/heroEngine.test.mjs`, `tests/previewAuth.test.mjs`, `tests/asset-integrity.test.mjs`).
- `npm run build` (`tsc && vite build`): **passed** (`1,744` modules, `15.65s`).
- `npm run test:hero-convergence`:
  - Local (`reports/phase2/corrections/local-hero-convergence.json`): **passed in `24.1s`** (`preScrollFrameRequests: 2`, `idleDrawDelta: 0`, `midConvergeMs: 1080`, Mobile Slow-4G `slowForward: 973 ms`, `stopAndResume: 2,738 ms`, `multiPauseAndSmallSteps: true`, `abortedCount: 0`, `retryCount: 0`).
  - Preview (`reports/phase2/corrections/preview-hero-convergence.json`): **passed in `41.2s`** (`preScrollFrameRequests: 2`, `idleDrawDelta: 0`, `midConvergeMs: 1102`, Mobile Slow-4G `slowForward: 841 ms`, `stopAndResume: 3,060 ms`, `multiPauseAndSmallSteps: true`, `abortedCount: 0`, `retryCount: 0`).
- `npm run test:e2e:phase2`:
  - Local (`reports/phase2/corrections/local-e2e-phase2-verify.json`): **passed in `33.2s`** across `18` route checks + chunk recovery + responsive `#method` video swap/pause.
  - Preview (`reports/phase2/corrections/preview-e2e-verification.json`): **passed in `67.6s`** across `18` route checks + chunk recovery + responsive `#method` video swap/pause (`reports/phase2/corrections/screenshots/*.png`).
- `npm run test:e2e` (`tests/e2e-phase1.spec.mjs`):
  - Local (`reports/phase2/corrections/local-e2e-phase1-verify.json`): **passed in `90.4s`** (`20` viewport widths × `15` route templates × `63` product routes × `chromium`, `firefox`, `webkit`).
  - Preview (`reports/phase2/corrections/preview-e2e-phase1-verification.json`): **passed in `142.9s`** (`20` viewport widths × `15` route templates × `63` product routes × `chromium`, `firefox`, `webkit`).

### 3. Specialist Agent Audit Trail & Remediation
Three specialist subagents reviewed the mid-correction candidate (`5e9e1c9`):
- **Security Auditor (`60e13c86`):** Returned **PASS** (`0` Critical, `0` High, `0` Medium; `4` Low defense-in-depth notes), verifying zero global `extraHTTPHeaders`, strict origin filtering in `tests/lib/previewAuth.mjs`, and refusal of credentials on loopback hosts (`127.0.0.1` / `localhost`).
- **Web Performance Auditor (`52b27322`):** Verified local Lighthouse `100` Desktop / `93` Mobile and flagged Lighthouse Desktop `/` Run 1 TBT variance plus raw CDP mobile LCP breakdown (`renderDelay` under `4x` CPU throttling).
- **Senior Code Reviewer (`cc11e968`):** Returned **REQUEST CHANGES** with `1` Critical issue (`reducedMotionStaticCheck` gate mismatch in `tests/benchmarks/phase1-rendering.mjs:848-856`) and `4` Required fixes across `src/components/LazyVideo.tsx`, `src/hooks/useVideoViewportPlayback.ts`, `tests/e2e-phase2.spec.mjs`, and `tests/benchmarks/lighthouse-audit.mjs`. **All `5` findings were fixed in subsequent commits (`658a28a`, `571734e`, `e7efd78`) and re-verified on live Vercel preview `dpl_BXc7V5XG6iD6L1jwc8aT8KXCFB99`.**

### 4. Failed & Incomplete Diagnostic Runs Log (`P2-V12` Transparency)
In compliance with strict benchmark integrity (`P2-V12`), all intermediate failures observed during the Phase 2 correction cycle are explicitly recorded:
1. **`8a68c88` / `dpl_AG1pHz` (`reports/phase2/preview-hero.json`):** Pre-correction benchmark failed mobile Slow-4G `slowForward` (`448` vs `434`, `4,532.1 ms` holdMax, `settled: false`) and `stopAndResume` (`767` vs `781`, `4,564.8 ms` holdMax, `settled: false`), plus Desktop `rep0` settle timeout (`desktopWarm` `slowForward`/`stopAndResume`). Preserved in `reports/phase2/` for permanent regression auditability.
2. **`5e9e1c9` & `658a28a` WAN Diagnostic Failures:** Intermediate live-preview runs uncovered two real runtime issues that were fixed in code before arriving at `e7efd78`: (a) `desktop-cold` overshoot `384 -> 448 -> 439 -> 434` on uncached targets before pruning stale scrub jobs (`e7efd78`), and (b) Slow-4G HTTP/2 keepalive byte-0 timeouts triggering early `retryExhausted` locks (`658a28a` + `e7efd78`).
3. **Lighthouse Protected-Preview Cookie Error (`658a28a` fix):** Initial `page.context().addCookies([{ name: '_vercel_jwt', url, path }])` threw `Cookie should have either url or domain` in Playwright until fixed in `tests/lib/previewAuth.mjs` (passing `domain` + `path` cleanly without `url` conflict).
4. **Cold Edge Latency Variance in Initial WAN Hero Verification:** Earlier preview benchmark passes hit cold Vercel edge misses before CDN warming (`goto` timeout raised to `90s` with `1500ms` remote cold settle cooldown in `tests/benchmarks/phase1-rendering.mjs`).

---

## E. Methodology Limitations, Known Caveats & Rollback Plan

### Known Methodology & Metric Caveats
- **Lighthouse Mobile (`1,894 ms` preview) vs Raw CDP Playwright Slow-4G (`3,284 ms` `hero` / `3,196 ms` `routes`):** Lighthouse simulates Slow-4G network Latency via Lantern modeling while keeping decoded main-thread trace timings at benchmark speed, whereas Playwright applies hard CDP `Network.emulateNetworkConditions` (`1.6 Mbps`, `150 ms` RTT) plus strict `4x` CPU throttling simultaneously on `poster-mobile-720.929d19a7.avif` (`32,532 B`, `~1,401 ms` network + `~1,499 ms` main-thread bundle execution under `4x` CPU).
- **Protected Preview Lighthouse `BP 92` / `SEO 69`:** Vercel's preview environment serves preview-only headers (`noindex`) and preview toolbar script injection (blocked by production CSP) that reduce Preview `BP` (`92`) and `SEO` (`69`). Local `e7efd78` serves **`100` Best Practices and `100` SEO** on all `6` audited routes, matching production `tmraicarcare.com` (`100` / `100`).
- **Software RGBA Memory Estimate:** Hero `estimatedDecodedRgbaBytes` values are conservative upper-bound calculations (`width × height × 4`) rather than driver VRAM telemetry, since Chrome does not expose exact GPU backing-store allocations over standard DOM/CDP APIs.
- **Deferred Phase 3 Scope:** Unreferenced legacy images noted in `reports/phase2/asset-inventory.json` (`/images/tmr-ai-car-care-logo.png`, `/images/products/3m/meguiars-m210-finishing-polish.jpg`, `/images/about/1.jpg`, `/favicon.png`), fine-tuning accessibility contrast ratios (`95–97` on secondary routes -> `100`), full schema/SEO audit on production domain post-promotion, and `api/contact.ts` hardening remain cleanly scoped to Phase 3.

### Instant Rollback Plan
Because `main` (`ea3da97c4090b30df73587542c78d6c20066560a` / `dpl_45udTmD49jASCFVMd79wSvjraFJq`) has never been altered:
- **Zero-downtime rollback if any preview regression were later promoted:** Re-promote `dpl_45udTmD49jASCFVMd79wSvjraFJq` in Vercel or `git checkout main && git push`.
- **Revert within Phase 2 branch:** `git revert --no-commit e7efd78..HEAD` or reset branch pointer to any verified SHA (`f7b5aefc` for Phase 1 cleanly isolated state).
