
export const instant = false

import { notFound } from "next/navigation";

import { getPageBySlug } from "@/service/cms.service";
import HomePageContent from "@/components/cms/pages/home-page";

export default async function HomePage() {
  const page = await getPageBySlug("home-page");

  if (!("id" in page)) {
    notFound();
  }

  return <HomePageContent page={page} />;
}
