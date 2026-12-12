import Link from "next/link";
import type { FeaturedProduct } from "@/service/product.service";
import { ProductCard } from "@/components/storefront/product-card";

export default function HomeProducts({ products }: { products: FeaturedProduct[] }) {
  if (products.length === 0) return null;
  return (
    <section className="mx-auto w-full max-w-7xl space-y-6 px-4 py-14 md:px-8">
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">Featured Products</h2>
        <Link href="/products" className="text-sm font-medium underline underline-offset-4">View all</Link>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {products.map((product) => <ProductCard key={product.id} product={product} />)}
      </div>
    </section>
  );
}
