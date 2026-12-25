import assert from 'node:assert/strict';

// Inject before navigation. This checks browser inputs, independent of application state.
export function observeHero() {
  const original = CanvasRenderingContext2D.prototype.drawImage;
  window.heroSources = [];
  CanvasRenderingContext2D.prototype.drawImage = function (media, ...args) {
    const result = original.call(this, media, ...args);
    if (this.canvas.closest('section')?.querySelector('h1')) {
      const w = media.naturalWidth || media.width;
      const h = media.naturalHeight || media.height;
      window.heroSources.push({ w, h, crop: args.length === 8, cw: this.canvas.width, ch: this.canvas.height });
    }
    return result;
  };
}

export async function checkHeroSources(page, reduced = false) {
  if (!reduced) await page.waitForFunction(() => window.heroSources.length > 0, undefined, {timeout: 6000});
  const { draws, requests, portrait } = await page.evaluate(() => ({
    draws: window.heroSources,
    requests: performance.getEntriesByType('resource').filter(e => /atlas|hero-sequence-mobile/.test(e.name)).length,
    portrait: matchMedia('(max-aspect-ratio: 4/5)').matches,
  }));
  assert.equal(requests, 0, 'No obsolete network tiers');
  if (!reduced) assert.ok(draws.length, 'No canvas draws observed');
  else assert.equal(draws.length, 0, 'Reduced motion should use only the poster');
  const invalid = draws.filter(d => d.crop || d.w !== d.cw || d.h !== d.ch ||
    (portrait ? d.w !== 900 || d.h !== 1600 : d.w !== 1920 || d.h !== 1080));
  assert.deepEqual(invalid, [], 'Every draw must be a complete, native resolution frame');
  return { count: draws.length, invalid: invalid.length };
}