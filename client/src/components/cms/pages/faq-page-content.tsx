import type { AccordionItem, CmsPage, CmsSection } from "@/type/cms";
import CmsContentBlock from "../cms-content-block";

type Props = { page: CmsPage };

function isAccordionItem(value: unknown): value is AccordionItem {
  return typeof value === "object" && value !== null &&
    "id" in value && typeof value.id === "string" &&
    "label" in value && typeof value.label === "string" &&
    "value" in value && typeof value.value === "string";
}

function FaqSection({ section, first }: { section: CmsSection; first: boolean }) {
  const blocks = [...section.blocks].filter(block => block.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
  const accordionBlocks = blocks.filter(block => block.type === "ACCORDION");
  const introBlocks = blocks.filter(block => block.type !== "ACCORDION");
  const items = accordionBlocks.flatMap(block => Array.isArray(block.content.items) ? block.content.items.filter(isAccordionItem) : []);

  return <section className={`px-4 py-12 md:py-16 ${first ? "bg-muted/50" : ""}`} style={section.settings.background && section.settings.background !== "transparent" ? { backgroundColor: section.settings.background } : undefined}>
    <div className="mx-auto max-w-4xl space-y-7">
      <div className={first ? "text-center" : ""}>
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">{section.name}</p>
        {introBlocks.map(block => <div key={block.id} className="mt-5"><CmsContentBlock block={block} /></div>)}
      </div>
      {items.length > 0 ? <div className="space-y-3">{items.map(item => <details key={item.id} className="rounded-xl border bg-card p-5">
        <summary className="cursor-pointer font-semibold">{item.label}</summary>
        <p className="mt-3 whitespace-pre-wrap leading-7 text-muted-foreground">{item.value}</p>
      </details>)}</div> : null}
    </div>
  </section>;
}

export default function FaqPage({ page }: Props) {
  const sections = [...page.sections].filter(section => section.isVisible).sort((a, b) => a.sortOrder - b.sortOrder);
  return <main>{sections.map((section, index) => <FaqSection key={section.id} section={section} first={index === 0} />)}</main>;
}
