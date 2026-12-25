import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

// Compile TypeScript heroEngine module into a temporary ESM file for Node test runner execution
const sourcePath = path.resolve(process.cwd(), 'src/sections/home/heroEngine.ts');
const compiled = esbuild.buildSync({
  entryPoints: [sourcePath],
  bundle: false,
  format: 'esm',
  target: 'es2020',
  write: false,
});

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmr-hero-unit-'));
const tempModulePath = path.join(tempDir, 'heroEngine.mjs');
fs.writeFileSync(tempModulePath, compiled.outputFiles[0].text, 'utf8');

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const engine = await import(`file://${tempModulePath.replace(/\\/g, '/')}`);

test('slow bodies and high first-byte latency use different transfer limits', () => {
  assert.equal(engine.transferLimit(false, false, true, 30, 450), 12);
  assert.equal(engine.transferLimit(false, true, true, 30, 450), 5);
  assert.equal(engine.transferLimit(false, false, true, 750, 150), 1);
  assert.equal(engine.transferLimit(true, false, true, 30, 450), 1);
  assert.equal(engine.transferLimit(false, false, false, 30, 450), 4);
});

test('clamp boundaries, fractional progress and exact endpoints', () => {
  assert.equal(engine.TOTAL_FRAMES, 960);
  assert.equal(engine.frameIndex(-1), 0);
  assert.equal(engine.frameIndex(0.5), 1);
  assert.equal(engine.frameIndex(1000), 959);
});

test('all 960 indices map to the correct master or independently framed portrait derivative', () => {
  for (let i = 0; i < 960; ++i) {
    const filename = '/frame-' + String(i + 1).padStart(4, '0') + '.webp';
    assert.equal(engine.getFrameUrl(i, false), '/hero-sequence' + filename);
    assert.equal(engine.getFrameUrl(i, true), '/hero-sequence-portrait-v1' + filename);
  }
});

test('queue always prioritizes target and predicts in direction, without duplicates or out of bounds samples', () => {
  for (const n of [0, 9, 391, 958, 959]) {
    for (const step of [-47, -1, 1, 24]) {
      const plan = engine.framePlan(n, step, 3);
      assert.equal(plan[0], n);
      assert.equal(plan.length, new Set(plan).size);
      assert.ok(plan.every(i => i >= 0 && i <= 959 && (i - n) * step >= 0));
    }
  }
});

test('late decodes do not reverse the car, overshoot the target, or replace an exact frame', () => {
  const pick = engine.nearestReady;
  assert.equal(pick([13, 15, 17], 12, 16), 15);
  assert.equal(pick([13, 15, 17], 16, 14), 15);
  assert.equal(pick([13, 15, 17], 15, 16), 15);
  assert.equal(pick([13, 15, 17], 16, 16), 16);
  assert.equal(pick([], -1, 27), -1);
  assert.equal(pick([1, 6, 28], -1, 6), 6);
});

test('decoded frames are bounded, idle paints deduplicated and all bitmaps released on teardown', async t => {
  const frames = [], raf = new Set(), draws = [];
  for (const [key, value] of Object.entries({
    navigator: { onLine: true, deviceMemory: 2 }, window: globalThis,
    fetch: async url => ({ ok: true, blob: async () => url }),
    createImageBitmap: async url => {
      const frame = { width: 900, height: 1600, url, close() { this.closed = true; } };
      frames.push(frame);
      return frame;
    },
    requestAnimationFrame: cb => { raf.add(cb); return cb; },
    cancelAnimationFrame: cb => raf.delete(cb),
  })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]);
  }
  const canvas = { style: {}, getContext: () => ({ drawImage: img => draws.push(img.url) }) };
  const seq = engine.createSequence(canvas, true);
  for (let i = 0; i < 45; i++) {
    seq.seek(i);
    await new Promise(resolve => setImmediate(resolve));
    for (const cb of raf) cb();
    raf.clear();
    assert.ok(seq.metrics().cachedBytes <= seq.metrics().maxCacheBytes);
    assert.equal(seq.metrics().displayedFrame, i);
  }
  seq.seek(44);
  assert.equal(raf.size, 0);
  assert.equal(draws.length, 45);
  assert.ok(frames.filter(f => !f.closed).length <= 8);
  seq.destroy();
  assert.ok(frames.every(f => f.closed));
  assert.equal(seq.metrics().inFlightRequestCount, 0);
});
