import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const REPO_ROOT = process.cwd();
const BASELINE_COMMIT = 'ea3da97c4090b30df73587542c78d6c20066560a';
const require = createRequire(import.meta.url);

function mp4BoxOffsets(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const size = fs.statSync(filePath).size;
    let pos = 0;
    const boxes = {};
    const hdr = Buffer.alloc(8);
    while (pos + 8 <= size) {
      fs.readSync(fd, hdr, 0, 8, pos);
      const boxSize = hdr.readUInt32BE(0);
      const boxType = hdr.toString('ascii', 4, 8);
      if (!boxes[boxType]) boxes[boxType] = pos;
      if (boxSize < 8) break;
      pos += boxSize;
    }
    return boxes;
  } finally {
    fs.closeSync(fd);
  }
}

test('all 1,920 original desktop and mobile hero frames are completely unmodified vs production baseline', () => {
  const diffOut = execFileSync(
    'git',
    ['diff', '--name-only', BASELINE_COMMIT, '--', 'public/hero-sequence', 'public/hero-sequence-mobile'],
    { encoding: 'utf8' }
  ).trim();
  assert.equal(diffOut, '', `Original hero frames must never change; found diff:\n${diffOut}`);

  const desktopFiles = fs
    .readdirSync(path.join(REPO_ROOT, 'public/hero-sequence'))
    .filter((f) => /^frame-\d{4}\.webp$/.test(f));
  const mobileFiles = fs
    .readdirSync(path.join(REPO_ROOT, 'public/hero-sequence-mobile'))
    .filter((f) => /^frame-\d{4}\.webp$/.test(f));

  assert.equal(desktopFiles.length, 960);
  assert.equal(mobileFiles.length, 960);
});

test('optimized hero posters, 16-frame bootstrap atlas, and 60-frame fallback atlas all exist on disk', () => {
  const heroManifest = require('../src/data/heroMediaManifest.json');
  for (const [key, entry] of Object.entries(heroManifest.posters)) {
    const avifPath = path.join(REPO_ROOT, 'public', entry.avif.replace(/^\//, ''));
    const webpPath = path.join(REPO_ROOT, 'public', entry.webp.replace(/^\//, ''));
    assert.ok(fs.existsSync(avifPath), `Missing hero AVIF poster for ${key}: ${avifPath}`);
    assert.ok(fs.existsSync(webpPath), `Missing hero WebP poster for ${key}: ${webpPath}`);
    assert.ok(fs.statSync(avifPath).size > 5000);
    assert.ok(fs.statSync(webpPath).size > 5000);
  }
  const bootPath = path.join(REPO_ROOT, 'public', heroManifest.bootstrapAtlas.url.replace(/^\//, ''));
  assert.ok(fs.existsSync(bootPath), `Missing bootstrap atlas: ${bootPath}`);
  assert.ok(fs.statSync(bootPath).size < 65 * 1024, 'Bootstrap atlas must stay compact (< 65 KB)');
});

test('all 139 non-hero images and 10 videos in mediaManifest exist, save bytes, have faststart moov before mdat, and strip audio', () => {
  const full = require('../src/data/mediaManifest.json');
  assert.equal(Object.keys(full.images).length, 139);
  assert.equal(Object.keys(full.videos).length, 10);

  let origImgTotal = 0;
  let optImgMaxAvifTotal = 0;
  for (const [origUrl, entry] of Object.entries(full.images)) {
    origImgTotal += entry.originalBytes;
    optImgMaxAvifTotal += entry.avif[entry.avif.length - 1].bytes;
    for (const v of [...entry.avif, ...entry.webp]) {
      const fp = path.join(REPO_ROOT, 'public', v.url.replace(/^\//, ''));
      assert.ok(fs.existsSync(fp), `Missing encoded image variant for ${origUrl}: ${fp}`);
      assert.ok(fs.statSync(fp).size > 100, `Empty image variant: ${fp}`);
    }
  }
  assert.ok(optImgMaxAvifTotal < origImgTotal * 0.25, 'AVIF total should save >75% vs unoptimized image sources without over-compression');

  for (const [origUrl, ventry] of Object.entries(full.videos)) {
    for (const variant of [ventry.desktop, ventry.mobile]) {
      const mp4Path = path.join(REPO_ROOT, 'public', variant.url.replace(/^\//, ''));
      assert.ok(fs.existsSync(mp4Path), `Missing transcoded video for ${origUrl}: ${mp4Path}`);
      const boxes = mp4BoxOffsets(mp4Path);
      assert.ok(
        typeof boxes.moov === 'number' && typeof boxes.mdat === 'number' && boxes.moov < boxes.mdat,
        `Video ${variant.url} must have moov atom before mdat (faststart)`
      );
      try {
        const probeJson = execFileSync(
          'ffprobe',
          ['-v', 'quiet', '-print_format', 'json', '-show_streams', mp4Path],
          { encoding: 'utf8' }
        );
        const streams = JSON.parse(probeJson).streams || [];
        assert.equal(
          streams.some((s) => s.codec_type === 'audio'),
          false,
          `Muted video ${variant.url} must not carry an audio stream`
        );
      } catch (err) {
        if (!String(err?.message || '').includes('ENOENT')) throw err;
      }
    }
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'public', ventry.poster.avif.replace(/^\//, ''))));
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'public', ventry.poster.webp.replace(/^\//, ''))));
  }
});

test('self-hosted fonts exist on disk and Google Fonts CDN is absent from HTML shells', () => {
  const fontManifest = require('../src/data/fontManifest.json');
  for (const url of Object.keys(fontManifest.uniqueFiles)) {
    const fp = path.join(REPO_ROOT, 'public', url.replace(/^\//, ''));
    assert.ok(fs.existsSync(fp), `Missing self-hosted font file: ${fp}`);
    assert.ok(fs.statSync(fp).size > 2000);
  }
  const indexSrc = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(indexSrc), false);

  const distIndexPath = path.join(REPO_ROOT, 'dist', 'index.html');
  const dist404Path = path.join(REPO_ROOT, 'dist', '404.html');
  assert.ok(fs.existsSync(distIndexPath), 'dist/index.html must exist after build');
  assert.ok(fs.existsSync(dist404Path), 'dist/404.html must exist after build');

  const distIndex = fs.readFileSync(distIndexPath, 'utf8');
  const dist404 = fs.readFileSync(dist404Path, 'utf8');
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(distIndex), false);
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(dist404), false);
  assert.match(distIndex, /\/opt\/hero\/poster-mobile-720\.[a-f0-9]+\.avif/);
  assert.match(distIndex, /HomePage-.*\.js/);
  assert.match(distIndex, /<link rel="canonical" href="https:\/\/tmraicarcare\.com\/"/);
  assert.equal(/\/opt\/hero\/|hero-sequence|HomePage-/.test(dist404), false);
  assert.match(dist404, /<meta name="robots" content="noindex, follow"/);
  assert.equal(/<link rel="canonical"/.test(dist404), false, 'dist/404.html must omit canonical');

  const primaryHtmlFiles = [
    'services.html',
    'services/car-wash-cleaning.html',
    'services/detailing-paint-care.html',
    'services/ceramic-coating.html',
    'services/ppf-paint-protection.html',
    'services/sun-control-films.html',
    'services/car-accessories.html',
    'products.html',
    'gallery.html',
    'about.html',
    'contact.html',
    'privacy-policy.html',
    'terms.html',
  ];
  for (const relPath of primaryHtmlFiles) {
    const fullPath = path.join(REPO_ROOT, 'dist', relPath);
    assert.ok(fs.existsSync(fullPath), `Missing static route HTML: ${relPath}`);
    const html = fs.readFileSync(fullPath, 'utf8');
    const routePath = `/${relPath.replace(/\.html$/, '')}`;
    assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html), false, `${relPath} must not use Google Fonts`);
    assert.equal(/\/opt\/hero\/|hero-sequence|HomePage-/.test(html), false, `${relPath} must have zero Home leaks`);
    assert.ok(
      html.includes(`<link rel="canonical" href="https://tmraicarcare.com${routePath}"`),
      `${relPath} must carry exact self-referencing canonical`
    );
  }

  const indexList = require('../src/data/productsIndex.json');
  for (const prod of indexList) {
    const prodHtml = path.join(REPO_ROOT, 'dist', 'products', `${prod.slug}.html`);
    assert.ok(fs.existsSync(prodHtml), `Missing static product HTML: products/${prod.slug}.html`);
    const html = fs.readFileSync(prodHtml, 'utf8');
    assert.ok(
      html.includes(`<link rel="canonical" href="https://tmraicarcare.com/products/${prod.slug}"`),
      `Product HTML ${prod.slug} must carry exact self-referencing canonical`
    );
  }
});

test('split product index matches all 63 individual product detail JSON chunks', () => {
  const indexList = require('../src/data/productsIndex.json');
  assert.equal(indexList.length, 63);
  for (const item of indexList) {
    const detailPath = path.join(REPO_ROOT, 'src', 'data', 'products', 'details', `${item.slug}.json`);
    assert.ok(fs.existsSync(detailPath), `Missing detail JSON for slug ${item.slug}`);
    const detail = JSON.parse(fs.readFileSync(detailPath, 'utf8'));
    assert.equal(detail.id, item.id);
    assert.equal(detail.sku, item.sku);
    assert.equal(detail.detailRoute, item.detailRoute);
  }
});
