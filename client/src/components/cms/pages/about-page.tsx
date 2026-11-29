import type { CmsPage } from "@/type/cms";
import CmsSectionsRenderer from "../cms-sections-renderer";

type Props = {
  page: CmsPage;
};

export default function AboutPage({ page }: Props) {
  return <CmsSectionsRenderer page={page} />;
}
