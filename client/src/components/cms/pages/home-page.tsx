import type { CmsPage } from "@/type/cms";
import { getFeaturedProducts } from "@/service/product.service";
import { getFeaturedReviews } from "@/service/review.service";

import HeroBanner from "../home/hero-banner";
import HomeProducts from "../home/home-products";
import HomeAccordion from "../home/home-accordion";
import HomeReviews from "../home/home-reviews";

type Props = {
  page: CmsPage;
};

export default async function HomePage({ page }: Props) {
  const [products, reviews] = await Promise.all([
    getFeaturedProducts(8),
    getFeaturedReviews(6),
  ]);

  return (
    <main>
      <HeroBanner page={page} />
      <HomeProducts products={products} />
      <HomeAccordion page={page} />
      <HomeReviews reviews={reviews} />
    </main>
  );
}
