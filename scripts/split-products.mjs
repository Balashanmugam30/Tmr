import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const REPO_ROOT = process.cwd();
const SRC_PRODUCTS = path.join(REPO_ROOT, 'src', 'data', 'products.ts');
const OUT_INDEX = path.join(REPO_ROOT, 'src', 'data', 'productsIndex.json');
const OUT_DETAILS_DIR = path.join(REPO_ROOT, 'src', 'data', 'products', 'details');

function main() {
  const tsCode = fs.readFileSync(SRC_PRODUCTS, 'utf8');
  const transpiled = esbuild.transformSync(tsCode, { loader: 'ts', format: 'cjs' });
  const mod = { exports: {} };
  vm.runInNewContext(transpiled.code, {
    module: mod,
    exports: mod.exports,
  });

  const products = mod.exports.productsData;
  if (!Array.isArray(products) || products.length === 0) {
    throw new Error('Failed to load productsData from src/data/products.ts');
  }

  fs.mkdirSync(OUT_DETAILS_DIR, { recursive: true });
  for (const old of fs.readdirSync(OUT_DETAILS_DIR)) {
    if (old.endsWith('.json')) {
      fs.unlinkSync(path.join(OUT_DETAILS_DIR, old));
    }
  }

  const indexList = products.map((p) => {
    fs.writeFileSync(
      path.join(OUT_DETAILS_DIR, `${p.slug}.json`),
      `${JSON.stringify(p, null, 2)}\n`
    );
    return {
      id: p.id,
      slug: p.slug,
      sku: p.sku,
      name: p.name,
      brand: p.brand,
      category: p.category,
      shortDescription: p.shortDescription,
      image: p.image,
      detailRoute: p.detailRoute,
      isVerified: p.isVerified,
      seoH1: p.seoH1,
    };
  });

  fs.writeFileSync(OUT_INDEX, `${JSON.stringify(indexList, null, 2)}\n`);
  console.log(
    `[split-products] Split ${products.length} products -> ${Math.round(fs.statSync(OUT_INDEX).size / 1024)} KB index + ${products.length} detail chunks`
  );
}

main();
