import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import PublicPageRenderer from "@/components/cms/public-page-renderer";

export const metadata: Metadata = {
  title: "Contact Us",
  description: "Get in touch with our team.",
};

export default async function ContactPage() {
  const page = await getPageBySlug("contact");

  if ("success" in page && page.success === false) {
    notFound();
  }

  return <PublicPageRenderer page={page} />;
}
