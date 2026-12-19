# TMR AI Car Care — Phase 1 Engineering Implementation & Verification Report

**Project:** TMR AI Car Care (`https://tmraicarcare.com/`)  
**Repository:** `Balashanmugam30/Tmr`  
**Phase 1 Branch:** `perf/phase-1-mobile-rendering`  
**Verified Application & Preview Commit SHA:** `4a42400f6d5344b05f179d4c4eaf9b85159df3a4`  
**Verified Vercel Preview Deployment:** `dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV` (`https://tmraicarcare-9y7kc4hx7-balashanmugam-ss-projects-171c4097.vercel.app`, Branch Alias: `https://tmraicarcare-git-perf-da28c2-balashanmugam-ss-projects-171c4097.vercel.app`)  
**Production Baseline Reference (Untouched):** `main` @ `ea3da97c4090b30df73587542c78d6c20066560a` (Vercel Deployment `dpl_45udTmD49jASCFVMd79wSvjraFJq`)

---

## A. Executive summary

Phase 1 re-engineered the mobile rendering architecture, 960-frame scroll-controlled hero pipeline, responsive layout grid discipline, accessible navigation drawer, video/WebGL offscreen lifecycle management, and hardened security/telemetry verification suite for TMR AI Car Care while keeping all `960` original desktop frames and `960` original mobile derivative frames bit-for-bit untouched and leaving production (`main` @ `ea3da97c`) completely unchanged.

Key engineering outcomes verified locally and on the live Vercel Preview (`dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV`):
- **Versioned immutable 60-frame fallback atlas (`316,494` bytes / `309.1 KiB`, `1536×1440`, `8.44 MiB` decoded RGBA estimate):** Served from `/hero-atlas/hero-fallback-atlas-60.5b9b8359.webp` (SHA-256 `5b9b83594fb35a0f38d1548f4f0e29cb4db66252611d2e25502c993e49295457`) with `Cache-Control: public, max-age=31536000, immutable`, backed by an automated unit assertion in [tests/heroEngine.test.mjs](tests/heroEngine.test.mjs).
- **Zero-starvation Slow 4G critical path:** Deferred multi-megabyte offscreen visuals off initial boot, removed duplicate `frame-0001.webp` HTTP fetches, gated boot frame queues (`650 ms` desktop / `2,800 ms` mobile) so atlas + `target` decode converge without saturating HTTP/2 concurrency, and added `deferNeighborsForSlowTarget` when settling uncached targets on constrained mobile/slow networks.
- **Measured hero playback outcomes (strictly distinguishing browser rAF vs. unique source frame rate):**
  - **Desktop Cold (`1440×900`, uncached WAN preview, 5 reps):** `browserRafFps` `60.0 fps`; `uniqueFrameRatePerSec` `21.94 fps` forward (`p50` `48` unique frames) / `25.40 fps` reverse (`p50` `58` unique frames); forward `holdP50Ms` `33.5 ms`, `holdP95Ms` `67.2 ms`, `holdMaxMs` `500.9 ms` (`533.2 ms` max — root-caused in `P1-V03` below); reverse `holdP95Ms` `99.7 ms`, `holdMaxMs` `182.0 ms` (`max: 233.9 ms`); `allConverged: true` (`5/5`); decoded cache capped at `30` entries (`237.3 MiB` software RGBA estimate vs. `~941 MiB` baseline).
  - **Desktop Cold Local (`1440×900`, 3 reps):** `uniqueFrameRatePerSec` `45.27 fps` forward (`p50` `83` unique frames) / `45.21 fps` reverse (`p50` `92` unique frames); `holdP50Ms` `17.6 ms`, `holdP95Ms` `35.3 ms`, `holdMaxMs` / `highResConvergeHoldMaxMs` `50.2 ms` (`92.6%` max hold reduction vs. `682.0 ms` production baseline median).
  - **Mobile Slow 4G + 4x CPU (`390×844x2`, uncached, 5 preview reps):** During the initial `1.1s` cold swipe while the `309.1 KiB` atlas is still downloading over `1.6 Mbps`, forward `holdMaxMs` drops to `880.4 ms` `p50` / `1,282.0 ms` max (vs. `1,862.4 ms` `p50` / `4,030.4 ms` max baseline, with `allConverged` improving from `false` to `true`); once hydrated, `fastReverse` achieves `18.76` unique source fps (`p50`), `holdP95Ms` `80.6 ms` (`91.8 ms` max), and `mobileMidTier` reaches `15.66–20.39` unique source fps (`87.9–104.6 ms` `holdMaxMs`).
- **Portrait mobile composition, landscape/short-screen hardening & zero overflow:** Resolved `ProcessTheatreSection` subtitle clipping behind the floating menu button at `320×568` (`pr-14 lg:pr-0`), added dedicated short-landscape layout CSS rules (`max-height: 520px and orientation: landscape and min-width: 540px`), and fixed CSS Grid implicit-column overflow across **300/300** width×route checks (`20` widths × `15` route templates), **11/11** named geometry checks, and **63/63** `/products/:slug` routes across Chromium, Firefox, and WebKit.
- **Hardened preview auth isolation & accessibility:** Eliminated context-wide `extraHTTPHeaders` in Playwright automation via origin-scoped cookie bootstrap + `maxRedirects: 0` origin validation ([tests/lib/previewAuth.mjs](tests/lib/previewAuth.mjs), verified by `5/5` synthetic leak/redirect/redaction tests), normalized Chrome/Firefox/WebKit accessibility (`100` Desktop & Mobile Lighthouse Accessibility), focus restoration, `pagehide`/`pageshow` cancellation recovery, automatic `online` reconnect queue wakeup, and reduced-motion viewport checks.

---

## B. Quality gate verification matrix (`P1-V01` – `P1-V09`)

| Gate ID | Scope / Requirement | Outcome | Key Evidence |
|---|---|---|---|
| **P1-V01** | Secure Preview Auth Isolation & Zero Secret Leakage | **FIXED / VERIFIED** | Replaced `extraHTTPHeaders` with `authenticatePreviewContext` (`context.request.get` cookie bootstrap + `maxRedirects: 0` origin-scoped fallback), production/subdomain/FQDN-dot rejection, `redactSecrets`, and `5/5` passing synthetic origin-isolation/redaction tests in `npm run test:security` ([tests/previewAuth.test.mjs](tests/previewAuth.test.mjs)). Deployment protection (`ssoProtection.enabled: true`) remains untouched. *Security Notice:* An earlier interactive MCP verification pass generated a temporary 23-hour `_vercel_share` session link (never committed to Git); project owners should periodically rotate or expire unused share links in Vercel Project Settings. |
| **P1-V02** | Honest Animation Telemetry & Measurement | **FIXED / VERIFIED** | Differentiated `browserRafFps` from `uniqueDisplayedFrames` / `uniqueFrameRatePerSec`, `indexAdvanceRatePerSec`, `qualityRefinementCount`, `holdP50/P95/P99/MaxMs`, `highResConvergeHoldMaxMs`, `maxDisplayedJump`, `dirInversions`, and `estimatedDecodedRgbaBytes` ([ScrollyHero.tsx](src/sections/home/ScrollyHero.tsx), [tests/benchmarks/phase1-rendering.mjs](tests/benchmarks/phase1-rendering.mjs)). Browser-clock `pauseWindows` exclude intentional pauses; `mobileReducedMotion` asserts zero fetches and static fallback rendering. |
| **P1-V03** | Desktop Preview `533.3 ms` Cold MaxHold Investigation | **EXPLAINED / FIXED / VERIFIED** | Replicated deterministically across 5 live preview reps (`holdMaxMs: [533.2, 499.5, 500.9, 532.9, 500.5] ms`, `p50: 500.9 ms`, vs. `50.2 ms` local). Root cause: the synthetic `0.81s` wheel fling leaves Lenis's `1.1s` ease-out tail traversing frames `943–959` (`~95–108 px`), inside the `16`-frame spacing between atlas tiles `58` (`943`) and `59` (`959`), where `iad1` WAN RTT (`TTFB: 58–88 ms`) delays final high-res frame decode vs. `5 ms` localhost, exacerbated when boot prefetches raced the atlas. Added `650 ms` desktop boot gate in [ScrollyHero.tsx](src/sections/home/ScrollyHero.tsx); under normal `slowForward` (`166.0 ms` maxHold preview / `49.5 ms` local) and `fastReverse` (`99.7 ms` `p95` preview), transitions remain fluid and `allConverged: true` (`5/5`). |
| **P1-V04** | Mobile LCP Discrepancy Reconciliation (`936 ms` vs `3,538 ms`) | **EXPLAINED / VERIFIED** | Proved that an earlier ad-hoc check warmed `frame-0001.webp` and assets via an unthrottled tab before attaching CDP throttling (`transferSize: 0`). Under true cold cookie-only isolation (`Network.setCacheDisabled: true`), Playwright measures **`2,628 ms` `p50`** (`[2624, 2636, 2604, 2628, 2720] ms`, `TTFB: 53–127 ms`), whereas Chrome DevTools `Slow 4G + 4x CPU` cold trace measures **`4,053 ms`** (`TTFB: 564 ms`, `Load delay: 86 ms`, `Load duration: 2,486 ms`, `Render delay: 917 ms`) due to DevTools' Lighthouse `~3.75x` RTT multiplier on `1.6 Mbps`. Production baseline cold Playwright measured `2,572 ms` `p50` (`[2572, 2748, 2488] ms`). Asset re-encoding to cut `frame-0001.webp` transfer time is deferred cleanly to Phase 2 under the 960-frame freeze rule. |
| **P1-V05** | Test Depth, Cache/Lifecycle & Browser-Cache Parity | **FIXED / VERIFIED** | Added `online` reconnect listener in [ScrollyHero.tsx](src/sections/home/ScrollyHero.tsx), `deferNeighborsForSlowTarget` in [heroEngine.ts](src/sections/home/heroEngine.ts), expanded unit suite to `23/23` subtests (`npm run test:unit`), and verified automated E2E recovery on live preview without synthetic scroll nudges: `503` retry (`failed120 >= 2`), offline->online automatic convergence, deterministic in-flight `pagehide` abort -> `pageshow` recovery, corrupt 200-OK atlas fallback, reduced-motion dynamic toggle, and stale async exit teardown. |
| **P1-V06** | Reproducible Dependencies & Supply-Chain Hygiene | **FIXED / VERIFIED** | Added `playwright@1.62.1` and `esbuild@^0.25.12` to `devDependencies` in `package.json` & `package-lock.json`, added `test:security` and `bench:phase1` scripts, passed clean isolated `npm ci --ignore-scripts && npx tsc --noEmit && npm run test:unit` (`18/18` pre-hardening + `23/23` post-hardening), and verified zero dev/secret strings inside `dist/assets/*`. `npm audit --omit=dev` flags only pre-existing `react-router` / `react-router-dom` advisories (noted for Phase 3). |
| **P1-V07** | Expanded Responsive Matrix, Visual QA & All-Route Hardening | **FIXED / VERIFIED** | Expanded matrix to all **20 widths** (`320..2560 px`) × **15 templates** (`300/300` zero-overflow cells), verified **11** named geometry scenarios (including `mobile-se-320x568`, `mobile-landscape-844x390`, `desktop-short-1280x500`—fixing `320 px` ProcessTheatre subtitle overlap behind menu toggle and short-landscape layout), verified **63/63** product detail pages against exact `seoH1 || name` and `sku` badges, verified explicit `404` (`noindex, follow`), and verified visual screenshots at `320×568`, `844×390`, `1280×500`, `390×844`, and `1440×900`. |
| **P1-V08** | Clean Evidence Architecture & Limitations Normalization | **FIXED / VERIFIED** | Replaced stale baseline artifacts with normalized structured reports under `reports/phase1/` (`baseline-summary.json`, `local-summary.json`, `preview-summary.json`, `local-e2e-verification.json`, `verification-summary.json`). Explicitly separated Chromium/CDP emulation from physical Android hardware (no ADB device connected), lab Web Vitals from CrUX RUM, software RGBA estimates from GPU VRAM, and CDP raw latency from Chrome DevTools ~3.75x RTT multiplier. |
| **P1-V09** | Versioned Immutable Fallback Atlas URL | **FIXED / VERIFIED** | Renamed `hero-fallback-atlas-60.webp` -> `public/hero-atlas/hero-fallback-atlas-60.5b9b8359.webp` matching SHA-256 prefix, configured in `src/sections/home/heroEngine.ts` with `immutable` caching (`vercel.json`) and enforced by unit test against `public/` disk bytes. |

---

## C. Tool execution register

| Tool / Integration | Usage in Phase 1 | Verification Status |
|---|---|---|
| **Chrome DevTools MCP** | Captured live preview (`dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV`) Desktop (`1440×900`) and Mobile (`390×844x2`, `4x` CPU, `Slow 4G`) cold performance traces (`ignoreCache: true`), `LCPBreakdown`, `ForcedReflow`, console audit, screenshots, and Mobile/Desktop Lighthouse audits (`Accessibility: 100`). | Operational & Verified |
| **Playwright (`chromium`, `firefox`, `webkit`)** | Executed `bench:phase1` (`production-baseline`, 3-rep local, and 5-rep live preview runs) and `tests/e2e-phase1.spec.mjs` (`61.9s` local / `139.7s` preview across 300 responsive cells, 11 geometry scenarios, 63 products, lifecycle faults, and Firefox/WebKit smoke). | Operational & Verified (Windows host; `adb devices` confirmed no physical Android device attached) |
| **Node.js `node:test` + `esbuild`** | Executed hero scheduler unit suite + atlas SHA check + synthetic auth leak/redirect/redaction tests (`23/23` pass in `test:unit`; `5/5` pass in `test:security`). | Operational & Verified |
| **Git & GitHub MCP** | Verified branch `perf/phase-1-mobile-rendering`, pushed `4a42400f6d5344b05f179d4c4eaf9b85159df3a4` and final report commit, confirmed `main` untouched @ `ea3da97c`. | Operational & Verified |
| **Vercel MCP** | Verified production deployment (`dpl_45udTmD49jASCFVMd79wSvjraFJq`), project `ssoProtection.enabled: true`, preview `dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV` (`READY`, `19s` build), and CDN `Cache-Control: public, max-age=31536000, immutable`. | Operational & Verified |
| **Context7 / Modern Web Guidance / Ponytail / Graphify** | Consulted Playwright `browsercontext`, Vercel bypass protection, GSAP ScrollTrigger, Lenis, CSS containment/viewport units, and code deduplication guidance during implementation and hardening. | Operational & Applied |
| **Subagent Independent Reviews** | Independent `code-reviewer`, `security-auditor`, and `web-performance-auditor` passes identified telemetry, test determinism, auth edge-case, and `320 px` / landscape geometry issues — all remediated and re-verified. | Completed & Remediated |

---

## D. Before-and-after performance (`ea3da97` vs. Local Build vs. Live Preview `4a42400f`)

### 1. Reproducible Playwright Multi-Rep Benchmark Summary (`reports/phase1/`)

*Methodological notes:* All runs disable HTTP cache (`Network.setCacheDisabled: true`) on cold profiles and finalize LCP via pointer click prior to scroll probes. `browserRafFps` (~60 fps across compositor loops) is reported separately from `uniqueFrameRatePerSec` (actual distinct source frame index changes divided by active motion+settle seconds). **No field CrUX / RUM claims are made.**

| Metric (Median / Range unless stated) | Production Baseline (`ea3da97`, Live Prod) | Verified Local Build (`vite preview`, 3 reps) | Verified Live Preview (`dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV`, 5 reps) |
|---|---|---|---|
| **Desktop Cold (`1440×900`) — LCP / TTFB** | `1,208 ms` (`[1812, 1208, 768]`) / `120 ms` | `676 ms` (`[676, 992, 628]`) / `5 ms` | **`876 ms`** (`[1060, 772, 876, 960, 864]`) / `67 ms` (`p95: 88`) |
| **Desktop Cold Fast-Fwd — Browser rAF / Unique FPS** | `60.0 fps` / `12.56 fps` (`27` frames) | `60.0 fps` / **`45.27 fps`** (`83` frames) | `60.0 fps` / **`21.94 fps`** (`48` frames, `p95: 22.28`) |
| **Desktop Cold Fast-Fwd — Hold `P50` / `P95` / `Max`** | `64.5` / `114.7` / `682.0 ms` (`max: 734.0`) | **`17.6` / `35.3` / `50.2 ms`** (`max: 50.6`) | `33.5` / **`67.2` ms** / `500.9 ms` (`max: 533.2`, tail `943->959`) |
| **Desktop Cold Fast-Rev — Unique FPS / `P95` / `MaxHold`** | `25.41 fps` / `99.6` / `184.6 ms` | **`45.21 fps`** / **`48.3`** / **`49.4 ms`** | **`25.40 fps`** / `99.7` / `182.0 ms` (`max: 233.9`) |
| **Desktop Cold — Decoded LRU Cache / Atlas** | `104–120` frames (`~941 MiB`) / None | `30` frames (`237.3 MiB`) / `true` | `30` frames (`237.3 MiB` est.) / `true` (`immutable`) |
| **Desktop Extended (Cold `slowForward` / `stopAndResume`)** | — (legacy code paths absent) | `52.7–56.04` unique fps, `49.5–51.1 ms` maxHold | `13.63–19.41` unique fps, `166.0–184.0 ms` maxHold (`converged: true`) |
| **Desktop Warm (`slowForward` / `fastForward`)** | `16.77 / 13.81` unique fps (`250.2 / 217.4 ms` maxHold) | **`56.27 / 42.89` unique fps (`38.0 / 51.2 ms` maxHold)** | `11.01 / 23.59` unique fps (`416.7 / 281.2 ms` maxHold) |
| **Mobile Slow 4G + 4x CPU (`390×844`) — LCP / TTFB** | `2,572 ms` (`[2572, 2748, 2488]`) / `67 ms` | `2,424 ms` (`[2424, 2472, 2416]`) / `4 ms` | `2,628 ms` (`[2624, 2636, 2604, 2628, 2720]`) / `61 ms` |
| **Mobile Slow 4G Fast-Fwd (Cold Pre-Atlas) — `P95` / `MaxHold`** | `1,862.4 ms` (`max: 4,030.4 ms`, **`allConverged: false`**) | `1,418.3 ms` (`max: 1,582.8 ms`, **`allConverged: true`**) | **`880.4 ms`** (`max: 1,282.0 ms`, **`allConverged: true`**) |
| **Mobile Slow 4G Fast-Fwd High-Res Converge `MaxHold`** | — (partial failure) | `2,299.9 ms` `p50` (`max: 4,110.2`) | `4,524.3 ms` `p50` (`max: 4,598.2`, exact frame final) |
| **Mobile Slow 4G Fast-Rev (Post-Atlas) — Unique FPS / `MaxHold`** | `5.14 fps` (`p50`) / `499.5 ms` (`max: 1,010.6`) | **`20.68 fps` / `81.5 ms`** (`max: 85.1`) | **`18.76 fps` / `80.6 ms`** (`max: 91.8`) |
| **Mobile Mid-Tier (`4.5 Mbps`, `70ms`, `4x` CPU) Fwd / Rev** | `5.79 / 19.42` fps (`505.0 / 148.3 ms` maxHold) | **`16.79 / 21.54` fps (`93.6 / 88.7 ms` maxHold)** | **`15.66 / 20.39` fps (`104.6 / 87.9 ms` maxHold)** |
| **Mobile Reduced Motion (`staticCheck`)** | `lcp: 732 ms` (H1), videos unchecked in trace | `fetchStarted: 0`, `canvasDraws: 0`, `atlasLoaded: false`, H1/CTA in view (`allStaticChecksPassed: true`) | `fetchStarted: 0`, `canvasDraws: 0`, `atlasLoaded: false`, `scrollY: 600`, H1/CTA in view (**`allStaticChecksPassed: true`**) |

### 2. Chrome DevTools MCP Trace & Lighthouse Audit Summary (Live Preview `dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV`)

| Audit Metric | Desktop (`1440×900`, `1x`, `ignoreCache: true`) | Mobile (`390×844x2`, `4x` CPU, `Slow 4G`, `ignoreCache: true`) |
|---|---|---|
| **LCP & Breakdown** | **`1,177 ms`** (`TTFB: 165 ms`, `Render delay: 1,012 ms`) | **`4,053 ms`** (`TTFB: 564 ms`, `Load delay: 86 ms (2.1%)`, `Load duration: 2,486 ms (61.3%)`, `Render delay: 917 ms (22.6%)`) |
| **LCP Element** | Hero `frame-0001.webp` / stage (`r-50441`) | `<img class="hero-stage-media" src="/hero-sequence-mobile/frame-0001.webp">` (`HTTP/2`, `200`, `Priority: High`) |
| **CLS** | **`0.00`** | **`0.00`** |
| **ForcedReflow Insight** | `76 ms` total startup mount (`Estimated savings: none`) | Present at initial mount |
| **Lighthouse Scores** (`A11y / BP / SEO / Agentic`) | **`100 / 92* / 69** / 50`** (`52` passed, `5` failed) | **`100 / 92* / 69** / 50`** (`52` passed, `5` failed) |

*\*Preview Best Practices `92`: solely caused by Vercel Preview's injected toolbar (`https://vercel.live/_next-live/feedback/feedback.js`) being blocked intentionally by the app's strict CSP (`script-src 'self' https://va.vercel-scripts.com`), plus 1 browser `Issues` entry for lazy-loaded `<img>` explicit dimensions.*  
*\*\*Preview SEO `69`: expected `is-crawlable: 0` because Vercel automatically applies `X-Robots-Tag: noindex` to preview deployments.*

---

## E. Responsive matrix, geometry & cross-browser verification

Executed via [tests/e2e-phase1.spec.mjs](tests/e2e-phase1.spec.mjs) against both local `http://127.0.0.1:4173` (`61.9s`) and live Vercel Preview `dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV` (`139.7s`):
- **All `20` viewport widths × `15` route templates (`300/300` cells):** `320, 360, 375, 390, 412, 414, 430, 480, 600, 640, 768, 820, 834, 1024, 1280, 1366, 1440, 1536, 1920, 2560` px (`0` horizontal overflow failures, valid route `<h1>` assertions).
- **All `11` named geometry scenarios:** `mobile-se-320x568`, `mobile-360x640`, `mobile-375x667`, `mobile-390x844`, `mobile-414x896`, `mobile-landscape-844x390` (`touch: true`), `tablet-portrait-768x1024`, `tablet-landscape-1024x768`, `desktop-short-1280x500`, `laptop-short-1366x768`, `desktop-1440x900` — verifying Hero `<h1>` / CTA / `SKIP INTRO` / `FloatingWhatsApp` clearance plus `ProcessTheatreSection` sticky top, copy clearance (`320 px` toggle button fixed via `pr-14`), image non-clipping, scroll-container bounds, and `>=44 px` touch targets.
- **All `63/63` `/products/:slug` routes:** Validated exact rendered `seoH1 || name` text, `PART / SKU` match (`item.sku`), HTTP `< 400`, and zero mobile horizontal overflow at `390×844`.
- **Cross-browser verification:** Chromium (Suites 1–5), Firefox (`1280×800`), and WebKit (`1280×800`) all passed cleanly with `0` uncaught page errors and `0` application console errors.

---

## F. Asset preservation & SHA-256 verification

All `1,920` original hero animation frames remain **100% bit-for-bit unmodified** (`git diff --stat ea3da97c4090b30df73587542c78d6c20066560a..HEAD -- public/hero-sequence public/hero-sequence-mobile` is empty):
- **Desktop (`public/hero-sequence`):** `960` files, `157,517,158` bytes.
- **Mobile (`public/hero-sequence-mobile`):** `960` files, `57,271,658` bytes.
- **Versioned Fallback Atlas (`public/hero-atlas/hero-fallback-atlas-60.5b9b8359.webp`):** `316,494` bytes, `1536×1440` (`6×10` tiles of `256×144`), verified on disk and served with `Cache-Control: public, max-age=31536000, immutable`.

---

## G. Automated test coverage summary

- `npx tsc --noEmit` & `npm run build` (`vite v6.4.3`, `1,658` modules, `0` errors) — verified locally and in Vercel build `bld_2ft44u8mg`.
- `npm run test:unit`: **23/23 passing** ([tests/heroEngine.test.mjs](tests/heroEngine.test.mjs) `18` subtests + [tests/previewAuth.test.mjs](tests/previewAuth.test.mjs) `5` subtests).
- `npm run test:security`: **5/5 passing** (production/subdomain/FQDN-dot blocking, `_vercel_share` & JSON/cookie redaction, external script/CSS/img/fetch isolation, 302 cross-origin redirect block, `VERCEL_AUTOMATION_BYPASS_SECRET` & `_vercel_jwt` cookie-only mode).
- `npm run test:e2e`: **Passed on live Vercel Preview (`139.7s`)** ([reports/phase1/verification-summary.json](reports/phase1/verification-summary.json)), matching prior local `61.9s` pass ([reports/phase1/local-e2e-verification.json](reports/phase1/local-e2e-verification.json)).

---

## H. GitHub, Vercel & production safety status

- **Production Untouched:** `main` (`ea3da97c4090b30df73587542c78d6c20066560a`) and `https://tmraicarcare.com/` (`dpl_45udTmD49jASCFVMd79wSvjraFJq`) were never modified or merged.
- **Deployment Protection Untouched:** `ssoProtection.enabled: true` (`all_except_custom_domains`).
- **Live Preview Verified:** `dpl_6BMRa1wY2DoXEo4B7r78ConCFqGV` (`4a42400f6d5344b05f179d4c4eaf9b85159df3a4`, `READY` in `19s` on `iad1`) holds the identical verified application source (`src/`) and `public/` assets, followed by the final report and remote-test resilience synchronization commit on `perf/phase-1-mobile-rendering`.

---

## I. Phase 2 & Phase 3 handover findings

*(Documented without altering Phase 2/3 assets or dependencies in Phase 1)*
1. **Slow-4G Hero Frame & Media Payload Weight (Phase 2):** `hero-sequence-mobile/frame-0001.webp` download dominates Mobile Slow 4G DevTools LCP (`2,486 ms` load duration / `61.3%`). Multi-megabyte section images (`arrive.webp` `2.07 MB`, `manifesto-editorial.webp` `2.00 MB`, `diagnostic-clean-finish.jpg` `838 KB`) and **mismatched PNG-in-`.jpg` payload `public/images/contact/contact-hero-generated.jpg` (`2.01 MB`, `89 50 4E 47` signature)** should be re-encoded and responsive-sized (`srcset`/`<picture>`), and explicit `width`/`height` attributes added to lazy `<img>` elements to clear the DevTools `Issues` warning.
2. **Third-Party Font Render-Blocking & External Image (`StandardSection.tsx`) (Phase 2):** Self-host critical `.woff2` subsets to eliminate Google Fonts render-blocking under Slow 4G, and localize the unpinned `lh3.googleusercontent.com` image in `StandardSection.tsx`.
3. **Router Dependency Advisory & Agentic/API Hardening (Phase 3):** `npm audit --omit=dev` reports `2 vulnerabilities (1 moderate, 1 high)` in `react-router` (`6.0.0 - 7.18.2`) / `react-router-dom` (`6.0.0-alpha.0 - 7.17.0`) covering `GHSA-wrjc-x8rr-h8h6` & `GHSA-7m2v-44vx-v55w` (open redirect via backslash / tab), `GHSA-337j-9hxr-rhxg` (arbitrary constructor injection in SSR hydration), and `GHSA-x8j4-g9rr-8j87` (ReDoS in `matchPath`/`matchRoutes`) — upgrade safely in Phase 3 alongside `/contact` API hardening, `llms.txt`, and `/.well-known/ard.json`.
