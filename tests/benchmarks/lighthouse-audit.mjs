import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import * as chromeLauncher from 'chrome-launcher';
import { chromium, request as pwRequest } from 'playwright';
import {
  getEnvPreviewSecrets,
  redactSecrets,
  resolveOriginScopedPreviewCookies,
} from '../lib/previewAuth.mjs';

const DEFAULT_ROUTES = ['/', '/services', '/products', '/gallery', '/about', '/contact'];

function parsePositiveInt(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

function parseArgs(argv) {
  const opts = {
    baseUrl: process.env.BASE_URL || 'http://127.0.0.1:4173',
    out: process.env.OUT_PATH || 'reports/phase2/corrections/local-lighthouse.json',
    label: process.env.BENCH_LABEL || 'local-lighthouse',
    deploymentId: process.env.DEPLOYMENT_ID || 'local-vite-preview',
    commit: process.env.GIT_COMMIT || '',
    homeReps: parsePositiveInt(process.env.LH_HOME_REPS, 3),
    secondaryReps: parsePositiveInt(process.env.LH_SECONDARY_REPS, 1),
    routesMode: process.env.LH_ROUTES || 'all',
    profiles: process.env.LH_PROFILES || 'all',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--label' && argv[i + 1]) opts.label = argv[++i];
    else if (a === '--deployment-id' && argv[i + 1]) opts.deploymentId = argv[++i];
    else if (a === '--commit' && argv[i + 1]) opts.commit = argv[++i];
    else if (a === '--reps' && argv[i + 1]) opts.homeReps = parsePositiveInt(argv[++i], 3);
    else if (a === '--secondary-reps' && argv[i + 1]) opts.secondaryReps = parsePositiveInt(argv[++i], 1);
    else if (a === '--routes' && argv[i + 1]) opts.routesMode = argv[++i];
    else if (a === '--profiles' && argv[i + 1]) opts.profiles = argv[++i];
  }
  if (!opts.commit) {
    try {
      opts.commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    } catch {
      opts.commit = 'unknown';
    }
  }
  return opts;
}

function pct(values, q, decimals = 2) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((q / 100) * sorted.length));
  return Number(sorted[idx].toFixed(decimals));
}

function stats(values, decimals = 2) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!valid.length) return { median: null, min: null, max: null, runs: values };
  return {
    median: pct(valid, 50, decimals),
    min: Number(Math.min(...valid).toFixed(decimals)),
    max: Number(Math.max(...valid).toFixed(decimals)),
    runs: valid.map((v) => Number(v.toFixed(decimals))),
  };
}

async function seedCookiesAndClearCache(port, previewCookies) {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  try {
    const ctx = browser.contexts()[0];
    if (ctx) {
      if (previewCookies.length > 0) {
        await ctx.addCookies(previewCookies);
      }
      const pages = ctx.pages();
      const p = pages[0] || (await ctx.newPage());
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Network.enable');
      await cdp.send('Network.clearBrowserCache');
      await p.goto('about:blank');
    }
  } finally {
    await browser.close();
  }
}

function extractLcpNodeSnippet(audits) {
  const direct =
    audits['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.snippet ||
    audits['largest-contentful-paint-element']?.details?.items?.[0]?.node?.snippet ||
    null;
  if (direct) return direct;

  for (const insightKey of ['lcp-breakdown-insight', 'lcp-discovery-insight']) {
    const items = audits[insightKey]?.details?.items || [];
    for (const item of items) {
      if (item?.type === 'node' && item.snippet) return item.snippet;
      if (item?.node?.snippet) return item.node.snippet;
      if (Array.isArray(item?.items)) {
        for (const sub of item.items) {
          if (sub?.node?.snippet) return sub.node.snippet;
          if (sub?.type === 'node' && sub.snippet) return sub.snippet;
        }
      }
    }
  }
  return null;
}

function summarizeLhr(lhr, url) {
  const cats = lhr.categories || {};
  const audits = lhr.audits || {};
  const perfScore = cats.performance?.score != null ? Math.round(cats.performance.score * 100) : null;
  const a11yScore = cats.accessibility?.score != null ? Math.round(cats.accessibility.score * 100) : null;
  const bpScore = cats['best-practices']?.score != null ? Math.round(cats['best-practices'].score * 100) : null;
  const seoScore = cats.seo?.score != null ? Math.round(cats.seo.score * 100) : null;

  const finalUrl = lhr.finalDisplayedUrl || lhr.finalUrl || url;
  const lcpElementSnippet = extractLcpNodeSnippet(audits);
  const netItems = audits['network-requests']?.details?.items || [];
  const mainDocItem = netItems.find((item) => item.resourceType === 'Document');
  const mainStatus = mainDocItem?.statusCode ?? null;
  const isAuthWall = /\/_vercel\/sso|vercel\.com\/login/i.test(finalUrl);

  if (isAuthWall || (mainStatus !== null && mainStatus >= 400)) {
    throw new Error(
      `Lighthouse hit invalid/protected document (${finalUrl}, status=${mainStatus}). Refusing false audit.`
    );
  }
  if (lhr.runtimeError) {
    throw new Error(`Lighthouse runtimeError on ${url}: ${lhr.runtimeError.message}`);
  }

  return {
    url: finalUrl.replace(/^https?:\/\/[^/]+/, '') || '/',
    statusCode: mainStatus,
    scores: {
      performance: perfScore,
      accessibility: a11yScore,
      bestPractices: bpScore,
      seo: seoScore,
    },
    metrics: {
      fcpMs: audits['first-contentful-paint']?.numericValue != null ? Math.round(audits['first-contentful-paint'].numericValue) : null,
      lcpMs: audits['largest-contentful-paint']?.numericValue != null ? Math.round(audits['largest-contentful-paint'].numericValue) : null,
      tbtMs: audits['total-blocking-time']?.numericValue != null ? Math.round(audits['total-blocking-time'].numericValue) : null,
      cls: audits['cumulative-layout-shift']?.numericValue != null ? Number(audits['cumulative-layout-shift'].numericValue.toFixed(4)) : null,
      speedIndexMs: audits['speed-index']?.numericValue != null ? Math.round(audits['speed-index'].numericValue) : null,
      ttiMs: audits['interactive']?.numericValue != null ? Math.round(audits['interactive'].numericValue) : null,
      totalByteWeight: audits['total-byte-weight']?.numericValue != null ? Math.round(audits['total-byte-weight'].numericValue) : null,
      networkRequestsCount: netItems.length,
    },
    lcpElementSnippet,
    topOpportunities: Object.values(audits)
      .filter((a) => a.score !== null && a.score < 0.9 && (a.metricSavings?.LCP > 50 || a.metricSavings?.FCP > 50 || a.metricSavings?.TBT > 30))
      .map((a) => ({
        id: a.id,
        title: a.title,
        score: a.score,
        displayValue: a.displayValue || null,
        savings: a.metricSavings || null,
      })),
  };
}

async function runSingleAudit(chromePort, authorizedOrigin, route, formFactor, previewCookies) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await seedCookiesAndClearCache(chromePort, previewCookies);
    const url = `${authorizedOrigin}${route}`;
    const flags = {
      port: chromePort,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      disableStorageReset: previewCookies.length > 0,
    };
    const res =
      formFactor === 'desktop'
        ? await lighthouse(url, flags, desktopConfig)
        : await lighthouse(url, flags);
    if (!res?.lhr) {
      throw new Error(`Empty Lighthouse LHR for ${url} (${formFactor})`);
    }
    try {
      return summarizeLhr(res.lhr, url);
    } catch (err) {
      if (attempt === 1 && /NO_FCP/i.test(String(err))) {
        console.warn(`[Lighthouse] Retrying transient headless NO_FCP on ${factorLabel(formFactor)} ${route}...`);
        continue;
      }
      throw err;
    }
  }
}

function factorLabel(formFactor) {
  return formFactor === 'desktop' ? 'desktop' : 'mobile';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { authorizedOrigin, cookies } = await resolveOriginScopedPreviewCookies(
    pwRequest,
    opts.baseUrl,
    { allowCustomPreviewOrigin: process.env.ALLOW_CUSTOM_PREVIEW_ORIGIN === '1' }
  );
  const routes =
    opts.routesMode === 'all'
      ? DEFAULT_ROUTES
      : opts.routesMode === 'home'
        ? ['/']
        : opts.routesMode
            .split(',')
            .map((r) => r.trim())
            .filter(Boolean);
  const factors =
    opts.profiles === 'all'
      ? ['desktop', 'mobile']
      : opts.profiles
          .split(',')
          .map((p) => p.trim())
          .filter((p) => p === 'desktop' || p === 'mobile');

  const chromeFlags = ['--headless=new', '--no-first-run', '--no-default-browser-check'];
  if (process.env.CI === 'true' || process.platform === 'linux') {
    chromeFlags.push('--no-sandbox', '--disable-dev-shm-usage');
  }

  const chrome = await chromeLauncher.launch({
    chromePath: chromium.executablePath(),
    chromeFlags,
  });

  const results = {};
  try {
    for (const factor of factors) {
      results[factor] = {};
      for (const route of routes) {
        const reps = route === '/' ? opts.homeReps : opts.secondaryReps;
        const runs = [];
        for (let r = 0; r < reps; r++) {
          console.log(`[Lighthouse] Running ${factor} ${route} (${r + 1}/${reps})...`);
          const summary = await runSingleAudit(chrome.port, authorizedOrigin, route, factor, cookies);
          runs.push(summary);
          console.log(
            `  -> Perf=${summary.scores.performance} A11y=${summary.scores.accessibility} BP=${summary.scores.bestPractices} SEO=${summary.scores.seo} | LCP=${summary.metrics.lcpMs}ms FCP=${summary.metrics.fcpMs}ms TBT=${summary.metrics.tbtMs}ms CLS=${summary.metrics.cls} Bytes=${Math.round((summary.metrics.totalByteWeight || 0) / 1024)}KB (${summary.metrics.networkRequestsCount} reqs)`
          );
        }
        results[factor][route] = {
          runs,
          aggregates: {
            performanceScore: stats(runs.map((x) => x.scores.performance)),
            accessibilityScore: stats(runs.map((x) => x.scores.accessibility)),
            bestPracticesScore: stats(runs.map((x) => x.scores.bestPractices)),
            seoScore: stats(runs.map((x) => x.scores.seo)),
            lcpMs: stats(runs.map((x) => x.metrics.lcpMs)),
            fcpMs: stats(runs.map((x) => x.metrics.fcpMs)),
            tbtMs: stats(runs.map((x) => x.metrics.tbtMs)),
            cls: stats(runs.map((x) => x.metrics.cls), 4),
            speedIndexMs: stats(runs.map((x) => x.metrics.speedIndexMs)),
            totalByteWeight: stats(runs.map((x) => x.metrics.totalByteWeight)),
          },
        };
      }
    }
  } finally {
    await chrome.kill();
  }

  const report = {
    schemaVersion: 2,
    tool: 'google-lighthouse-node-api',
    label: opts.label,
    gitCommit: opts.commit,
    deploymentId: opts.deploymentId,
    baseOrigin: authorizedOrigin,
    capturedAt: new Date().toISOString(),
    methodology: {
      cachePolicy: 'Cold HTTP cache per run via CDP Network.clearBrowserCache; origin-scoped _vercel_jwt host cookie preserved only when auditing protected non-production Vercel previews via disableStorageReset=true.',
      desktopConfig: 'lighthouse/core/config/desktop-config.js (1350x940 broadband emulation)',
      mobileConfig: 'lighthouse default config (Moto G Power 412x823 + Slow 4G Lantern throttling)',
    },
    results,
  };

  const outPath = path.resolve(process.cwd(), opts.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, redactSecrets(JSON.stringify(report, null, 2), getEnvPreviewSecrets()));
  console.log(`[Lighthouse] Report saved to ${outPath}`);
}

main().catch((err) => {
  console.error(redactSecrets(err?.stack || String(err), getEnvPreviewSecrets()));
  process.exit(1);
});
