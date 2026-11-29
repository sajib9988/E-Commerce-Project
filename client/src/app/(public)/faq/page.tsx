import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import FaqPageContent from "@/components/cms/pages/faq-page-content";

export const metadata: Metadata = {
  title: "Frequently Asked Questions",
  description: "Find answers to frequently asked questions.",
};

export default async function FaqPage() {
  const page = await getPageBySlug("faq");

  if (!("id" in page)) {
    notFound();
  }

  return <FaqPageContent page={page} />;
}
