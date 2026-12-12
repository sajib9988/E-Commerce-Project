import { getCollectionBySlug } from "@/service/collection.service";
import { ProductCard, type StorefrontProduct } from "@/components/storefront/product-card";

type CollectionResponse = { name: string; products?: Array<{ product?: StorefrontProduct | null }> };
type ApiError = { success: false; message: string };

function isApiError(value: unknown): value is ApiError {
  return typeof value === "object" && value !== null && "success" in value && value.success === false;
}

export async function PublicProductCollectionBlock({ slug, title, limit = 8 }: { slug: string; title?: string; limit?: number }) {
  if (!slug) return null;
  const result = await getCollectionBySlug(slug);
  if (!result || isApiError(result)) return null;
  const collection = result as CollectionResponse;
  const products = (collection.products ?? [])
    .map((entry) => entry.product)
    .filter((product): product is StorefrontProduct => Boolean(product?.id && product.name))
    .slice(0, Math.min(24, Math.max(1, limit)));
  if (products.length === 0) return null;
  return (
    <section className="mx-auto w-full max-w-7xl space-y-5">
      <h2 className="text-2xl font-semibold">{title?.trim() || collection.name}</h2>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {products.map((product) => <ProductCard key={product.id} product={product} />)}
      </div>
    </section>
  );
}
