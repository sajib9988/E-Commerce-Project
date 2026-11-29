
export const instant = false

import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import PublicPageRenderer from "@/components/cms/public-page-renderer";

export default async function HomePage() {
  const page = await getPageBySlug("home");

  if (!("id" in page)) {
    notFound();
  }

  return <PublicPageRenderer page={page} />;
}
