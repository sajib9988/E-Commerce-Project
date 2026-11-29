import Image from "next/image";
import Link from "next/link";
import type { FeaturedProduct } from "@/service/product.service";
import { safeMediaUrl } from "@/lib/safe-url";

export default function HomeProducts({
  products,
}: {
  products: FeaturedProduct[];
}) {
  if (products.length === 0) return null;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6 px-4 py-14 md:px-8">
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">
          Featured Products
        </h2>
        <Link href="/products" className="text-sm font-medium underline underline-offset-4">
          View all
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {products.map((product) => {
          const mockup = product.apliiqDesigns?.find((design) => design.mockupUrl)?.mockupUrl;
          const rawImage = mockup || product.imageUrl || "";
          const imageUrl = safeMediaUrl(rawImage);
          const price = product.salePrice ?? product.regularPrice;
          const formattedPrice =
            price == null
              ? null
              : new Intl.NumberFormat("en-US", {
                  style: "currency",
                  currency: "USD",
                }).format(Number(price));

          return (
            <Link
              key={product.id}
              href={`/products/${encodeURIComponent(product.slug || product.id)}`}
              className="group min-w-0 space-y-3"
            >
              <div className="relative aspect-square overflow-hidden rounded-xl bg-muted">
                {imageUrl ? (
                  <Image
                    src={imageUrl}
                    alt={product.name}
                    fill
                    sizes="(max-width: 640px) 50vw, 25vw"
                    unoptimized
                    className="object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : null}
              </div>
              <div>
                <h3 className="line-clamp-2 text-sm font-medium group-hover:underline">
                  {product.name}
                </h3>
                {formattedPrice ? (
                  <p className="mt-1 text-sm text-muted-foreground">{formattedPrice}</p>
                ) : null}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
