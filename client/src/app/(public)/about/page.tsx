export const instant = false
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import AboutPageContent from "@/components/cms/pages/about-page";

export const metadata: Metadata = {
  title: "About Us",
  description: "Learn more about our company.",
};

export default async function AboutPage() {
  const page = await getPageBySlug("about");

  if (!("id" in page)) {
    notFound();
  }

  return <AboutPageContent page={page} />;
}
