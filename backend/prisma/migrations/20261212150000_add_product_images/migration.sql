CREATE TABLE "product_images" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "publicId" TEXT,
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "product_images_productId_isPrimary_sortOrder_idx"
  ON "product_images"("productId", "isPrimary", "sortOrder");

ALTER TABLE "product_images"
  ADD CONSTRAINT "product_images_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "products"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve every existing product's current primary image.
INSERT INTO "product_images" ("id", "productId", "url", "publicId", "isPrimary", "sortOrder")
SELECT 'legacy_' || "id", "id", "imageUrl", "imagePublicId", true, 0
FROM "products"
WHERE "imageUrl" IS NOT NULL AND "imageUrl" <> '';
