export const instant = false
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import PublicPageRenderer from "@/components/cms/public-page-renderer";

export const metadata: Metadata = {
  title: "About Us",
  description: "Learn more about our company.",
};

export default async function AboutPage() {
  const page = await getPageBySlug("about");

  if (!("id" in page)) {
    notFound();
  }

  return <PublicPageRenderer page={page} />;
}
