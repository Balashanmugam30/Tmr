# TMR AI Car Care — Phase 4 Visual Restoration, High-Fidelity Hero Correction & Verified Preview Report

- **Overall Verdict:** `VERIFIED PREVIEW — OWNER ACCEPTANCE PENDING`
- **Verified Preview URL:** `https://tmraicarcare-3osrb0ty2-balashanmugam-ss-projects-171c4097.vercel.app`
- **Branch Alias URL:** `https://tmraicarcare-git-fix-6477e8-balashanmugam-ss-projects-171c4097.vercel.app`
- **Verified Preview Deployment:** `dpl_CuMdTCiter35f8hoN6jcDUDLUxhR` (`state: READY`)
- **Verified Application SHA:** `2c2f250ddf9feffe2d02bd783c5ceb6905b7fe3d`
- **Production Branch & Deployment:** `main @ 80d1cd69b6ca0cd287c6c80ecd819f2f155b2d9a` (`dpl_4i8ah4jc1QgvRcvyR1mn1AXvxJZo`) — **UNCHANGED (`https://tmraicarcare.com`)**

---

## A. Executive Summary

Phase 4 repaired the visual, animation, media-fidelity, and hero-rendering regressions introduced across Phases 1–3 on commit `80d1cd69b6ca0cd287c6c80ecd819f2f155b2d9a` while retaining legitimate SEO, accessibility, security, and network-scheduler engineering gains:

1. **Reported Owner Complaints Addressed:**
   - **Hero blurriness & post-stop sharpening (`H01`, `H03`):** Eliminated all coarse `256x144` / `192x108` sprite-atlas renders (`0 / 25` runs used atlas; `atlasRequestsTotal = 0`). Scroll motion now renders exclusively from exact decoded full-viewport WebP frames or cached nearby full-res frames while upgrading cleanly to exact targets.
   - **Mobile compression & crop (`H05`):** Restored mobile hero container runway from compressed `3545px` (`~420svh`) back to `800svh` (`6752px` at `390x844`, `heroTravelPx = 5064px`) with `2x` DPR full-bleed `cover` canvas (`780x1688` at `top = 0`).
   - **Slow/stalled hero playback & thin-pipe contention (`H02`, `H04`, `H06`):** Expanded desktop cache budget to `120` frames / `512 MiB` and mobile standard cache budget to `72` frames / `128 MiB`; decoupled frame resolution tier from slow-network detection so slow desktop networks still receive desktop `1920x1080` frames; implemented P0 exact-target priority, settled speculative queue flushing, slow-pipe latching, and fast byte-0 timeout retries.
   - **Darkened liquid glass (`V01`):** Restored translucent `rgba(18, 18, 22, 0.35)` blur glass on dark routes/surfaces and paired `[data-navbar-theme="light"]` surfaces (including synchronous initial route polarity in `NavbarThemeContext`) with crisp light frosted glass `rgba(245, 244, 239, 0.72)` and `#050505`/`#0A0A0A` ink to pass WCAG 2.2 AA `4.5:1` contrast with zero mid-grey fade flicker.
   - **Missing mobile animations (`V02–V08`):** Restored transparent mobile drawer (`rgba(5, 5, 5, 0.85)` with transparent `::backdrop`), Lenis smooth scrolling across desktop and mobile (when `prefers-reduced-motion` is unset), mobile travelling polisher (`6` unique horizontal positions), `16`-step Manifesto GSAP parallax across desktop and mobile, `500svh` Process Theatre transitions, and lateral gallery reveals.
   - **Degraded image & video quality (`V09–V11`):** Re-encoded all `10` site videos (`20` desktop/mobile variants) at CRF `18/19` preserving source frame rates (SSIM `0.9903–0.9956`, PSNR `47.52–52.10 dB`, vs Phase 3 lows of SSIM `0.9570` / PSNR `32.64 dB`), regenerated lossless logos and up-to-`2560w` / `q84–94` responsive image derivatives, and switched gallery before/after and product closeups to full-resolution sources.

2. **Remaining Issues / Transparent Disclosures:**
   - **No physical smartphone hardware attached:** Mobile verification ran on Chromium mobile emulation (`390x844`, `360x800`, touch, DPR `2`/`3`, `Slow 4G`, `Fast 3G`, `4x CPU`) and Playwright WebKit; real iOS/Android Safari/Chrome hardware QA remains for owner sign-off.
   - **Transient preview WAN variance observed once prior to final clean pass:** An earlier preview `phase4-hero-fidelity` run experienced one cold `desktop-1440-cold` 60s `load` timeout, and a second run hit a transient WAN CDN throughput drop where single-frame transfer rose to `1543ms` (`retryCount: 0` across 6.5s settle windows on `mobile-390-warm rep 3`, while isolated `mobile-390-warm` 3-rep re-test converged in `194–209ms` and full 15-profile / 25-run re-run passed `25/25`). Similarly, the first chained preview `e2e-phase1` hit one `net::ERR_CONNECTION_RESET` in test `4B` and passed `157.7s` on isolated re-run.
   - **Accessible contrast adaptations retained:** `#B83200` is retained on small orange typography over cream `#F5F4EF` where `#FF4B00` (`~3.1:1`) fails WCAG AA `4.5:1`, while large display headings and decorative bars/underlines use `#FF4B00`.

3. **Gate Status:** All final local and preview automated verification gates pass on `2c2f250ddf9feffe2d02bd783c5ceb6905b7fe3d` (`dpl_CuMdTCiter35f8hoN6jcDUDLUxhR`). Owner visual acceptance on laptop and mobile phone is required before any production release authorization.

---

## B. Release Identity

| Item | Verified Value |
| :--- | :--- |
| Original Baseline Commit | `ea3da97c4090b30df73587542c78d6c20066560a` |
| Original Deployment Reference | `dpl_45udTmD49jASCFVMd79wSvjraFJq` |
| Pre-Phase-4 Production Commit | `80d1cd69b6ca0cd287c6c80ecd819f2f155b2d9a` |
| Active Production Deployment | `dpl_4i8ah4jc1QgvRcvyR1mn1AXvxJZo` (`https://tmraicarcare.com`) — **UNCHANGED** |
| Phase 4 Branch | `fix/phase-4-visual-restoration` (`https://github.com/Balashanmugam30/Tmr/tree/fix/phase-4-visual-restoration`) |
| Phase 4 Application Commits (`80d1cd69..2c2f250d`) | `23f41675` -> `88e748ba` -> `5177e592` -> `e45f85ee` -> `95e05429` -> `94338e60` -> **`2c2f250ddf9feffe2d02bd783c5ceb6905b7fe3d`** |
| Final Verified Application SHA | `2c2f250ddf9feffe2d02bd783c5ceb6905b7fe3d` (`fix(phase-4): initialize route navbar polarity and sync theme contrast`) |
| Final Report Commit SHA | Added in the subsequent docs-only commit (`docs(phase-4): record visual restoration and verified preview evidence`); zero application code changes vs `2c2f250d`. |
| Verified Preview Deployment ID | `dpl_CuMdTCiter35f8hoN6jcDUDLUxhR` (`state: READY`) |
| Verified Preview URL | `https://tmraicarcare-3osrb0ty2-balashanmugam-ss-projects-171c4097.vercel.app` |
| Branch Preview Alias | `https://tmraicarcare-git-fix-6477e8-balashanmugam-ss-projects-171c4097.vercel.app` |

---

## C. Hero Root-Cause Ledger (`H01–H06`)

| ID | Original Issue | Source Location | Implemented Correction | Original (`ea3da97c`) -> Current (`80d1cd69`) -> Phase 4 (`2c2f250d`) | Measured Improvement & Evidence | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **H01** | Coarse `256x144` / `192x108` sprite atlas dominates scroll motion and sharpens only after stop | `src/sections/home/heroEngine.ts`, `src/sections/home/ScrollyHero.tsx` | Removed all atlas fetches and draws from visible render pipeline (`selectRenderFrame` / `selectBestRenderSource` strictly prohibit atlas tiles; hold sharp full-res frame until exact target decodes) | Desktop fast-forward atlas draws: `0%` -> `85.7%` -> **`0%`**; Mobile Slow 4G fast-forward atlas: N/A -> `88.2%` -> **`0%`** | `atlasDrawCountTotal = 0`, `atlasRequestsTotal = 0` across all `25` preview benchmark runs (`reports/phase4/preview/hero-benchmark-summary.json`) | **Fixed & Verified** |
| **H02** | Decoded frame cache & runway windows too small for smooth playback and reversal | `src/sections/home/heroEngine.ts` (`detectHeroProfile`), `ScrollyHero.tsx` (`evictCacheIfNeeded`) | Raised cache bounds & pre-reserve byte accounting (`desktop`: `120` frames / `512 MiB`, `standard-desktop`: `96`/`384 MiB`, `standard-mobile`: `72`/`128 MiB`, `low-memory-mobile`: `48`/`64 MiB`) | Phase 3 `40` frames / `240 MiB` desktop & `64 MiB` mobile -> **Phase 4 `120`/`512 MiB` desktop & `72`/`128 MiB` mobile** | All 15 profiles respect `cachedBytes <= 1.1 * maxCacheBytes` (preview peak `466.7/512 MiB` desktop, `120.63/128 MiB` mobile) | **Fixed & Verified** |
| **H03** | Boot sequence prioritizes coarse atlas before full-res frame readiness | `src/sections/home/ScrollyHero.tsx` (`startHeroMediaBoot`) | Immediate idle high-res frame `0` + nearby runway seed (`initialNearbyWindow`: `24` desktop, `16` std mobile, `8` low-mem mobile); background keyframes gated until interaction/visibility | Desktop LCP `1060ms` (orig) -> `376ms` (curr, text H1) / `655ms` DevTools preview (with sharp frame 0 ready `<= 26` requests, `0` atlas requests) | `preScrollFrameRequests: 26`, `atlasUrl: null`, `idleDrawDelta: 0` (`reports/phase4/preview/hero-convergence.json`) | **Fixed & Verified** |
| **H04** | Adaptive throttling downgrades desktop or viewport quality on slow networks | `src/sections/home/heroEngine.ts` (`detectHeroProfile`, `recordAdaptiveRuntimeSample`) | Decoupled frame-resolution choice strictly from network speed (`useMobileFrames = window.innerWidth < 768`); adaptive hysteresis adjusts concurrency/speculative windows by `+-1` step without downgrading source pixels | `effectiveType=3g`/`saveData` no longer switches desktop to mobile assets | `desktop-1440-slow4g` preview `usingMobileFrames: false`, converged `1034ms` slow / `4235ms` fast (`reports/phase4/preview/hero-benchmark-summary.json`) | **Fixed & Verified** |
| **H05** | Mobile scroll runway compressed (~`3545px`) with portrait letterboxing | `src/sections/home/ScrollyHero.tsx`, `heroEngine.ts` (`computeHeroCanvasRect`), `src/styles/index.css` | Restored responsive `800svh` mobile (`950vh` desktop) hero container & full-bleed `cover` canvas transform matching `ea3da97c` with sharp `<=2x` DPR backing buffer | Mobile `heroHeightPx`: `6752` -> `3545` -> **`6752`**; Mobile `canvasBitmap`: `488x1055` -> `527x1139` -> **`780x1688`** (`canvasTop: 0`) | Verified identically across local & preview `visual-restoration-ledger.json` | **Fixed & Verified** |
| **H06** | Warm-cache starvation, anchor deadlocks, and byte-0 timeout stalls during throttled/fast scroll | `src/sections/home/ScrollyHero.tsx`, `heroEngine.ts` (`pickNextQueuedJob`, `selectRequestsToCancel`) | P0 exact target priority, `100ms` settle purge of >=`KEYFRAME` speculative work, `slowPipeLatchRef` across obsolete aborts, network-scoped `thinPipeDetected`, settled obsolete body cancellation, fast byte-0 retry (`initialWaitMs` `3.2s` thin / `2.2s` fast pipe) | Previously failed Slow 4G convergence & deadlocked on `1440`/anchors under throttle | `mobile-390-slow4g-4xcpu` converged across `3/3` preview reps (`1079ms`/`2301ms`/`800ms`); `mobile-390-fast3g` converged (`2336ms`/`4752ms`/`1961ms`) (`reports/phase4/preview/hero-benchmark-summary.json`) | **Fixed & Verified** |

---

## D. Visual Restoration Ledger (`V01–V15` & `R01–R24`)

Playwright automated restoration suite (`reports/phase4/preview/visual-restoration-ledger.json` & `reports/phase4/visual-restoration-ledger.json`) verified 3-way geometry, CSS styles, transforms, media sources, video states, and multi-browser layout across Chromium (16 widths `320–2560`), Firefox (`390, 768, 1440`), and WebKit (`390, 768, 1440`) with **`0` horizontal overflows**.

### Theme & Section-Level Restorations (`V01–V15`)

| ID | Scope | Original (`ea3da97c`) vs Regressed (`80d1cd69`) | Restored Phase 4 Behaviour & Source | Verification | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **V01** | Liquid glass navigation | Translucent `rgba(18,18,22,0.35)` blur `16px` became opaque/dark `rgba(10,10,12,...)` | `LiquidGlassSurface.tsx` restored `rgba(18,18,22,0.35)` blur `16px`, `brightness(1.08) saturate(1.3)`. On `data-navbar-theme="light"` routes, `Navbar.tsx`, `Logo.tsx`, & `NavbarThemeContext.tsx` apply light frosted glass `rgba(245,244,239,0.72)` + `#050505`/`#0A0A0A` ink synchronously on initial render (eliminating WAN lazy-route fade through `#b8b8b8` grey). | Preview `visual-restoration-ledger` (`R04`) + Preview `axe-core` `35/35` scans (`0` violations) | **Restored (contrast-adapted on light routes)** |
| **V02** | Mobile nav transparency | Mobile drawer lost translucent styling / `::backdrop` double-darkened | `src/styles/index.css` & `Navbar.tsx` restored `bg-[#050505]/85 backdrop-blur-2xl` (`rgba(5,5,5,0.85)`, `backdrop: blur(40px)`) with transparent dialog `::backdrop` and tightened `390x844` drawer spacing. | `preview/visual-restoration-ledger` (`R06`), `e2e-phase1` Suite 2 | **Restored & Verified** |
| **V03** | Mobile travelling polisher | Suppressed on `<768px` viewports | `TravellingObject.tsx` enabled polisher translation across mobile and desktop unless `prefers-reduced-motion: reduce`. | `preview/visual-restoration-ledger`: `6` unique mobile / `5` unique desktop X positions (`R07`) | **Restored & Verified** |
| **V04** | Mobile scroll experience | Native scroll fallback / suppressed Lenis smooth scroll on mobile | `RootLayout.tsx` restored unified Lenis smooth scroll lifecycle when reduced motion is inactive (`e2e-phase1` verifies native + Lenis co-existence). | `e2e-phase1` & `visual-restoration-ledger` motion recordings | **Restored & Verified** |
| **V05** | Manifesto parallax & geometry | Manifesto parallax transforms simplified / skipped under compressed hero | `ManifestoSection.tsx` restored `16`-step ScrollTrigger layer parallax (`-mt-[100vh]`, responsive spacing, `#FF4B00` accent). | `preview/visual-restoration-ledger`: `manifestoActiveTransforms: 16` desktop & mobile (`R08`) | **Restored & Verified** |
| **V06** | Reduced-motion lifecycle | Dynamic `prefers-reduced-motion` toggles missed active ScrollTrigger/video updates | `ScrollyHero.tsx`, `RootLayout.tsx`, `LazyVideo.tsx`, `TravellingObject.tsx` honor dynamic `matchMedia('(prefers-reduced-motion: reduce)')` changes. | `e2e-phase1` Suite 3 (`prefers-reduced-motion` toggle) + `reduced-motion-1440` profile | **Verified** |
| **V07** | Process Theatre | Reduced theatre runway/clip transitions | `ProcessTheatreSection.tsx` & `index.css` restored `500svh` height, `700ms` clip-path + scale `1.05` transitions, live background sync, `#FF4B00` active indicator. | Code verification + `visual-restoration-ledger` / `e2e-phase1` theatre geometry | **Restored & Verified** |
| **V08** | Gallery lateral reveal | Simplified fade-only reveals | `GalleryRevealItem.tsx` restored lateral clip-path and `x`-axis reveal choreography. | Code verification + `e2e-phase2` (`/gallery`) & `e2e-phase3` (`productsAndGallery`) | **Restored & Verified** |
| **V09** | Video motion & presentation | Over-compressed video derivatives + suppressed autoplay on speculative network heuristics | `LazyVideo.tsx`, `FinalCtaSection.tsx`, `src/utils/media.ts` gate autoplay suppression strictly on reduced-motion or explicit `saveData` (`preloadMargin = 600px`), serving CRF `18/19` source-FPS MP4s. | `preview/visual-restoration-ledger` (`R13`: desktop & mobile videos `opacity: 1`, `readyState: 4`) + `media-fidelity` | **Restored & Verified** |
| **V10** | PPF & liquid shader fidelity | WebGL suppressed/downscaled on coarse pointers or DPR 1 | `PpfInteractiveSurface.tsx`, `ServicesLiquidHeroCanvas.tsx`, `ServiceIndexStage.tsx` run unless `reducedMotion`/`saveData`, restore full `devicePixelRatio` & `2560w` texture fallback. | Code + `e2e-phase2` (`/services` & PPF route zero broken media); physical GPU smoothness unmeasured on headless SwiftShader | **Restored (headless WebGL only)** |
| **V11** | Product carousel & motion | Downsized thumbnails & altered card transitions | `ProductHeroCarousel.tsx`, `ProductsPage.tsx`, `ProductDetailPage.tsx` restored transition curves, larger `280px/420px/560px` hints, and full-res product closeup images. | `e2e-phase2`, `e2e-phase3` (63 products + carousel) | **Restored & Verified** |
| **V12** | Page transition & WhatsApp | Altered top transition bar & button appearance | `PageTransition.tsx` restored `2px` `#FF4B00` top route progress bar; `FloatingWhatsApp.tsx` restored `50ms` slide entrance. | Code diff + `e2e-phase2` navigation tests | **Restored & Verified** |
| **V13** | Brand colours & footer | Replaced `#FF4B00` broadly with `#B83200` | Restored `#FF4B00` on large headings, underlines, active indicators, borders, and dark-background accents (`ManifestoSection`, `ProcessTheatreSection`, `TransformationSection`, `FaqCtaSection`, `ProductsPage`, `AboutPage`, service quote borders); preserved `#B83200` where small text sits on `#F5F4EF` for AA compliance. | `preview/visual-restoration-ledger` (`hasBrandOrangeFF4B00: true`) + `a11y` (`0` violations) | **Restored & Verified (AA-safe)** |
| **V14** | Service & responsive pages | Service subpage accents & image sizing drifted | Updated all 6 service subpages, `AboutPage`, `GalleryPage`, `ContactPage`, `ProductsPage` + `BeforeAfterReveal` full-res gallery slider (`natW: 1376`). | `e2e-phase1` (300-cell matrix across 20 widths x 15 templates), `e2e-phase2` (18 routes) | **Verified** |
| **V15** | Deferred homepage mounting | Slow/delayed `HomeBelowFold` mount delayed anchor targets / visual continuity | `HomePage.tsx` sets outer `bg-tmr-black` and mounts `HomeBelowFold` promptly post-paint or on hash/scroll trigger so `#manifesto` & below-fold GSAP triggers bind reliably cleanly. | `preview/visual-restoration-ledger`, `e2e-phase1`, `e2e-phase2` (`SKIP INTRO` + hash nav) | **Fixed & Verified** |

### Owner Checklist Requirements (`R01–R24`)

*(Note: `visual-restoration-ledger.json` exports 9 grouped automated assertion keys `R01_desktopHeroTimingAndOverlay .. R19_brandPaletteFF4B00`; below maps all 24 specification requirements `R01–R24`.)*

| Spec ID | Requirement | Status | Primary Evidence |
| :--- | :--- | :--- | :--- |
| `R01` | Original hero image quality | **Restored (0% coarse atlas)** | `preview/phase4-hero.json`, `hero-benchmark-summary.json` |
| `R02` | Original hero composition & overlays | **Restored** | `preview/visual-restoration-ledger.json` (`h1Top: 396/236`, `canvasTop: 0`) |
| `R03` | Original hero scroll timing | **Restored (`950vh` / `800svh`)** | `preview/visual-restoration-ledger.json` (`8550px` / `6752px`) |
| `R04` | Original liquid glass appearance | **Restored on dark; light-frosted (`0.72`) on light routes for AA** | `LiquidGlassSurface.tsx`, `Navbar.tsx`, `preview/a11y.json` |
| `R05` | Original mobile navigation transparency | **Restored (`rgba(5,5,5,0.85)`, blur 40px)** | `preview/visual-restoration-ledger.json` (`R06`) |
| `R06` | Original mobile travelling polisher | **Restored (`6` X positions)** | `preview/visual-restoration-ledger.json` (`R07`) |
| `R07` | Original mobile scroll experience | **Restored (Lenis + full runway)** | `RootLayout.tsx`, `e2e-phase1.json` |
| `R08` | Original Manifesto parallax layers | **Restored (`16` active transforms)** | `preview/visual-restoration-ledger.json` (`R08`) |
| `R09` | Original Process Theatre clip-path reveal | **Restored** | `ProcessTheatreSection.tsx`, `src/styles/index.css` |
| `R10` | Original Process Theatre zoom transition | **Restored (`scale 1.05`, `700ms`)** | `ProcessTheatreSection.tsx` |
| `R11` | Original Process Theatre scroll journey | **Restored (`500svh`)** | `ProcessTheatreSection.tsx` |
| `R12` | Original gallery lateral movement | **Restored** | `GalleryRevealItem.tsx`, `e2e-phase2.json` |
| `R13` | Original homepage video presentation | **Restored (`opacity: 1`, `readyState: 4`)** | `preview/visual-restoration-ledger.json` (`R13`) |
| `R14` | Original PPF interaction fidelity | **Restored (WebGL + full DPR)** | `PpfInteractiveSurface.tsx` (GPU FPS not measured on physical device) |
| `R15` | Original services liquid animation | **Restored (WebGL + full DPR)** | `ServicesLiquidHeroCanvas.tsx`, `ServiceIndexStage.tsx` |
| `R16` | Original product carousel geometry & timing | **Restored** | `ProductHeroCarousel.tsx`, `e2e-phase3.json` |
| `R17` | Original product movement & presentation | **Restored** | `ProductsPage.tsx`, `ProductDetailPage.tsx` |
| `R18` | Original orange page-transition bar | **Restored (`2px #FF4B00`)** | `PageTransition.tsx` |
| `R19` | Original WhatsApp entrance animation | **Restored (`50ms` slide)** | `FloatingWhatsApp.tsx` |
| `R20` | Original brand palette | **Restored (`#FF4B00` dark/large/decor; `#B83200` small light UI)** | `preview/visual-restoration-ledger.json`, `preview/a11y.json` |
| `R21` | Original image fidelity | **Restored (`up to 2560w / lossless logo`)** | `reports/phase4/media-fidelity/candidate-audit.json` |
| `R22` | Original video fidelity | **Restored (`CRF 18/19`, SSIM `>=0.9903`)** | `reports/phase4/media-fidelity/candidate-audit.json` |
| `R23` | Original homepage layout & spacing | **Restored** | `preview/visual-restoration-ledger.json`, `e2e-phase1.json` |
| `R24` | Original footer visual styling | **Restored & Verified** | `visual/candidate-*-footer.png`, `e2e-phase1.json` |

---

## E. Hero Engine Configuration (`heroEngine.ts` & `ScrollyHero.tsx`)

| Parameter | `high-desktop` | `standard-desktop` | `standard-mobile` | `low-memory-mobile` |
| :--- | :--- | :--- | :--- | :--- |
| Frame Source & Selection Rule | Desktop (`window.innerWidth >= 768`) | Desktop (`>= 768`) | Mobile (`< 768`) | Mobile (`< 768` & `deviceMemory<=3` or `cores<=2`) |
| Frame Count Limit (`maxCacheSize`) | `120` frames | `96` frames | `72` frames | `48` frames |
| Memory Budget (`maxCacheBytes`) | `512 MiB` | `384 MiB` | `128 MiB` | `64 MiB` |
| Initial Candidate Window (`initialNearbyWindow`) | `24` frames | `24` frames | `16` frames | `8` frames |
| Forward Window (`forwardWindow`) | `40` frames | `32` frames | `20` frames | `12` frames |
| Reverse Window (`reverseWindow`) | `20` frames | `16` frames | `10` frames | `6` frames |
| Base Concurrency (`isSlowNetwork` `false`/`true`) | `8` / `3` | `6` / `3` | `4` / `2` | `2` / `2` |
| Keyframe Stride (`keyframeStride`) | `20` | `24` | `28` | `32` |
| Base Request Timeout (`requestTimeoutMs`) | `4800ms` / `7500ms` | `5000ms` / `7500ms` | `5200ms` / `7500ms` | `5800ms` / `7500ms` |
| DPR Cap (`maxDpr`) | `2` | `2` | `2` | `2` |

- **Total Sequence Frames:** `960` (`0..959`), untouched in `/hero-sequence/` & `/hero-sequence-mobile/`.
- **Adaptive Hysteresis (`ADAPTIVE_POLICY_CONFIG`):** `ewmaAlpha = 0.2`, `minSamples = 8`, `evalIntervalMs = 1000`, `unhealthyWindowsForStepDown = 3`, `healthyWindowsForRecovery = 5`, `minTierChangeIntervalMs = 3000`, `networkUnhealthyMs = 420`, `networkSevereMs = 750`, `decodeUnhealthyMs = 110`, `decodeSevereMs = 180`. Note: `thinPipeDetected` in `ScrollyHero.tsx` stays strictly network-scoped (`profile.isSlowNetwork || slowPipeLatchRef.current || ewma > 420`), preventing local high-res decode CPU duration (`>110ms`) from throttling fast desktop network concurrency.
- **Thin-Pipe Saturation & Cold-Probe Cap:** Cold unmeasured pipes (`networkSampleCount < 3`) cap concurrency at `min(2, runtimeWindows.concurrency)`. When `thinPipeDetected` is true and target is uncached, concurrency backs off to `1` (`ewma > 650` or uncached target), background keyframes are suppressed while P0 target downloads, and `slowPipeLatchRef` stays latched across >`420ms` aborted requests.
- **Retry & Timeout Policy:** `MAX_RETRIES_PER_FRAME = 2`; `adaptiveTimeout = max(profile.requestTimeoutMs, thinPipeDetected ? 9500 : 0, min(18000, ewma * 4.5))` (`+1200ms` for keyframes); fast byte-0 retry (`initialWaitMs` `clamp(ewma * 3.5, 3200, adaptiveTimeout)` on thin pipe, `clamp(ewma * 8, 2200, adaptiveTimeout)` on fast pipe) + `+3600ms` (`1200ms` fast) transfer grace after headers (`responseReceivedAt !== null`) or active decode.
- **Scroll-Settle & Prediction:** `scheduleSettlePass` fires at **`100ms`**, resetting velocities to `0`, `adaptiveStride = 1`, and purging speculative >=`KEYFRAME` queue entries if exact target is uncached. Prediction horizon (`computeVelocityLeadFrames`) spans `clamp(horizonSeconds ?? 0.2, 0.15, 0.25)` (`0..28` lead frames when scrolling, `0` when settling).
- **Workers & Intermediate Atlas Deviation:** Offscreen Worker image-bitmap transfer was **rejected** because direct main-thread `createImageBitmap` averaged `12.1–53.0ms` (`14.4–49.8ms` preview WAN) without structured-clone copy overhead; coarse atlas / intermediate low-res draw paths were **rejected** per **H01**, holding sharp cached frames rather than blurring pixels.

---

## F. Three-Way Performance Comparison

Note on methodology equivalence: `reports/phase4/baseline/original-hero.json` (`ea3da97c`) and `reports/phase4/current/current-hero.json` (`80d1cd69`) use the schema v3 harness reporting RAF FPS, unique displayed rate, hold percentiles (`holdP50`/`P95`/`Max`), exact-draw %, and atlas %. Phase 4 uses the expanded 15-profile / 25-run schema (`tests/benchmarks/phase4-hero-fidelity.mjs`) tracking burst settle latency, motion lag, decode p95, cache memory, and zero-atlas assertions. Both are reported directly without extrapolating missing fields.

### Baseline (`ea3da97c`) & Pre-Fix (`80d1cd69`) Local Comparison

| Profile / Scenario | Original (`ea3da97c`) | Pre-Fix Current (`80d1cd69`) |
| :--- | :--- | :--- |
| `desktopCold` LCP (`p50`) | `1060ms` (poster/boot) | `376ms` (H1 text, coarse atlas loaded) |
| `desktopCold` `slowForward` | `58.1` RAF fps, `20.43` uniq/s, **`0%` atlas**, holdP50 `40.1ms` / max `134.8ms` | `58.1` RAF fps, `17.88` uniq/s, **`41.4%` atlas**, holdP50 `49.0ms` / max `150.0ms` |
| `desktopCold` `fastForward` | `57.3` RAF fps, `23.85` uniq/s, **`0%` atlas**, holdP50 `34.6ms` / max `133.1ms`, `12.7%` exact | `50.7` RAF fps, `26.33` uniq/s, **`85.7%` atlas**, holdP50 `32.9ms` / max `153.6ms`, `6.6%` exact |
| `desktopCold` `fastReverse` | `41.6` RAF fps, `20.71` uniq/s, **`0%` atlas**, holdP50 `51.0ms` / max `111.4ms` | `43.7` RAF fps, `25.99` uniq/s, **`74.6%` atlas**, holdP50 `32.6ms` / max `137.5ms` |
| `mobileSlow4G` `slowForward` | — *(splash blocked pre-ready in `ea3da97c`)* | LCP `4436ms`, **`21.4%` atlas**, holdP50 `330.6ms` / max `1189.7ms`, converge `1079ms` |
| `mobileSlow4G` `fastForward` | — | **`88.2%` atlas** (`5.9%` exact), holdP50 `236.5ms` / max `658.1ms`, converge `1438ms` |
| Edge Sharpness `repro-hero-blur` (`1440x900`) | `28.94` in-motion edge score (`0` atlas reqs) | `13.49` in-motion edge score (**30/30** motion draws from atlas) |

### Phase 4 (`94338e6` Local Candidate & `2c2f250` Live Vercel Preview `dpl_CuMdTCiter35f8hoN6jcDUDLUxhR`)

| Profile | Local Candidate (`94338e6`) Slow / Fast / Rev Settle (ms) | Preview (`2c2f250`) Slow / Fast / Rev Settle (ms) | Preview Atlas Draws / Requests | Preview Avg / p95 Decode (ms) | Preview Peak Memory / Budget | Preview Errors & Convergence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `desktop-1920-warm` (`3` reps) | `211.33 / 217.67 / 241.67` | `283.00 / 280.67 / 197.67` | `0 / 0` | `48.22 / 58.06` | `442.97 / 512 MiB` | `0` errs, **Converged** |
| `desktop-1440-cold` (`3` reps) | `248.67 / 221.33 / 235.00` | `199.00 / 298.67 / 367.67` | `0 / 0` | `42.06 / 45.82` | `442.97 / 512 MiB` | `0` errs, **Converged** |
| `desktop-1440-warm` (`3` reps) | `222.67 / 219.33 / 233.00` | `307.00 / 344.33 / 754.00` | `0 / 0` | `38.77 / 42.09` | `442.97 / 512 MiB` | `0` errs, **Converged** |
| `desktop-1440-dpr2` (`1` rep) | `209 / 217 / 220` | `207 / 457 / 569` | `0 / 0` | `39.28 / 39.28` | `395.51 / 512 MiB` | `0` errs, **Converged** |
| `desktop-1440-slow4g` (`1` rep) | `1875 / 3557 / 1312` | `1034 / 4235 / 1240` | `0 / 0` | `44.94 / 44.94` | `55.37 / 512 MiB` | `0` errs, **Converged (`useMobile=false`)** |
| `desktop-1440-6xcpu` (`1` rep) | `255 / 269 / 295` | `320 / 231 / 274` | `0 / 0` | `119.73 / 119.73` | `466.70 / 512 MiB` | `0` errs, **Converged** |
| `laptop-1366-warm` (`1` rep) | `214 / 230 / 273` | `184 / 184 / 206` | `0 / 0` | `46.15 / 46.15` | `442.97 / 512 MiB` | `0` errs, **Converged** |
| `mobile-390-warm` (`3` reps) | `195.00 / 197.67 / 211.33` | `193.33 / 198.67 / 203.00` | `0 / 0` | `14.40 / 15.08` | `120.63 / 128 MiB` | `0` errs, **Converged** |
| `mobile-390-cold` (`1` rep) | `182 / 192 / 223` | `200 / 198 / 196` | `0 / 0` | `12.83 / 12.83` | `120.63 / 128 MiB` | `0` errs, **Converged** |
| `mobile-390-dpr3` (`1` rep) | `199 / 195 / 210` | `198 / 186 / 226` | `0 / 0` | `14.99 / 14.99` | `120.63 / 128 MiB` | `0` errs, **Converged** |
| `mobile-390-slow4g-4xcpu` (`3` reps) | `1116.33 / 1688.67 / 1151.33` | `1079.33 / 2301.33 / 800.00` | `0 / 0` | `52.20 / 117.67` | `15.82 / 128 MiB` | `0` errs, **Converged** |
| `mobile-390-fast3g` (`1` rep) | `1420 / 3174 / 3543` | `2336 / 4752 / 1961` | `0 / 0` | `13.28 / 13.28` | `11.87 / 128 MiB` | `0` errs, **Converged** |
| `mobile-360-lowmem` (`1` rep) | `293 / 337 / 301` | `201 / 209 / 213` | `0 / 0` | `18.48 / 18.48` | `61.30 / 64 MiB` | `0` errs, **Converged** |
| `save-data-390` (`1` rep) | `201 / 230 / 217` | `190 / 194 / 200` | `0 / 0` | `14.44 / 14.44` | `77.12 / 128 MiB` | `0` errs, **Converged** |
| `reduced-motion-1440` (`1` rep) | Passive fallback (`0` atlas) | Passive fallback (`0` atlas) | `0 / 0` | — | — | `0` errs, **Verified** |

*(Note: `94338e6` local candidate and `2c2f250` final app share bit-identical hero files `ScrollyHero.tsx` and `heroEngine.ts`; only navbar polarity/contrast files changed in `2c2f250`.)*

---

## G. Image & Video Fidelity (`reports/phase4/media-fidelity/`)

Audited via `baseline-audit.json` (`80d1cd69`, `:4175`) vs `candidate-audit.json` (`public/opt/` final media derivatives; zero media asset changes in subsequent navbar commits):

- **Images (`405` DOM checks across desktop `1x`/`2x` & mobile):** Loaded image checks exhibiting upscaling ratio `>1.05x` fell from **`250 / 290`** in Phase 3 (including `1x1` base64 placeholder in Before/After slider and `180px` logo rendered in `333px` 2x slot -> `1.85x`) to **`48 / 289`** in Phase 4 (constrained strictly to `2x` DPR displays where original client photography maxes out at `1024–1440w`, max ratio reduced from `1044` to `2.88`; zero `>1.0x` upscaling where full-res `1376w`/`1440w`/`2000w`/`2560w` or lossless logos apply). All offscreen lazy images beyond viewport remained `complete: false` / `naturalWidth: 0` when un-scrolled at DOM snapshot time (`115` baseline / `116` candidate), whereas scrolled route/E2E verification (`e2e-phase2`) verified `100%` loaded images across all 18 sampled routes.
- **Videos (`10` videos × `2` variants = `20` outputs, CRF `18/19`, source FPS preserved, audio stripped, `-movflags +faststart`):**

| Video Key | Variant | Original (`ea3da97c`) | Phase 3 (`80d1cd69`) | Phase 4 (`2c2f250`) |
| :--- | :--- | :--- | :--- | :--- |
| `/videos/cta/cta-cinematic.mp4` | desktop | `3840x2160` `24312kbps` (`18997KB`) | `1920x1080` `1883kbps` (`1474KB`, SSIM `0.9909` PSNR `47.42`) | **`2560x1440` `6947kbps` (`5430KB`, SSIM `0.9927`, PSNR `50.32`)** |
| `/videos/cta/cta-cinematic.mp4` | mobile | `3840x2160` `24312kbps` | `960x540` `528kbps` (`416KB`, SSIM `0.9879`) | **`1280x720` `1666kbps` (`1304KB`, SSIM `0.9913`, PSNR `47.68`)** |
| `/videos/approach/approach-cinematic.mp4` | desktop | `1440x2560` `4268kbps` | `1080x1920` `1240kbps` (`3070KB`, SSIM `0.9851`) | **`1440x2560` `5415kbps` (`13385KB`, SSIM `0.9952`, PSNR `52.10`)** |
| `/videos/approach/approach-cinematic.mp4` | mobile | `1440x2560` `4268kbps` | `540x960` `389kbps` (`969KB`, SSIM `0.9765`) | **`1080x1920` `3067kbps` (`7584KB`, SSIM `0.9915`, PSNR `48.58`)** |
| `/videos/services/sun-control.mp4` | desk / mob | `720x1280` `2089kbps` | `720p` (`0.9909`) / `540x960` (`0.9851`) | **`720x1280` `2386/2199kbps` (SSIM `0.9956 / 0.9954`)** |
| `/videos/about/about-belief-cinematic.mp4` | desk / mob | `720x1280` `2058kbps` | `720p` (`0.9918`) / `540x960` (`0.9888`) | **`720x1280` `2361/2101kbps` (SSIM `0.9948 / 0.9945`)** |
| `/videos/services/detailing.mp4` | desk / mob | `720x1280` `2058kbps` | `720p` (`0.9918`) / `540x960` (`0.9888`) | **`720x1280` `2361/2101kbps` (SSIM `0.9948 / 0.9945`)** |
| `/videos/services/ppf.mp4` | desk / mob | `720x1280` `1990kbps` | `720p` (`0.9898`) / `540x960` (`0.9828`) | **`720x1280` `2493/2281kbps` (SSIM `0.9951 / 0.9948`)** |
| `/videos/services/accessories.mp4` | desk / mob | `720x1280` `1919kbps` | `720p` (`0.9898`) / `540x960` (`0.9840`) | **`720x1280` `2162/1963kbps` (SSIM `0.9949 / 0.9946`)** |
| `/videos/services/ceramic-coating.mp4` | desk / mob | `720x1280` `1912kbps` | `720p` (`0.9913`) / `540x960` (`0.9879`) | **`720x1280` `2286/2045kbps` (SSIM `0.9949 / 0.9945`)** |
| `/videos/services/car-wash.mp4` | desk / mob | `720x1280` `1850kbps` | `720p` (`0.9847`) / `540x960` (`0.9726`) | **`720x1280` `3065/2804kbps` (SSIM `0.9947 / 0.9943`)** |
| `/videos/products/products-paint-correction-practice.mp4` | desk / mob | `1920x1080` `4959kbps` | `1080p` (`0.9587` PSNR `32.64`) / `540p` (`0.9570`) | **`1920x1080` `4746kbps` (`0.9949`, `51.24dB`) / `1280x720` (`0.9903`, `47.52dB`)** |

---

## H. Chrome DevTools Results (`reports/phase4/devtools/preview-devtools-summary.json`)

Measured live via Chrome DevTools MCP (`performance_start_trace` with `ignoreCache: true` + post-scroll `__TMR_HERO_TELEMETRY__()`) against preview `dpl_CuMdTCiter35f8hoN6jcDUDLUxhR`:

| Metric | Original Desktop (`4174`) | Phase 3 Desktop (`4175`) | Phase 4 Preview Desktop (`1440x900x1`) | Phase 3 Mobile Slow4G+4xCPU | Phase 4 Preview Mobile (`Slow 4G + 4x CPU`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| LCP (`h1.hero-overlay-title`) | `1332ms` (`13ms` TTFB) | `8998ms` *(scroll-late)* | **`655ms`** (`423ms` TTFB, `233ms` render delay) | `3173ms` (`567ms` TTFB) | **`1154ms`** (`566ms` TTFB, `588ms` render delay) |
| CLS | `0.00` | `0.00` | **`0.00`** | `0.00` | `0.01` |
| Forced Reflow | — | `271ms` | **`109ms`** (`103ms` GSAP ScrollTrigger, `6ms` HomeBelowFold) | — | `665ms` (`569ms` GSAP ScrollTrigger under `4x CPU`) |
| Atlas Draws After Scroll | `0` | `11 / 14` | **`0`** (`atlasLoaded: false`) | `8 / 8` (`192x108` atlas) | **`0`** (`atlasLoaded: false`) |
| Avg Frame Decode | `122.72ms` | `98.21ms` | **`57.38ms`** | `2052.51ms` | **`24.96ms`** |
| Endpoint Settle (`959`) | — | Refines late after stop | `displayed: 959, frameLag: 0`, `48/49` keyframes (`98%`), `506.25/512 MiB` | `1062.8ms` post-stop blur delay | `displayed: 959, frameLag: 0`, `23.73/128 MiB`, `0` http errors |
| Console Errors | `0` | `0` | `0` app errors (`vercel.live` preview toolbar blocked by strict CSP) | `0` | `0` app errors (`vercel.live` preview toolbar blocked by CSP) |

---

## I. Playwright Results

- **`npm run test:unit`:** `33 / 33` pass (`20` `heroEngine`, `8` `previewAuth` origin-scoping/redaction, `5` `asset-integrity`).
- **`npm run test:contact`:** `12 / 12` pass (no real email dispatched).
- **`tests/benchmarks/phase4-hero-fidelity.mjs`:**
  - Local (`94338e6` @ `:4177`): **`25 / 25` runs across `15` profiles**, `0` atlas draws/requests, `0` convergence failures.
  - Preview (`2c2f250` @ `dpl_CuMdTCiter35f8hoN6jcDUDLUxhR`): Initial pass aborted at `desktop-1440-cold` (`60s` `goto load` timeout); second pass stalled in 1 of 3 `mobile-390-warm` reps (`avgTransferMs = 1543ms`); isolated `mobile-390-warm` `3/3` passed in `32s` (`194–209ms` settle), and full re-run completed **`25 / 25` runs across `15` profiles** (`exit 0`, `0` atlas draws/requests, `0` convergence failures, `0` HTTP/page errors).
- **`tests/hero-convergence.spec.mjs`:** Preview passed in `28.9s` (`midConvergeMs: 1361`, Mobile Slow 4G `853ms` / `835ms` / e2e `0` atlas). Local passed in `23.3s`.
- **`tests/phase4-visual-restoration.spec.mjs`:** Passed locally and on preview (`dpl_CuMdTCiter35f8hoN6jcDUDLUxhR`), recording `.webm` desktop & mobile walkthroughs and verifying `0` overflows across `Chromium` (`16` widths), `Firefox` (`3` widths), and `WebKit` (`3` widths).
- **`tests/e2e-phase2.spec.mjs`:** Preview passed in `91s` across `18` routes (persistent shell, intent prefetch, chunk recovery, POP scroll restoration, WebKit check). Local passed in `35.7s`.
- **`tests/e2e-phase3.spec.mjs`:** Preview & local passed across `chromium-desktop`, `chromium-mobile-reduced-motion`, `webkit-desktop` (contact mock flow, SPA metadata transitions, 63 products, `404` checks).
- **`tests/e2e-phase1.spec.mjs`:** Local passed in `111.9s`. First chained preview run hit one transient `net::ERR_CONNECTION_RESET` in test `4B`; re-run against preview passed in **`157.7s`** covering `20` widths × `15` route templates (`300` cells), `11` geometry scenarios, all `63` product slugs, `Chromium` + `Firefox` + `WebKit`.
- **Physical Device QA:** **NOT EXECUTED** (no physical phone/tablet connected).

---

## J. Lighthouse Results (`reports/phase4/lighthouse/`)

Official Google Lighthouse Node API (`LH_HOME_REPS=3` desktop+mobile `/`, `1` rep secondary routes, cold HTTP cache per run). Preview scores (`SEO=61/69`, `BP=92`) reflect non-production Vercel preview platform headers (`X-Robots-Tag: noindex`) and Vercel feedback toolbar blocked by production CSP; clean production build behavior is measured in `candidate-lighthouse.json`. Both **median** and **worst (`min` score / `max` ms)** are listed:

| Form / Route | Original (`ea3da97c`) Med / Worst Perf | Phase 3 (`80d1cd69`) Med / Worst Perf | Candidate Local (`2c2f250d`) Med / Worst Perf | Preview (`dpl_CuMdTCiter35f8hoN6jcDUDLUxhR`, `2c2f250d`) Med / Worst Perf | Preview LCP Med / Worst | Preview TBT Med / Worst | Preview A11y / BP / SEO | Preview CLS |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Desktop `/` (`x3`) | `95 / 74` | `100 / 70` | `96 / 74` | **`90 / 78`** (`[78, 90, 100]`) | `737 / 3054ms` | `8 / 169ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0014` |
| Desktop `/services` | `74 / 74` | `99 / 99` | `100 / 100` | **`90 / 90`** | `472ms` | `13ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0025` |
| Desktop `/products` | `83 / 83` | `99 / 99` | `99 / 99` | **`100 / 100`** | `642ms` | `11ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0084` |
| Desktop `/gallery` | `95 / 95` | `100 / 100` | `100 / 100` | **`90 / 90`** | `600ms` | `6ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0016` |
| Desktop `/about` | `84 / 84` | `100 / 100` | `100 / 100` | **`100 / 100`** | `629ms` | `0ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0003` |
| Desktop `/contact` | `87 / 87` | `100 / 100` | `100 / 100` | **`100 / 100`** | `623ms` | `0ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0000` |
| Mobile `/` (`x3`) | `75 / 75` | `81 / 79` | `79 / 79` | **`84 / 80`** (`[84, 87, 80]`) | `2626 / 2648ms` | `410 / 489ms` | `100 / 92 / 69(61)` *(local `100/100/100`)* | `0.0000` |
| Mobile `/services` | `53 / 53` | `84 / 84` | `90 / 90` | **`92 / 92`** | `1742ms` | `336ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0000` |
| Mobile `/products` | `70 / 70` | `80 / 80` | `89 / 89` | **`92 / 92`** | `1997ms` | `301ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0000` |
| Mobile `/gallery` | `63 / 63` | `81 / 81` | `88 / 88` | **`94 / 94`** | `2127ms` | `267ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0000` |
| Mobile `/about` | `56 / 56` | `74 / 74` | `92 / 92` | **`96 / 96`** | `2030ms` | `217ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0000` |
| Mobile `/contact` | `54 / 54` | `85 / 85` | `91 / 91` | **`95 / 95`** | `2185ms` | `213ms` | `100 / 92 / 69` *(local `100/100/100`)* | `0.0000` |

---

## K. Accessibility, SEO & Security

- **Accessibility (`tests/accessibility.spec.mjs` + `axe-core`):** On preview `dpl_GTL2XqabwGkJ5kEJutoob8QUokLy`, WAN chunk loading exposed a race on `/services/detailing-paint-care` and `/services/ppf-paint-protection` where `NavbarThemeContext` defaulted to `'dark'` during `<Suspense>` and CSS `transition-colors` interpolated `#ffffff` -> `#0A0A0A` through mid-grey (`1.14:1`–`3.0:1`). Fixed cleanly in `2c2f250ddf9feffe2d02bd783c5ceb6905b7fe3d` by seeding synchronous route polarity in `NavbarThemeContext.tsx` and syncing background/ink transitions across `Navbar.tsx` + `LiquidGlassSurface.tsx`. Final verification on both `:4177` and preview `dpl_CuMdTCiter35f8hoN6jcDUDLUxhR` completed **`35 / 35` WCAG 2.2 AA scans with `0` violations** (desktop + mobile across `16` routes + mobile drawer, gallery lightbox, contact error alert, keyboard skip link).
- **SEO (`npm run test:seo`):** Passed against `dist/`, `sitemap.xml`, `robots.txt` (`77` canonical routes + `404.html`), and live preview HTTP `200`/`404`/`308` checks.
- **Security & Contact API:** Preview header verification (`reports/phase4/preview/security-headers-smoke.json`) confirmed `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, strict `Content-Security-Policy`, `Cache-Control: public, max-age=31536000, immutable` on `/opt/` & `/hero-sequence/`, and `/api/contact` (`GET -> 405`, empty/invalid `POST -> 400`, `Cache-Control: no-store`, no real email sent). `npm audit --omit=dev` returned `0` vulnerabilities (`0` critical/high/moderate/low). `tests/previewAuth.test.mjs` verified `8/8` origin-scoped preview bypass tests; zero credentials committed.

---

## L. Changed-File Inventory

Recorded cleanly in `reports/phase4/source-change-inventory.json` and `reports/phase4/changed-file-justification.json` covering **`50` modified/added source, script, manifest, style, and test files** plus **`1,700` regenerated media derivatives** under `public/opt/`. **`0`** changes to `public/hero-atlas/` or any of the `1,920` original hero frames.

---

## M. Preservation Verification (`reports/phase4/hero-original-asset-integrity.json`)

- **Desktop Hero Frames:** `960 / 960` bit-identical (`git blob` hashes and on-disk SHA-256) to `ea3da97c4090b30df73587542c78d6c20066560a`.
- **Mobile Hero Frames:** `960 / 960` bit-identical (`git blob` hashes and on-disk SHA-256) to `80d1cd69b6ca0cd287c6c80ecd819f2f155b2d9a`.
- **Catalog, Routes, Services, Content:** All `63` product JSON slugs, `77` canonical routes, Phase 2 route chunk splitting & prefetch, self-hosted fonts, and Phase 3 security/contact hardening preserved and verified.

---

## N. Remaining Issues & Limitations

1. **Physical Phone/Tablet Hardware:** Not tested in this autonomous environment; owner verification on an iOS and/or Android phone on real LTE/Wi-Fi is required.
2. **External Preview CDN Variance:** One uncontended preview run suffered a transient `desktop-1440-cold` 60s `load` timeout, one suffered `mobile-390-warm rep 3` CDN slow transfer (`1543ms/frame` causing `6.5s` burst settle expiry without retrying inside 6.5s), and one chained `e2e-phase1` hit `net::ERR_CONNECTION_RESET` in test `4B`. Re-runs passed completely (`25/25` benchmark, `157.7s` E2E), confirming preview CDN flakiness rather than deterministic code failure.
3. **Preview-Only Platform Scores:** Non-production `.vercel.app` deployments serve `X-Robots-Tag: noindex` (`SEO 61–69`) and inject the Vercel feedback toolbar (`vercel.live` blocked by CSP -> `BP 92`). Production domain `tmraicarcare.com` does not inject the toolbar or `noindex` (`candidate-lighthouse.json` confirms `A11y=100, BP=100, SEO=100`).
4. **Accessibility vs Exact Original Tint / Orange Text:** Light-route frosted glass uses `rgba(245, 244, 239, 0.72)` and small light-background orange text uses `#B83200` to maintain >=`4.5:1` WCAG 2.2 AA contrast.
5. **Headless WebGL Measurement:** Playwright/Chrome DevTools ran under headless software rasterization (SwiftShader); physical GPU smoothness of `PpfInteractiveSurface` and `ServicesLiquidHeroCanvas` requires human inspection on target devices.

---

## O. Owner Acceptance Checklist

Please test `https://tmraicarcare-3osrb0ty2-balashanmugam-ss-projects-171c4097.vercel.app` on both a **laptop/desktop** and a **mobile phone**:

- [ ] Desktop hero car frames remain sharp during slow, medium, fast, and reverse scrolling.
- [ ] Desktop hero responds cleanly without lag or post-stop snapping blur.
- [ ] Mobile hero frames remain sharp during finger scrolling (no pixelated blur).
- [ ] Mobile hero motion feels smooth and natural along the restored longer runway (`800svh`).
- [ ] Liquid glass navigation dock feels crisp and translucent on the homepage dark hero, and readable frosted glass on light service/contact pages.
- [ ] Mobile navigation menu drawer has restored dark translucent blur (`rgba(5,5,5,0.85)`) and unclipped `CONTACT TMR STUDIO` button.
- [ ] Mobile travelling rotary polisher animates smoothly across the Approach section.
- [ ] Manifesto card parallax layers move smoothly on scroll across both desktop and mobile.
- [ ] Process Theatre `500svh` transitions (clip-path, subtle zoom, orange indicator) match original timing.
- [ ] Gallery transformations, before/after full-res slider, and lateral reveals animate smoothly.
- [ ] Homepage and service videos auto-play smoothly and look crisp (unless device Data Saver / Reduce Motion is enabled).
- [ ] Product carousel transitions and `#FF4B00` brand accents match the original creative direction.

---

## P. Final Verdict

**`VERIFIED PREVIEW — OWNER ACCEPTANCE PENDING`**

All application engineering, visual restorations, hero convergence/fidelity benchmarks (`0` coarse atlas draws across `25/25` runs), Chrome DevTools traces, Official Lighthouse audits, WCAG 2.2 AA accessibility (`35/35 = 0` violations), SEO (`77` routes + `404`), and security checks pass on `2c2f250ddf9feffe2d02bd783c5ceb6905b7fe3d` (`dpl_CuMdTCiter35f8hoN6jcDUDLUxhR`). Production remains completely unchanged pending explicit owner visual sign-off and production deployment authorization.
