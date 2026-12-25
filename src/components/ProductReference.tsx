import type { ProductSummary } from '@/utils/productLoader';

export function ProductReference({ product }: { product: Pick<ProductSummary, 'sku' | 'brand'> }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#151515] text-center uppercase">
      <span className="font-manrope text-xs font-bold tracking-widest text-[#D8D8D5]">{product.brand}</span>
      <span className="h-0.5 w-12 bg-tmr-orange" />
      <span className="font-intertight text-[clamp(1.3rem,3.4vw,3rem)] font-extrabold leading-tight text-white">
        {product.sku}
      </span>
    </div>
  );
}