// Exercise the actual line masks after reveal, including a second scroll and reversal.
import fs from 'node:fs';
import { chromium, firefox, webkit } from 'playwright';
import { authenticatePreviewContext, redactSecrets } from './lib/previewAuth.mjs';

const origin = process.env.BASE_URL || 'http://127.0.0.1:4173';
const label = (process.argv[2] || 'local').replace(/[^a-zA-Z0-9_-]/g, '');
const dir = 'reports/phase5/responsive/manifesto/' + label;
fs.mkdirSync(dir, { recursive: true });
const report = { origin: new URL(origin).origin, samples: [], failures: [] };
const persist = () => fs.writeFileSync(dir + '/motion.json', JSON.stringify(report, null, 2));

async function examine(browser, width, height) {
  const engine = browser.browserType().name();
  const id = [engine, width, height].join('-');
  const check = (condition, msg) => {
    if (!condition) report.failures.push(id + ' ' + msg);
  };
  const footage = engine === 'chromium' && (width === 390 || width === 1440);
  const viewport = { width, height };
  const context = await browser.newContext({
    viewport, hasTouch: width < 1100, reducedMotion: 'no-preference',
    recordVideo: footage ? { dir, size: viewport } : undefined,
  });
  const sample = { id, browser: browser.version(), readouts: [], stages: [] };
  report.samples.push(sample);
  let video;
  try {
    await authenticatePreviewContext(context, origin);
    const page = await context.newPage();
    video = page.video();
    page.on('pageerror', e => check(false, redactSecrets(e.message)));
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#manifesto h2', { state: 'attached' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const capture = name => page.screenshot({ path: dir + '/' + id + '-' + name + '.png' });
    const jump = (section, fraction) => page.evaluate(async ([name, f]) => {
      const target = document.getElementById(name);
      const offset = name === 'process-theatre' ? target.offsetHeight - innerHeight : -innerHeight;
      scrollTo(0, scrollY + target.getBoundingClientRect().top + f * offset);
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    }, [section, fraction]);

    await jump('manifesto', .53);
    await page.waitForFunction(() => [...document.querySelectorAll('.manifesto-line')]
      .every(line => +getComputedStyle(line).opacity === 1), null, { timeout: 10000 });
    await page.waitForTimeout(300);
    for (const position of [.53, .4, .25, .08, -.05, .25, .4]) {
      await jump('manifesto', position);
      const reading = await page.evaluate(() => {
        const heading = document.querySelector('#manifesto h2');
        return {
          section: document.querySelector('#manifesto').getBoundingClientRect().top,
          transform: getComputedStyle(heading).transform,
          lines: [...heading.querySelectorAll('.manifesto-line')].map(line => {
            const bounds = line.getBoundingClientRect();
            const style = getComputedStyle(line);
            let clipped = false;
            for (let p = line.parentElement; p && p.id !== 'manifesto'; p = p.parentElement) {
              const r = p.getBoundingClientRect();
              if (['clip', 'hidden'].includes(getComputedStyle(p).overflowY)) {
                clipped ||= r.top > bounds.top + 1 || r.bottom < bounds.bottom - 1;
              }
            }
            return {
              clipped, rows: Math.round(bounds.height / parseFloat(style.lineHeight)),
              opacity: +style.opacity, clip: style.clipPath,
              overflow: line.scrollWidth - line.clientWidth,
            };
          }),
        };
      });
      sample.readouts.push(reading);
      check(Math.abs(reading.section - height * position) <= 2, 'scroll missed ' + position);
      check(reading.lines.length === 4 && reading.lines.every(l =>
        !l.clipped && l.rows === 1 && l.overflow <= 1 && l.opacity === 1 &&
        (l.clip === 'none' || !/(?:\(| )[1-9]/.test(l.clip))), 'line cropped or wrapped at ' + position);
      if (position === .4 && sample.readouts.length === 2) await capture('exit');
    }
    check(new Set(sample.readouts.map(r => r.transform)).size >= 3, 'parallax inactive');
    await jump('approach', .1);
    await page.waitForTimeout(1100);
    if (footage) await capture('approach');
    for (const step of [0, 1, 2, 3, 4, 2, 0]) {
      await jump('process-theatre', (step + .5) / 5);
      await page.waitForTimeout(100);
      const stage = await page.evaluate(() => {
        const active = [...document.querySelectorAll('#process-theatre [aria-current="step"]')]
          .find(b => b.offsetWidth);
        const bounds = active.getBoundingClientRect();
        const rail = active.parentElement.getBoundingClientRect();
        const title = document.querySelector('.pt-landscape-title');
        const heading = title.getBoundingClientRect();
        const polisher = document.querySelector('[data-travelling-object]');
        const object = polisher.getBoundingClientRect();
        return {
          index: [...active.parentElement.children].indexOf(active),
          clipped: bounds.left < rail.left - 1 || bounds.right > rail.right + 1 ||
            bounds.top < -1 || bounds.bottom > innerHeight + 1,
          titleOverflow: title.scrollWidth - title.clientWidth,
          polisherLeft: object.left, opacity: +getComputedStyle(polisher).opacity,
          covered: [bounds, heading].some(r => object.left < r.right && object.right > r.left &&
            object.top < r.bottom && object.bottom > r.top),
        };
      });
      sample.stages.push(stage);
      check(stage.index === step && !stage.clipped && stage.titleOverflow <= 1 &&
        !stage.covered, 'process step ' + step + ' inaccessible');
      if (step === 3) {
        await page.waitForTimeout(650);
        await capture('transform');
      }
    }
    check(new Set(sample.stages.filter(s => s.opacity > .3).map(s => s.polisherLeft)).size >= 4,
      'polisher static or invisible');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(350);
    await jump('manifesto', .1);
    sample.reduced = await page.evaluate(() => ({
      lines: [...document.querySelectorAll('.manifesto-line')].every(l =>
        +getComputedStyle(l).opacity === 1 && getComputedStyle(l).clipPath === 'none'),
      polisher: !!document.querySelector('[data-travelling-object]'),
      transform: getComputedStyle(document.querySelector('#manifesto h2')).transform,
    }));
    check(sample.reduced.lines && !sample.reduced.polisher && sample.reduced.transform === 'none',
      'incomplete reduced motion recovery');
    if (width === 390) {
      await page.setViewportSize({ width: height, height: width });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.waitForTimeout(500);
      await jump('manifesto', .05);
      await page.waitForTimeout(1500);
      check(await page.locator('.manifesto-line').evaluateAll(lines =>
        lines.length === 4 && lines.every(l => +getComputedStyle(l).opacity === 1)), 'rotation recovery');
      await capture('rotated');
    }
  } catch (error) {
    check(false, redactSecrets(error.message));
  } finally {
    await context.close();
    if (video) fs.renameSync(await video.path(), dir + '/' + id + '.webm');
    persist();
    console.log(id, report.failures.filter(f => f.startsWith(id)));
  }
}

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  try {
    const sizes = engine === chromium
      ? [[390,844], [320,568], [844,390], [820,1180], [1024,768], [1440,900]]
      : [[390,844], [1440,900]];
    for (const [width,height] of sizes) await examine(browser, width, height);
  } finally {
    await browser.close();
  }
}
if (report.failures.length) process.exitCode = 1;
