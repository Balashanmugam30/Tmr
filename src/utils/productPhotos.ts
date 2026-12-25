// These supplied files depict other products or unrelated objects. Keep the
// originals for reconciliation, but do not publish them as the named SKU.
const mismatches = new Set([
  '3m-perfect-it-1-step-finishing-material.jpg',
  '3m-scotchgard-ppf-pro.jpg',
  '3m-headlight-lens-restoration-kit-39008.jpg',
  '3m-flexible-foam-abrasive-disc-33540.jpg',
  '3m-precision-poly-masking-tape-06525.jpg',
  '3m-perfect-it-detail-cloth-06016.jpg',
  '3m-yellow-masking-tape-06654.jpg',
  '3m-high-power-brake-cleaner-08880.jpg',
  '3m-famous-finish-compound-51677.jpg',
  'wurth-auto-shampoo.jpg',
  'wurth-high-gloss-wax.jpg',
  'wurth-microfibre-polishing-cloth.jpg',
]);

export function hasProductPhoto(path: string) {
  return !!path && !mismatches.has(path.slice(path.lastIndexOf('/') + 1));
}