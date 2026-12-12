"use server";

import { apiRequest } from "@/lib/api/server-request";

import { revalidatePath } from "next/cache";


const PRODUCT_ENDPOINT = "/products";

type ApiError = {
  success: false;
  message: string;
  statusCode?: number;
};

type ProductQuery = {
  page?: number;
  limit?: number;
  search?: string;
  collection?: string;
  categoryId?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  minPrice?: number;
  maxPrice?: number;
};

type AdminProductQuery = {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  isActive?: boolean;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
};

const isApiError = (value: unknown): value is ApiError => {
  return (
    typeof value === "object" &&
    value !== null &&
    "success" in value &&
    value.success === false
  );
};

const buildQuery = (params: object) => {
  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") {
      query.set(key, String(value));
    }
  });

  return query.toString() ? `?${query.toString()}` : "";
};

const request = async <T>(
  endpoint: string,
  options: RequestInit = {},
  authenticated = true,
): Promise<T | ApiError> => {
  return apiRequest<T>(endpoint, options, { authenticated, context: "Product request" });
};

const revalidateProductPages = () => {
  revalidatePath("/admin/products");
  revalidatePath("/admin/variants");
};

export const getProducts = async (params: ProductQuery = {}) => {
  return request(
    `${PRODUCT_ENDPOINT}${buildQuery(params)}`,
    { next: { revalidate: 60 } },
    false,
  );
};

export const getProductById = async (id: string) => {
  return request(
    `${PRODUCT_ENDPOINT}/${encodeURIComponent(id)}`,
    { next: { revalidate: 60 } },
    false,
  );
};

export const getAdminProducts = async (params: AdminProductQuery = {}) => {
  return request(`${PRODUCT_ENDPOINT}/admin/list${buildQuery(params)}`);
};

export const getAdminProductById = async (id: string) => {
  return request(`${PRODUCT_ENDPOINT}/admin/${encodeURIComponent(id)}`);
};

export const createProduct = async (formData: FormData) => {
  const result = await request(PRODUCT_ENDPOINT, {
    method: "POST",
    body: formData,
  });

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const updateProduct = async (id: string, formData: FormData) => {
  const result = await request(
    `${PRODUCT_ENDPOINT}/${encodeURIComponent(id)}`,
    { method: "PATCH", body: formData },
  );

  if (!isApiError(result)) {
    revalidateProductPages();
    revalidatePath(`/products/${id}`);
  }

  return result;
};

export const deleteProduct = async (id: string) => {
  const result = await request(
    `${PRODUCT_ENDPOINT}/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const getProductVariants = async (productId: string) => {
  return request(
    `${PRODUCT_ENDPOINT}/${encodeURIComponent(productId)}/variants`,
    { next: { revalidate: 60 } },
    false,
  );
};

export const getAdminProductVariants = async (productId: string) => {
  return request(
    `${PRODUCT_ENDPOINT}/${encodeURIComponent(productId)}/variants/admin`,
  );
};

export const createProductVariant = async (data: {
  productId: string;
  sizeId: string;
  sku: string;
  regularPrice: number;
  salePrice?: number | null;
  stockQuantity?: number;
  apliiqVariantSku?: string | null;
  colorName?: string | null;
  colorHex?: string | null;
  apliiqColorId?: string | null;
  isActive?: boolean;
}) => {
  const result = await request(`${PRODUCT_ENDPOINT}/variants`, {
    method: "POST",
    body: JSON.stringify(data),
  });

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const updateProductVariant = async (
  id: string,
  data: Record<string, unknown>,
) => {
  const result = await request(
    `${PRODUCT_ENDPOINT}/variants/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(data) },
  );

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const archiveProductVariant = async (id: string) => {
  const result = await request(
    `${PRODUCT_ENDPOINT}/variants/${encodeURIComponent(id)}/archive`,
    { method: "PATCH" },
  );

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const getSizeTemplates = async (includeInactive = false) => {
  return request(
    `/size-templates${includeInactive ? "?includeInactive=true" : ""}`,
    { next: { revalidate: 60 } },
    false,
  );
};

export const createSizeTemplate = async (data: {
  name: string;
  slug: string;
  description?: string;
  sizes: Array<{ label: string; sortOrder?: number }>;
  isActive?: boolean;
}) => {
  const result = await request("/size-templates", {
    method: "POST",
    body: JSON.stringify(data),
  });

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const updateSizeTemplate = async (
  id: string,
  data: Record<string, unknown>,
) => {
  const result = await request(
    `/size-templates/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(data) },
  );

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const addTemplateSize = async (
  id: string,
  data: { label: string; sortOrder?: number },
) => {
  const result = await request(
    `/size-templates/${encodeURIComponent(id)}/sizes`,
    { method: "POST", body: JSON.stringify(data) },
  );

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};

export const archiveTemplateSize = async (id: string, sizeId: string) => {
  const result = await request(
    `/size-templates/${encodeURIComponent(id)}/sizes/${encodeURIComponent(sizeId)}/archive`,
    { method: "PATCH" },
  );

  if (!isApiError(result)) {
    revalidateProductPages();
  }

  return result;
};


export type FeaturedProduct = {
  id: string;
  slug?: string | null;
  name: string;
  imageUrl?: string | null;
  regularPrice?: string | number | null;
  salePrice?: string | number | null;
  apliiqDesigns?: Array<{ mockupUrl?: string | null }>;
  stockQuantity?: number;
  category?: { name: string } | null;
  variants?: Array<{ id: string; sku: string; regularPrice: string | number; salePrice?: string | number | null; stockQuantity: number; colorName?: string | null; size?: { label: string } | null }>;
};

export async function getFeaturedProducts(limit = 8): Promise<FeaturedProduct[]> {
  const result = await getProducts({
    limit,
    sortBy: "createdAt",
    sortOrder: "desc",
  });

  if (isApiError(result)) return [];

  if (Array.isArray(result)) {
    return result as FeaturedProduct[];
  }

  if (
    typeof result === "object" &&
    result !== null &&
    "items" in result &&
    Array.isArray(result.items)
  ) {
    return result.items as FeaturedProduct[];
  }

  return [];
}
