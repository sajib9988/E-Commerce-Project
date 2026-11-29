import type { AccordionItem, CmsPage } from "@/type/cms";

function isAccordionItem(value: unknown): value is AccordionItem {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "label" in value &&
    typeof value.label === "string" &&
    "value" in value &&
    typeof value.value === "string"
  );
}

export default function HomeAccordion({ page }: { page: CmsPage }) {
  const items = [...page.sections]
    .filter((section) => section.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((section) =>
      [...section.blocks]
        .filter((block) => block.isVisible && block.type === "ACCORDION")
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .flatMap((block) =>
          Array.isArray(block.content.items)
            ? block.content.items.filter(isAccordionItem)
            : [],
        ),
    );

  if (items.length === 0) return null;

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6 px-4 py-14">
      <h2 className="text-center text-2xl font-semibold tracking-tight md:text-3xl">
        Frequently Asked Questions
      </h2>
      <div className="space-y-3">
        {items.map((item) => (
          <details key={item.id} className="rounded-xl border bg-card p-5">
            <summary className="cursor-pointer font-medium">{item.label}</summary>
            <p className="mt-3 whitespace-pre-wrap leading-7 text-muted-foreground">
              {item.value}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
