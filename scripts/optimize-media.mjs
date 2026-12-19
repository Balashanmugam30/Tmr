import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const REPO_ROOT = process.cwd();
const HERO_MANIFEST_PATH = path.join(REPO_ROOT, 'src', 'data', 'heroMediaManifest.json');
const MEDIA_MANIFEST_PATH = path.join(REPO_ROOT, 'src', 'data', 'mediaManifest.json');
const INVENTORY_PATH = path.join(REPO_ROOT, 'reports', 'phase2', 'asset-inventory.json');

const IMAGE_SKIP_PATHS = new Set([
  '/apple-touch-icon.png',
  '/favicon-32x32.png',
  '/favicon-16x16.png',
  '/favicon.png',
  '/images/tmr-ai-car-care-logo.png',
]);

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function sha8File(filePath) {
  return sha256File(filePath).slice(0, 8);
}

function slugFromPublicPath(publicPath) {
  return publicPath
    .replace(/^\/+/, '')
    .replace(/^images\//, '')
    .replace(/^videos\//, '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9/_-]+/g, '-')
    .replace(/\/+/g, '__');
}

function getImageJobProfile(url) {
  if (url.includes('tmr-ai-car-care-logo-')) {
    return { widths: [180, 360], avifQuality: 68, webpQuality: 86 };
  }
  if (url.includes('/founder-')) {
    return { widths: [360, 640], avifQuality: 60, webpQuality: 80 };
  }
  if (url.startsWith('/images/products/')) {
    return { widths: [320, 640], avifQuality: 66, webpQuality: 84 };
  }
  if (url.startsWith('/images/gallery/')) {
    return { widths: [480, 768, 1200], avifQuality: 58, webpQuality: 78 };
  }
  if (url.includes('polisher-object')) {
    return { widths: [360, 640, 960], avifQuality: 64, webpQuality: 82 };
  }
  return { widths: [480, 768, 1200, 1600], avifQuality: 58, webpQuality: 78 };
}

function readExistingMediaManifest() {
  if (!fs.existsSync(MEDIA_MANIFEST_PATH)) {
    return { images: {}, videos: {} };
  }
  try {
    return JSON.parse(fs.readFileSync(MEDIA_MANIFEST_PATH, 'utf8'));
  } catch {
    return { images: {}, videos: {} };
  }
}

function allOutputsExist(urls) {
  return urls.every((u) => {
    if (!u) return false;
    const fp = path.join(REPO_ROOT, 'public', ...u.replace(/^\//, '').split('/'));
    return fs.existsSync(fp);
  });
}

function runHeroOptimization() {
  const stdout = execFileSync(
    'python',
    [path.join(REPO_ROOT, 'scripts', 'lib', 'media-worker.py'), '--hero', REPO_ROOT],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  const manifest = JSON.parse(stdout);
  fs.mkdirSync(path.dirname(HERO_MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(HERO_MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('[optimize-media] Hero assets:', {
    mobileAvifKB: Number((manifest.posters['poster-mobile-720'].avifBytes / 1024).toFixed(1)),
    desktop1440AvifKB: Number((manifest.posters['poster-desktop-1440'].avifBytes / 1024).toFixed(1)),
    bootstrapAtlasKB: Number((manifest.bootstrapAtlas.bytes / 1024).toFixed(1)),
  });
}

function optimizeAllImages(existing, force) {
  const inventory = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8'));
  const targetImages = inventory.allImages.filter(
    (img) => !IMAGE_SKIP_PATHS.has(img.url) && (img.refs.length > 0 || !img.url.startsWith('/images/about/1.'))
  );

  const jobs = [];
  const nextImages = {};

  for (const img of targetImages) {
    const publicPath = img.url;
    const srcDisk = path.join(REPO_ROOT, 'public', ...publicPath.replace(/^\//, '').split('/'));
    if (!fs.existsSync(srcDisk)) {
      throw new Error(`Missing source image on disk: ${srcDisk}`);
    }
    const sourceSha256 = sha256File(srcDisk);
    const cached = existing.images?.[publicPath];
    if (
      !force &&
      cached &&
      cached.sourceSha256 === sourceSha256 &&
      allOutputsExist([
        cached.fallback,
        ...(cached.avif || []).map((a) => a.url),
        ...(cached.webp || []).map((w) => w.url),
      ])
    ) {
      nextImages[publicPath] = cached;
      continue;
    }

    const prof = getImageJobProfile(publicPath);
    const slug = slugFromPublicPath(publicPath);
    const outDir = path.join(REPO_ROOT, 'public', 'opt', 'images', slug);
    if (fs.existsSync(outDir)) {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
    jobs.push({
      publicPath,
      sourcePath: publicPath,
      slug,
      sourceSha256,
      ...prof,
    });
  }

  if (jobs.length > 0) {
    console.log(`[optimize-media] Encoding ${jobs.length} image(s) via Python PIL...`);
    const specFile = path.join(os.tmpdir(), `tmr-image-jobs-${Date.now()}.json`);
    fs.writeFileSync(specFile, JSON.stringify(jobs));
    try {
      const stdout = execFileSync(
        'python',
        [path.join(REPO_ROOT, 'scripts', 'lib', 'media-worker.py'), '--images', REPO_ROOT, specFile],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
      );
      const encoded = JSON.parse(stdout);
      Object.assign(nextImages, encoded);
    } finally {
      fs.rmSync(specFile, { force: true });
    }
  } else {
    console.log('[optimize-media] All non-hero images up to date.');
  }

  return nextImages;
}

function transcodeVideoVariant(srcDisk, outTemp, { maxWidth, maxHeight, crf, maxrate, fpsCap }) {
  // Always keep even dimensions for yuv420p compatibility and clamp without upscaling
  const scaleFilter =
    `scale='min(${maxWidth},iw)':'min(${maxHeight},ih)':force_original_aspect_ratio=decrease,` +
    `scale=trunc(iw/2)*2:trunc(ih/2)*2`;
  const args = [
    '-y',
    '-i',
    srcDisk,
    '-an',
    '-vf',
    scaleFilter,
    ...(fpsCap ? ['-r', String(fpsCap)] : []),
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-profile:v',
    'high',
    '-level',
    '4.1',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    String(crf),
    '-maxrate',
    maxrate,
    '-bufsize',
    `${parseInt(maxrate, 10) * 2}k`,
    '-movflags',
    '+faststart',
    outTemp,
  ];
  execFileSync('ffmpeg', args, { stdio: 'pipe' });
}

function extractVideoPoster(srcDisk, slug) {
  const tmpPng = path.join(os.tmpdir(), `tmr-vposter-${slug}.png`);
  try {
    execFileSync(
      'ffmpeg',
      ['-y', '-ss', '0.4', '-i', srcDisk, '-frames:v', '1', '-q:v', '2', tmpPng],
      { stdio: 'pipe' }
    );
    const outDir = path.join(REPO_ROOT, 'public', 'opt', 'videos', slug);
    fs.mkdirSync(outDir, { recursive: true });
    const posterScript = `
import hashlib, io, json, os, sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
w, h = im.size
out = {}
for fmt, ext, q in [("AVIF", "avif", 56), ("WEBP", "webp", 78)]:
    b = io.BytesIO()
    if fmt == "AVIF":
        im.save(b, "AVIF", quality=q, speed=4)
    else:
        im.save(b, "WEBP", quality=q, method=6)
    data = b.getvalue()
    sha = hashlib.sha256(data).hexdigest()[:8]
    fn = f"poster.{sha}.{ext}"
    with open(os.path.join(sys.argv[2], fn), "wb") as f:
        f.write(data)
    out[ext] = {"filename": fn, "bytes": len(data), "w": w, "h": h}
print(json.dumps(out))
`;
    const meta = JSON.parse(
      execFileSync('python', ['-c', posterScript, tmpPng, outDir], { encoding: 'utf8' })
    );
    return meta;
  } finally {
    fs.rmSync(tmpPng, { force: true });
  }
}

function optimizeAllVideos(existing, force) {
  const inventory = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8'));
  const nextVideos = {};

  for (const vid of inventory.videos) {
    const publicPath = vid.url;
    const srcDisk = path.join(REPO_ROOT, 'public', ...publicPath.replace(/^\//, '').split('/'));
    if (!fs.existsSync(srcDisk)) {
      throw new Error(`Missing source video on disk: ${srcDisk}`);
    }
    const sourceSha256 = sha256File(srcDisk);
    const cached = existing.videos?.[publicPath];
    if (
      !force &&
      cached &&
      cached.sourceSha256 === sourceSha256 &&
      allOutputsExist([
        cached.desktop?.url,
        cached.mobile?.url,
        cached.poster?.avif,
        cached.poster?.webp,
      ])
    ) {
      nextVideos[publicPath] = cached;
      continue;
    }

    const slug = slugFromPublicPath(publicPath);
    const outDir = path.join(REPO_ROOT, 'public', 'opt', 'videos', slug);
    if (fs.existsSync(outDir)) {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
    fs.mkdirSync(outDir, { recursive: true });

    console.log(`[optimize-media] Transcoding video ${publicPath} (${vid.w}x${vid.h}, ${vid.mb} MB)...`);
    const isPortrait = vid.h > vid.w;
    const deskSpec = isPortrait
      ? { maxWidth: 1080, maxHeight: 1920, crf: 24, maxrate: '1500k', fpsCap: 30 }
      : { maxWidth: 1920, maxHeight: 1080, crf: 23, maxrate: '2200k', fpsCap: 30 };
    const mobSpec = isPortrait
      ? { maxWidth: 540, maxHeight: 960, crf: 25, maxrate: '800k', fpsCap: 30 }
      : { maxWidth: 960, maxHeight: 540, crf: 25, maxrate: '850k', fpsCap: 30 };

    const tmpDesk = path.join(os.tmpdir(), `tmr-vid-desk-${slug}.mp4`);
    const tmpMob = path.join(os.tmpdir(), `tmr-vid-mob-${slug}.mp4`);
    try {
      transcodeVideoVariant(srcDisk, tmpDesk, deskSpec);
      transcodeVideoVariant(srcDisk, tmpMob, mobSpec);
      const deskHash = sha8File(tmpDesk);
      const mobHash = sha8File(tmpMob);
      const deskFile = `desktop.${deskHash}.mp4`;
      const mobFile = `mobile.${mobHash}.mp4`;
      fs.copyFileSync(tmpDesk, path.join(outDir, deskFile));
      fs.copyFileSync(tmpMob, path.join(outDir, mobFile));

      const posterMeta = extractVideoPoster(path.join(outDir, deskFile), slug);
      nextVideos[publicPath] = {
        sourceSha256,
        originalBytes: fs.statSync(srcDisk).size,
        width: vid.w,
        height: vid.h,
        desktop: {
          url: `/opt/videos/${slug}/${deskFile}`,
          bytes: fs.statSync(path.join(outDir, deskFile)).size,
        },
        mobile: {
          url: `/opt/videos/${slug}/${mobFile}`,
          bytes: fs.statSync(path.join(outDir, mobFile)).size,
        },
        poster: {
          avif: `/opt/videos/${slug}/${posterMeta.avif.filename}`,
          webp: `/opt/videos/${slug}/${posterMeta.webp.filename}`,
          width: posterMeta.avif.w,
          height: posterMeta.avif.h,
        },
      };
    } finally {
      fs.rmSync(tmpDesk, { force: true });
      fs.rmSync(tmpMob, { force: true });
    }
  }

  return nextVideos;
}

function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const heroOnly = args.includes('--hero-only');
  runHeroOptimization();
  if (heroOnly) return;

  const existing = readExistingMediaManifest();
  const images = optimizeAllImages(existing, force);
  const videos = optimizeAllVideos(existing, force);
  const mediaManifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    images,
    videos,
  };
  fs.writeFileSync(MEDIA_MANIFEST_PATH, `${JSON.stringify(mediaManifest, null, 2)}\n`);

  const compactImage = (entry) => ({
    width: entry.width,
    height: entry.height,
    fallback: entry.fallback,
    avif: entry.avif.map((v) => ({ url: v.url, w: v.w })),
    webp: entry.webp.map((v) => ({ url: v.url, w: v.w })),
  });
  const compactVideo = (entry) => ({
    desktop: entry.desktop.url,
    mobile: entry.mobile.url,
    posterAvif: entry.poster.avif,
    posterWebp: entry.poster.webp,
    posterWidth: entry.poster.width,
    posterHeight: entry.poster.height,
  });

  const logoImgs = {};
  const productImgs = {};
  const galleryImgs = {};
  const coreImgs = {};

  const HOME_GALLERY_SET = new Set([
    '/images/gallery/gallery-tmr-vehicle-before.jpg',
    '/images/gallery/gallery-tmr-vehicle-after.jpg',
    '/images/gallery/gallery-before.jpg',
    '/images/gallery/gallery-after.jpg',
    '/images/gallery/studio/tmr-ai-car-care-facility-overview.jpg',
    '/images/gallery/workshop/tmr-ai-car-care-workshop-innova-xuv700-bay.jpg',
    '/images/gallery/team/tmr-ai-car-care-technician-door-jamb-cleaning.png',
    '/images/gallery/workshop/tmr-ai-car-care-wash-bay-ramp.jpg',
    '/images/gallery/team/tmr-ai-car-care-full-detailing-team.png',
  ]);

  for (const [k, v] of Object.entries(images)) {
    const cv = compactImage(v);
    if (k.includes('tmr-ai-car-care-logo-')) {
      logoImgs[k] = cv;
    } else if (k.startsWith('/images/products/')) {
      productImgs[k] = cv;
    } else if (k.startsWith('/images/gallery/')) {
      galleryImgs[k] = cv;
      if (HOME_GALLERY_SET.has(k)) {
        coreImgs[k] = cv;
      }
    } else {
      coreImgs[k] = cv;
    }
  }
  const coreVids = {};
  const productVids = {};
  for (const [k, v] of Object.entries(videos)) {
    const cv = compactVideo(v);
    if (k.startsWith('/videos/products/')) productVids[k] = cv;
    else coreVids[k] = cv;
  }

  fs.writeFileSync(
    path.join(REPO_ROOT, 'src', 'data', 'logoManifest.json'),
    `${JSON.stringify({ images: logoImgs, videos: {} })}\n`
  );
  fs.writeFileSync(
    path.join(REPO_ROOT, 'src', 'data', 'mediaCoreManifest.json'),
    `${JSON.stringify({ images: coreImgs, videos: coreVids })}\n`
  );
  fs.writeFileSync(
    path.join(REPO_ROOT, 'src', 'data', 'productMediaManifest.json'),
    `${JSON.stringify({ images: productImgs, videos: productVids })}\n`
  );
  fs.writeFileSync(
    path.join(REPO_ROOT, 'src', 'data', 'galleryMediaManifest.json'),
    `${JSON.stringify({ images: galleryImgs, videos: {} })}\n`
  );

  const imgOrig = Object.values(images).reduce((s, e) => s + e.originalBytes, 0);
  const imgBestAvifMax = Object.values(images).reduce(
    (s, e) => s + (e.avif?.[e.avif.length - 1]?.bytes || 0),
    0
  );
  const vidOrig = Object.values(videos).reduce((s, e) => s + e.originalBytes, 0);
  const vidDesk = Object.values(videos).reduce((s, e) => s + e.desktop.bytes, 0);
  const vidMob = Object.values(videos).reduce((s, e) => s + e.mobile.bytes, 0);

  console.log('[optimize-media] Summary:', {
    imagesEncoded: Object.keys(images).length,
    imagesOriginalMiB: Number((imgOrig / 1048576).toFixed(2)),
    imagesMaxAvifMiB: Number((imgBestAvifMax / 1048576).toFixed(2)),
    videosEncoded: Object.keys(videos).length,
    videosOriginalMiB: Number((vidOrig / 1048576).toFixed(2)),
    videosDesktopMiB: Number((vidDesk / 1048576).toFixed(2)),
    videosMobileMiB: Number((vidMob / 1048576).toFixed(2)),
  });
}

main();
