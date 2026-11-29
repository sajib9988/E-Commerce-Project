import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import PublicPageRenderer from "@/components/cms/public-page-renderer";

export const metadata: Metadata = {
  title: "Frequently Asked Questions",
  description: "Find answers to frequently asked questions.",
};

export default async function FaqPage() {
  const page = await getPageBySlug("faq");

  if ("success" in page && page.success === false) {
    notFound();
  }

  return <PublicPageRenderer page={page} />;
}
