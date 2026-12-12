"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { safeMediaUrl } from "@/lib/safe-url";
import { useCartStore } from "@/providers/cart-store-provider";

type ProductCardVariant = {
  id: string;
  sku: string;
  regularPrice: string | number;
  salePrice?: string | number | null;
  stockQuantity: number;
  colorName?: string | null;
  size?: { label: string } | null;
};

export type StorefrontProduct = {
  id: string;
  slug?: string | null;
  name: string;
  imageUrl?: string | null;
  regularPrice?: string | number | null;
  salePrice?: string | number | null;
  stockQuantity?: number;
  category?: { name: string } | null;
  variants?: ProductCardVariant[];
  apliiqDesigns?: Array<{ mockupUrl?: string | null }>;
};

const money = (value: string | number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value));

export function ProductCard({ product }: { product: StorefrontProduct }) {
  const addItem = useCartStore((state) => state.addItem);
  const [expanded, setExpanded] = useState(false);
  const [variantId, setVariantId] = useState("");
  const [message, setMessage] = useState("");
  const variants = product.variants ?? [];
  const availableVariants = variants.filter((variant) => variant.stockQuantity > 0);
  const selected = availableVariants.find((variant) => variant.id === variantId);
  const price = selected?.salePrice ?? selected?.regularPrice ?? product.salePrice ?? product.regularPrice;
  const stock = selected?.stockQuantity ?? product.stockQuantity ?? 0;
  const mockup = product.apliiqDesigns?.find((design) => design.mockupUrl)?.mockupUrl;
  const imageUrl = safeMediaUrl(mockup || product.imageUrl || "");
  const href = `/products/${encodeURIComponent(product.slug || product.id)}`;

  function handleAdd() {
    if (variants.length > 0 && !selected) {
      setExpanded(true);
      setMessage("Choose an available size / color first.");
      return;
    }
    if (stock < 1 || price == null) {
      setMessage("This product is currently unavailable.");
      return;
    }
    addItem({
      productId: product.id,
      ...(selected ? {
        variantId: selected.id,
        variantLabel: [selected.size?.label, selected.colorName].filter(Boolean).join(" / "),
      } : {}),
      name: product.name,
      imageUrl: imageUrl || product.imageUrl || null,
      unitPrice: Number(price),
      quantity: 1,
    });
    setMessage("Added to cart.");
    setExpanded(false);
  }

  return (
    <article className="group min-w-0 overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <Link href={href} className="block">
        <div className="relative aspect-[4/5] overflow-hidden bg-stone-100">
          {imageUrl ? (
            <Image src={imageUrl} alt={product.name} fill sizes="(max-width:640px) 50vw,25vw" className="object-cover transition duration-300 group-hover:scale-[1.03]" unoptimized />
          ) : <div className="grid h-full place-items-center text-sm text-stone-400">No image</div>}
        </div>
      </Link>
      <div className="space-y-2 p-3 sm:p-4">
        {product.category?.name && <p className="text-xs text-stone-500">{product.category.name}</p>}
        <Link href={href} className="block line-clamp-2 text-sm font-semibold text-stone-900 hover:underline">{product.name}</Link>
        <div className="flex items-center gap-2 text-sm font-semibold text-stone-950">
          {price != null ? money(price) : "Price unavailable"}
          {selected?.salePrice != null && <span className="font-normal text-stone-400 line-through">{money(selected.regularPrice)}</span>}
          {!selected && product.salePrice != null && product.regularPrice != null && <span className="font-normal text-stone-400 line-through">{money(product.regularPrice)}</span>}
        </div>
        {expanded && variants.length > 0 && (
          <label className="block space-y-1 text-xs font-medium text-stone-700">
            Choose size / color
            <select value={variantId} onChange={(event) => { setVariantId(event.target.value); setMessage(""); }} className="h-10 w-full rounded-lg border border-stone-300 bg-white px-2 text-sm">
              <option value="">Select an option</option>
              {variants.map((variant) => (
                <option key={variant.id} value={variant.id} disabled={variant.stockQuantity < 1}>
                  {[variant.size?.label, variant.colorName].filter(Boolean).join(" / ") || variant.sku}
                  {variant.stockQuantity < 1 ? " — Out of stock" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={variants.length > 0 && !expanded ? () => setExpanded(true) : handleAdd}
          disabled={variants.length > 0 ? availableVariants.length === 0 : (stock < 1 || price == null)}
          className="h-10 w-full rounded-full bg-stone-950 px-3 text-xs font-semibold text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:bg-stone-300">
          Add to cart
        </button>
        {message && <p role="status" className="text-xs text-stone-600">{message}</p>}
      </div>
    </article>
  );
}
