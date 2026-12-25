// Run against the production build. SITE_RUN keeps retries separate. SITE_FLOWS_ONLY skips the route matrix.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { assertSafePreviewTarget, authenticatePreviewContext, isLoopbackHost, redactSecrets } from './lib/previewAuth.mjs';

const origin = assertSafePreviewTarget(process.env.BASE_URL || 'http://127.0.0.1:4173', {
  allowCredentialedAuth: Boolean(process.env.VERCEL_BYPASS_TOKEN || process.env.VERCEL_AUTOMATION_BYPASS_SECRET || process.env.VERCEL_SHARE_URL),
});
const out = path.join('reports', 'phase5', 'visual', 'site', process.env.SITE_RUN || String(Date.now()));
fs.mkdirSync(out, { recursive: true });
const routes = [...fs.readFileSync('public/sitemap.xml', 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname);
assert.equal(new Set(routes).size, 77);
assert.equal(routes.filter(r => r.startsWith('/products/')).length, 63);
const errors = [];
const results = [];
const flows = [];
const record = (file, data) => fs.writeFileSync(path.join(out, file + '.json'), redactSecrets(JSON.stringify(data, null, 2)));
const check = (ok, where, message) => {
  if (!ok) errors.push({ where, message });
};

async function context(browser, width, height) {
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: width < 600 ? 2 : 1,
    hasTouch: width < 600, isMobile: width < 600 && browser.browserType() !== firefox,
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await authenticatePreviewContext(ctx, origin, { inspectVercelDeployment: !isLoopbackHost(new URL(origin).hostname) });
  // Keep messaging and contact submission entirely in the test environment.
  await ctx.addInitScript(() => { window.open = () => null; });
  await ctx.route(/https:\/\/(?:wa\.me|api\.resend\.com|api\.whatsapp\.com)\//, r => r.abort());
  await ctx.route('**/api/contact*', r => r.abort());
  return ctx;
}

async function inspectRoute(ctx, route, width) {
  const page = await ctx.newPage();
  const where = width + ' ' + route;
  const invalid = !routes.includes(route);
  const failed = [], consoleErrors = [], pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !(invalid && msg.text().includes('404'))) consoleErrors.push(msg.text());
  });
  page.on('response', res => {
    const url = new URL(res.url());
    if (url.origin === origin && res.status() >= 400 && !(invalid && url.pathname === route)) failed.push([url.pathname, res.status()]);
  });
  try {
    const response = await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    check(response.status() === (invalid ? 404 : 200), where, 'HTTP ' + response.status());
    await page.locator('main h1').first().waitFor({ state: 'attached', timeout: 8000 });
    if (route === '/') {
      await page.mouse.move(10, 10);
      await page.locator('#manifesto').waitFor({ state: 'attached' });
    }
    // Let visible images and page fonts finish before capturing, then visit below-fold media.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.race([
        Promise.allSettled([...document.images].filter(el => {
          const box = el.getBoundingClientRect();
          return box.width && box.top < innerHeight && box.left < innerWidth && box.right > 0;
        }).map(el => el.decode())),
        new Promise(resolve => setTimeout(resolve, 3000)),
      ]);
    });
    const id = width + '-' + (route.slice(1).replaceAll('/', '_') || 'home');
    await page.screenshot({ path: path.join(out, id + '.jpg'), quality: 88, scale: 'css', type: 'jpeg' });
    await page.evaluate(async () => {
      const next = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 1.25) {
        window.scrollTo(0, y);
        await next();
      }
      await next();
      // Separately exercise offscreen carousel assets that a vertical pass cannot expose.
      for (const el of document.images) {
        if (el.offsetWidth && !el.currentSrc && el.loading === 'lazy') {
          el.dataset.auditOffscreen = 'true';
          el.loading = 'eager';
        }
      }
      await Promise.race([
        Promise.allSettled([...document.images].filter(el => el.offsetWidth > 0).map(el => el.decode())),
        new Promise(resolve => setTimeout(resolve, 5000)),
      ]);
    });
    const info = await page.evaluate(() => {
      const query = s => document.querySelector(s);
      const all = s => Array.from(document.querySelectorAll(s));
      const urls = Array.from(new Set(all('a[href]').map(a => {
        const u = new URL(a.href);
        return u.origin === location.origin ? u.pathname + u.search + u.hash : u.href;
      })));
      const media = all('img,video').filter(el => el.offsetWidth).map(el => {
        const rect = el.getBoundingClientRect();
        const src = el.currentSrc || el.getAttribute('src') || '';
        return {
          tag: el.localName, source: src && new URL(src, location.href).pathname, alt: el.getAttribute('alt'),
          natural: [el.naturalWidth ?? el.videoWidth, el.naturalHeight ?? el.videoHeight],
          box: [Math.round(rect.width), Math.round(rect.height)], fit: getComputedStyle(el).objectFit,
          sizes: el.sizes || el.parentElement.querySelector('source')?.sizes || undefined,
          offscreenProbe: el.dataset.auditOffscreen, state: el.readyState, poster: el.getAttribute('poster') || undefined,
        };
      });
      return {
        title: document.title, h1: all('h1').map(el => el.textContent.trim()),
        canonicals: all('link[rel=canonical]').map(el => el.href),
        robots: query('meta[name=robots]')?.content, description: query('meta[name=description]')?.content,
        ogUrl: query('meta[property="og:url"]')?.content, ogImage: query('meta[property="og:image"]')?.content,
        schemas: all('script[type="application/ld+json"]').map(el => !!JSON.parse(el.textContent)),
        overflow: document.documentElement.scrollWidth - innerWidth, dpr: devicePixelRatio,
        nodes: document.querySelectorAll('*').length, media, urls, ids: all('[id]').map(el => el.id),
      };
    });
    check(info.overflow <= 1, where, 'Horizontal overflow ' + info.overflow);
    check(info.h1.length === 1 && info.h1[0], where, 'H1 count ' + info.h1.length);
    if (invalid) {
      check(!info.canonicals.length && /noindex/i.test(info.robots), where, '404 metadata');
    } else {
      const canonical = 'https://tmraicarcare.com' + route;
      check(info.canonicals.length === 1 && info.canonicals[0] === canonical, where, 'Canonical mismatch');
      check(info.ogUrl === canonical && info.ogImage && info.title && info.description && info.schemas.length, where, 'Metadata missing');
    }
    for (const m of info.media) {
      if (m.tag === 'img') {
        check(m.alt !== null, where, 'Missing alt ' + m.source);
        check(m.natural[0] > 0, where, 'Undecoded image ' + m.source);
      }
    }
    check(!failed.length, where, 'Failed responses ' + JSON.stringify(failed));
    check(!pageErrors.length, where, 'Page errors ' + pageErrors.join(', '));
    check(!consoleErrors.length, where, 'Console errors ' + consoleErrors.join(', '));
    results.push({ width, route, status: response.status(), ...info, failed, consoleErrors, pageErrors });
  } catch (e) {
    errors.push({ where, message: e.message });
  } finally {
    await page.close();
  }
}

async function inventory(browser) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const ctx = await context(browser, width, height);
    try {
      const work = [...routes, '/phase5-missing-page', '/products/phase5-missing-product'];
      const run = async () => {
        while (work.length) {
          const route = work.shift();
          await inspectRoute(ctx, route, width);
          if (results.length % 10 === 0) console.log(width, results.length, errors.length);
        }
      };
      await Promise.all([run(), run()]);
      const byRoute = new Map(results.filter(r => r.width === width).map(r => [r.route, r]));
      for (const href of new Set([...byRoute.values()].flatMap(r => r.urls))) {
        const url = new URL(href, origin);
        if ([origin, 'https://tmraicarcare.com'].includes(url.origin)) {
          const target = byRoute.get(url.pathname);
          // The non-indexable 404 test pages also have a working local skip link.
          check(target && (target.status === 200 || (target.status === 404 && url.hash === '#main-content')), width, 'Broken link ' + href);
          if (url.hash && target) check(target.ids.includes(decodeURIComponent(url.hash.slice(1))), width, 'Missing anchor ' + href);
        } else if (url.hostname === 'wa.me') {
          check(/^\/\d{10,15}$/.test(url.pathname), width, 'Malformed WhatsApp destination');
        } else {
          check(['https:', 'tel:', 'mailto:'].includes(url.protocol), width, 'Unexpected protocol ' + url.protocol);
        }
      }
      record('inventory', results);
      record('errors', errors);
    } finally { await ctx.close(); }
  }
}


async function interactions(browser) {
  const engine = browser.browserType().name();
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const where = engine + '-' + width;
    const ctx = await context(browser, width, height);
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    const go = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const result = { where, version: browser.version() };
    const test = async (name, run) => {
      try { await run(); result[name] = 'passed'; }
      catch (e) { errors.push({ where, name, message: e.message }); result[name] = 'failed'; }
    };

    try {
      await test('gallery', async () => {
        await go('/gallery?category=STUDIO#studio-archive');
        const trigger = page.locator('[aria-label^="View full image:"]').first();
        await page.waitForFunction(() => document.querySelectorAll('[aria-label^="View full image:"]').length === 3);
        await trigger.focus();
        await page.keyboard.press('Enter');
        const modal = page.getByRole('dialog', { name: 'Image viewer' });
        await modal.waitFor();
        await modal.locator('img').evaluate(el => el.decode());
        const focused = () => modal.evaluate(el => el.contains(document.activeElement));
        const source = () => modal.locator('img').getAttribute('src');
        const initial = await source();
        assert.ok(await focused(), 'Focus remained outside modal');
        await page.keyboard.press('Tab');
        assert.ok(await focused(), 'Tab escaped modal');
        await page.keyboard.press('ArrowRight');
        assert.notEqual(await source(), initial);
        await page.keyboard.press('ArrowLeft');
        assert.equal(await source(), initial);
        result.lightbox = [];
        for (const [w, h] of width === 390 ? [[390,844],[320,568],[844,390]] : [[1440,900]]) {
          await page.setViewportSize({ width: w, height: h });
          // The dynamic viewport can lag the orientation event by a frame.
          await page.waitForFunction(h => innerHeight === h && Math.abs(document.querySelector('dialog[open]')?.clientHeight - h) <= 1, h);
          const bounds = await modal.evaluate(el => ({
            width: el.scrollWidth, height: el.scrollHeight,
            right: el.querySelector('[aria-label="Next photograph"]').getBoundingClientRect().right,
          }));
          result.lightbox.push(bounds);
          await page.screenshot({ path: path.join(out, engine + '-viewer-' + w + '.png'), scale: 'css' });
          assert.ok(bounds.right <= w && bounds.width <= w + 1 && bounds.height <= h + 1, 'Viewer overflow ' + JSON.stringify(bounds));
        }
        await page.setViewportSize({ width, height });
        await page.keyboard.press('Escape');
        await modal.waitFor({ state: 'detached' });
        assert.ok(await trigger.evaluate(el => el === document.activeElement), 'Focus did not return to opener');
        const slider = page.locator('#transformation [role=slider]').first();
        await slider.focus();
        const value = () => slider.getAttribute('aria-valuenow');
        const start = await value();
        await slider.press('ArrowLeft');
        assert.notEqual(await value(), start);
      });

      await test('products', async () => {
        await go('/products');
        const carousel = page.locator('[aria-roledescription=carousel]');
        const selected = carousel.locator('button[aria-pressed=true]');
        await selected.focus();
        const slides = new Set([await selected.textContent()]);
        for (let i = 0; i < 4; i++) {
          await page.keyboard.press('ArrowRight');
          await page.waitForFunction(index => {
            const cards = document.querySelectorAll('[aria-roledescription=carousel] [aria-pressed]');
            return cards[index] === document.activeElement && cards[index]?.getAttribute('aria-pressed') === 'true';
          }, i + 1, { timeout: 3000 });
          slides.add(await selected.textContent());
        }
        assert.equal(slides.size, 5);
        const link = page.locator('a[href="/products/3m-perfect-it-ex-ac-rubbing-compound"]').first();
        await link.scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
        const before = await page.evaluate(() => scrollY);
        await link.click();
        await page.waitForURL('**/products/3m-perfect-it-ex-ac-rubbing-compound');
        const faq = page.locator('main button[aria-expanded]').first();
        await faq.waitFor();
        if (width === 390) await faq.tap();
        else await faq.click();
        assert.equal(await faq.getAttribute('aria-expanded'), 'true', 'First activation failed');
        await faq.focus();
        await page.keyboard.press('Enter');
        assert.equal(await faq.getAttribute('aria-expanded'), 'false');
        await page.goBack();
        await page.waitForURL('**/products');
        await page.waitForFunction(y => Math.abs(scrollY - y) < 70, before, { timeout: 5000 });
        result.scroll = { before, restored: await page.evaluate(() => scrollY) };
        await page.goForward();
        await page.waitForURL('**/products/3m-perfect-it-ex-ac-rubbing-compound');
        await faq.waitFor();
      });

      await test('contact', async () => {
        let attempts = 0;
        await page.route('**/api/contact', r => {
          attempts++;
          return r.fulfill({ status: attempts === 1 ? 429 : 200, headers: { 'Retry-After': '8' }, json: attempts === 1 ? { error: 'Test only' } : { success: true } });
        });
        await go('/contact');
        const submit = page.getByRole('button', { name: /submit enquiry/i });
        await page.fill('#contact-name', 'Synthetic Example');
        await page.fill('#contact-phone', 'abc');
        await page.fill('#contact-vehicle', 'Test Vehicle');
        await submit.click();
        assert.equal(attempts, 0);
        assert.ok(await page.locator('#contact-phone').evaluate(el => !el.checkValidity()));
        await page.fill('#contact-phone', '+1 202 555 0100');
        await submit.press('Enter');
        await page.getByRole('alert').waitFor();
        assert.match(await page.getByRole('alert').textContent(), /8 seconds/);
        await page.getByRole('button', { name: /try again/i }).click();
        await submit.press('Enter');
        await page.getByRole('status', { name: 'Submission Confirmation' }).waitFor();
        assert.equal(attempts, 2);
        assert.match(await page.getByRole('status').locator('a[href^="https://wa.me/"]').first().getAttribute('href'), /text=.+/);
      });
      await test('reconnect', async () => {
        await go('/about#story');
        await page.waitForFunction(() => {
          const section = document.getElementById('story');
          if (!section || scrollY <= 0) return false;
          const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
            + parseFloat(getComputedStyle(section).scrollMarginTop);
          return Math.abs(section.getBoundingClientRect().top - inset) < 5;
        });
        const offline = page.getByRole('status', { name: 'Offline status banner' });
        await ctx.setOffline(true);
        await offline.waitFor({ state: 'visible' });
        await ctx.setOffline(false);
        await offline.waitFor({ state: 'detached' });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#story').waitFor({ state: 'attached' });
      });
    } finally {
      await ctx.close();
      flows.push(result);
      record('interactions', flows);
      record('errors', errors);
      console.log(where, result);
    }
  }
}

for (const type of [chromium, firefox, webkit]) {
  if (process.env.SITE_MATRIX_ONLY && type !== chromium) continue;
  const browser = await type.launch();
  try {
    if (type === chromium && !process.env.SITE_FLOWS_ONLY) await inventory(browser);
    if (!process.env.SITE_MATRIX_ONLY) await interactions(browser);
  } finally { await browser.close(); }
}
record('errors', errors);
record('interactions', flows);
console.log(redactSecrets(JSON.stringify({ routes: results.length, flows: flows.length, failures: errors.length, examples: errors.slice(0, 5) })));
if (errors.length) process.exitCode = 1;
