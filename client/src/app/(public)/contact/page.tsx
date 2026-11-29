export const instant = false
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import ContactPageContent from "@/components/cms/pages/contact-page";

export const metadata: Metadata = {
  title: "Contact Us",
  description: "Get in touch with our team.",
};

export default async function ContactPage() {
  const page = await getPageBySlug("contact");

  if (!("id" in page)) {
    notFound();
  }

  return <ContactPageContent page={page} />;
}
