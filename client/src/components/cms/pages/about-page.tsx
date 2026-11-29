import type { CmsPage, CmsSection } from "@/type/cms";
import CmsContentBlock from "../cms-content-block";

type Props = { page: CmsPage };

function visibleSections(page: CmsPage): CmsSection[] {
  return [...page.sections].filter(section => section.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
}

function AboutHero({ section }: { section: CmsSection }) {
  const blocks = [...section.blocks].filter(block => block.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
  return <section className="bg-muted/50 px-4 py-16 md:py-24"><div className="mx-auto max-w-7xl space-y-8">
    <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">{section.name}</p>
    {blocks.map(block => <CmsContentBlock key={block.id} block={block} />)}
  </div></section>;
}

function AboutStory({ section }: { section: CmsSection }) {
  const blocks = [...section.blocks].filter(block => block.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
  if (blocks.length === 0) return null;
  const columnsClass = section.settings.columns === 3 ? "grid-cols-1 md:grid-cols-3" : section.settings.columns === 2 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1";
  return <section className="px-4 py-12 md:py-16" style={section.settings.background && section.settings.background !== "transparent" ? { backgroundColor: section.settings.background } : undefined}>
    <div className="mx-auto max-w-7xl space-y-7">
      <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">{section.name}</h2>
      <div className={`grid gap-8 ${columnsClass}`}>
        {blocks.map(block => <div key={block.id} className="min-w-0"><CmsContentBlock block={block} /></div>)}
      </div>
    </div>
  </section>;
}

export default function AboutPage({ page }: Props) {
  const sections = visibleSections(page);
  return <main>
    {sections.map((section, index) => index === 0
      ? <AboutHero key={section.id} section={section} />
      : <AboutStory key={section.id} section={section} />)}
  </main>;
}
