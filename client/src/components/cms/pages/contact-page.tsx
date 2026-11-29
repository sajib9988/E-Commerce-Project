import type { CmsPage, CmsSection } from "@/type/cms";
import CmsContentBlock from "../cms-content-block";

type Props = { page: CmsPage };

function ContactHero({ section }: { section: CmsSection }) {
  const blocks = [...section.blocks].filter(block => block.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
  return <section className="bg-muted/50 px-4 py-16 md:py-20"><div className="mx-auto max-w-5xl space-y-7 text-center">
    <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">{section.name}</p>
    {blocks.map(block => <CmsContentBlock key={block.id} block={block} />)}
  </div></section>;
}

function ContactInformation({ section }: { section: CmsSection }) {
  const blocks = [...section.blocks].filter(block => block.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
  if (blocks.length === 0) return null;
  const columnsClass = section.settings.columns === 3 ? "grid-cols-1 md:grid-cols-3" : section.settings.columns === 2 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1";
  return <section className="px-4 py-12 md:py-16" style={section.settings.background && section.settings.background !== "transparent" ? { backgroundColor: section.settings.background } : undefined}>
    <div className="mx-auto max-w-7xl space-y-7">
      <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">{section.name}</h2>
      <div className={`grid gap-6 ${columnsClass}`}>
        {blocks.map(block => <div key={block.id} className="min-w-0 rounded-2xl border bg-card p-5 md:p-7"><CmsContentBlock block={block} /></div>)}
      </div>
    </div>
  </section>;
}

export default function ContactPage({ page }: Props) {
  const sections = [...page.sections].filter(section => section.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
  return <main>
    {sections.map((section, index) => index === 0
      ? <ContactHero key={section.id} section={section} />
      : <ContactInformation key={section.id} section={section} />)}
  </main>;
}
