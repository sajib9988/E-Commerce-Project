import type { CmsPage } from "@/type/cms";
import FaqPageContent from "./faq-page-content";

type Props = {
  page: CmsPage;
};

/**
 * Backward-compatible page entry point.
 * The public FAQ route uses FaqPageContent directly.
 */
export default function FaqPage({ page }: Props) {
  return <FaqPageContent page={page} />;
}
