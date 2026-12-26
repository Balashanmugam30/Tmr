import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { authenticatePreviewContext, isLoopbackHost } from './lib/previewAuth.mjs';

const origin = new URL(process.env.BASE_URL || 'http://127.0.0.1:4173').origin;
const local = isLoopbackHost(new URL(origin).hostname);
const browser = await chromium.launch();
const sizes = [[1440, 900], [390, 844]];
if (local) sizes.push([320, 480], [320, 568], [430, 932], [768, 1024], [1024, 768], [1366, 768], [1920, 1080], [844, 390], [568, 320]);

async function check(width, height) {
  const mobile = width < 768;
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile });
  if (origin !== 'https://tmraicarcare.com') await authenticatePreviewContext(ctx, origin);
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  const failures = [];
  p.on('pageerror', e => failures.push(e.name));
  p.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (/hero-sequence|hero-atlas|\/opt\/hero\/|hero[^/]*\.(mp4|webm)/.test(path)) failures.push(path);
  });
  const shot = async name => {
    if (process.env.SURFACE_SHOTS) await p.screenshot({ path: `${process.env.SURFACE_SHOTS}/${name}-${width}.jpg`, quality: 86 });
  };
  const scroll = async y => {
    await p.evaluate(top => scrollTo({ top, behavior: 'instant' }), y);
    await p.waitForTimeout(130);
  };
  const transform = selector => p.locator(selector).first().evaluate(el => {
    const matrix = getComputedStyle(el).transform;
    return matrix === 'none' || new DOMMatrix(matrix).isIdentity ? 'none' : matrix;
  });
  const menu = async () => {
    const button = p.getByRole('button', { name: 'Toggle Navigation Menu' });
    if (mobile) await button.click();
    else await p.locator('header nav a[href="/services"]').press('ArrowDown');
    const panel = p.locator(mobile ? 'dialog[open]' : '.stagger-item').first();
    await panel.waitFor({ state: 'visible' });
    assert.equal(await panel.evaluate(el => el.closest('[data-glass]').dataset.glass),
      await p.locator('header[data-tone]').getAttribute('data-tone'));
    await p.waitForTimeout(450);
    if (width === 1440) await shot('menu');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(450);
  };
  await p.goto(origin, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('header[data-tone]');
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.querySelectorAll('.surface img')].map(img => img.decode()));
  });
  await p.waitForTimeout(1050);
  assert.equal(await p.locator('.surface canvas,.surface video').count(), 0);
  assert.equal(await p.locator('.surface h1').textContent(), 'A BETTER FINISH.');
  await p.evaluate(() => {
    const rect = s => document.querySelector(s).getBoundingClientRect();
    const car = rect('.surface-car img');
    const actions = rect('.surface-actions');
    for (const s of ['.surface-car img', '.surface-title span', '.surface-title span:last-child', '.surface-actions a']) {
      const r = rect(s);
      if (r.left < -1 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1) throw Error('Clipped ' + s);
    }
    if (document.documentElement.scrollWidth > innerWidth || car.bottom > actions.top + 1) throw Error('Overflow or overlapping copy at ' + innerWidth);
  });
  if (width === 1440 || width === 390) {
    await p.locator('[data-travelling-object] img').evaluate(img => img.decode());
    await shot('home');
    await menu();
    const initial = await transform('.surface-car');
    for (const t of [.04, .08, .12, .19, .3]) await scroll(height * t);
    assert.notEqual(await transform('.surface-car'), initial);
    await scroll(0);
    assert.equal(await transform('.surface-car'), initial);
    const start = await p.locator('#manifesto').evaluate(el => el.getBoundingClientRect().top + scrollY);
    const heading = '#manifesto .manifesto-line';
    await scroll(start - height * .65);
    const before = await p.locator(heading).first().evaluate(el => getComputedStyle(el.parentElement).transform);
    await scroll(start);
    await p.waitForTimeout(600);
    assert.notEqual(await p.locator(heading).first().evaluate(el => getComputedStyle(el.parentElement).transform), before);
    const [from, span] = await p.locator('#process-theatre').evaluate(el => {
      const box = el.parentElement.parentElement.getBoundingClientRect();
      return [box.top + scrollY - innerHeight, box.height];
    });
    const stages = new Set();
    let lastX = 0, previous = 0;
    for (const t of [.08, .15, .2, .25, .33, .45, .65, .9, .52, .23, .09]) {
      await scroll(from + span * t);
      const [x, opacity, stage] = await p.locator('[data-travelling-object]').evaluate(el => {
        const b = el.getBoundingClientRect();
        return [b.left + b.width / 2, +getComputedStyle(el).opacity, document.querySelector('.pt-landscape-title')?.textContent];
      });
      assert.ok(opacity > .95 && (x - lastX) * (t - previous) > 0, `${width} at ${t}, opacity ${opacity}, x ${lastX} -> ${x}`);
      if (t === .45) await shot('polisher');
      stages.add(stage);
      lastX = x;
      previous = t;
    }
    assert.ok(stages.size > 1, 'Process title did not change');
    const card = '[data-gallery-reveal-item] img';
    const hidden = await transform(card);
    await p.locator(card).first().evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await p.waitForTimeout(1050);
    assert.notEqual(await transform(card), hidden);
    await scroll(0);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.locator('[data-travelling-object]').waitFor({ state: 'detached' });
    assert.equal(await transform('.surface-car'), 'none');
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await p.locator('.surface-actions a').click();
    await p.waitForURL(origin + '/services');
    await p.locator('img[src*="/surface/craft-"]').evaluate(img => img.decode());
    await p.waitForTimeout(1050);
    await shot('craft');
    assert.equal(await p.locator('.surface').count(), 0);
  }
  assert.deepEqual(failures, []);
  console.log(`Surface ${width}×${height} passed`);
  await ctx.close();
}

try {
  for (const [w, h] of sizes) await check(w, h);
} finally {
  await browser.close();
}
