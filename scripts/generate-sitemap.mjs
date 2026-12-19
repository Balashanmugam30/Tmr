import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const seoCatalog = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/data/seoCatalog.json'), 'utf8')
);
const productsIndex = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/data/productsIndex.json'), 'utf8')
);

const SITE_URL = seoCatalog.siteUrl.replace(/\/+$/, '');
const LASTMOD = process.env.SITEMAP_LASTMOD || '2026-12-18';

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const entries = [];
for (const [route, cfg] of Object.entries(seoCatalog.routes)) {
  if (route === '/404' || cfg.isNoindex) continue;
  const loc = route === '/' ? `${SITE_URL}/` : `${SITE_URL}${route}`;
  entries.push({
    loc,
    lastmod: LASTMOD,
    changefreq: cfg.changefreq || 'monthly',
    priority: cfg.priority || '0.8',
  });
}

for (const product of productsIndex) {
  const route = product.detailRoute || `/products/${product.slug}`;
  entries.push({
    loc: `${SITE_URL}${route}`,
    lastmod: LASTMOD,
    changefreq: 'monthly',
    priority: '0.8',
  });
}

const xmlLines = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...entries.map(
    (entry) =>
      `  <url>\n` +
      `    <loc>${escapeXml(entry.loc)}</loc>\n` +
      `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>\n` +
      `    <changefreq>${escapeXml(entry.changefreq)}</changefreq>\n` +
      `    <priority>${escapeXml(entry.priority)}</priority>\n` +
      `  </url>`
  ),
  '</urlset>',
  '',
];

const outPath = path.join(ROOT, 'public/sitemap.xml');
fs.writeFileSync(outPath, xmlLines.join('\n'), 'utf8');
console.log(`Generated ${outPath} with ${entries.length} canonical URLs.`);
