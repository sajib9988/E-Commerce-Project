import Image from "next/image";
import type { AccordionItem, CmsPage, CmsSection, ContentBlock } from "@/type/cms";
import { safeLinkUrl, safeMediaUrl } from "@/lib/safe-url";
import { renderLexical } from "../lexical-renderer";

type Props = { page: CmsPage };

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

function getMediaUrl(value: unknown): string {
  if (typeof value === "string") return value;
  if (
    typeof value === "object" &&
    value !== null &&
    "url" in value &&
    typeof value.url === "string"
  ) {
    return value.url;
  }
  return "";
}

/** FAQ intro content is rendered here; FAQ accordion layout stays page-specific. */
function FaqIntroContent({ block }: { block: ContentBlock }) {
  const content = block.content;

  switch (block.type) {
    case "RICH_TEXT": {
      const editorState =
        typeof content.editorState === "string" ? content.editorState : "";
      const richContent = editorState ? renderLexical(editorState) : null;
      const plainText =
        typeof content.plainText === "string" ? content.plainText : "";
      return richContent ?? (
        <p className="whitespace-pre-wrap leading-7">{plainText}</p>
      );
    }

    case "IMAGE": {
      const url = safeMediaUrl(getMediaUrl(content.media));
      if (!url) return null;
      return (
        <Image
          src={url}
          alt={typeof content.altText === "string" ? content.altText : ""}
          width={1200}
          height={800}
          sizes="(max-width: 768px) 100vw, 50vw"
          unoptimized
          className="mx-auto h-auto max-h-[420px] w-full rounded-2xl object-cover"
        />
      );
    }

    case "BUTTONS": {
      const items = Array.isArray(content.items) ? content.items : [];
      return (
        <div className="flex flex-wrap justify-center gap-3">
          {items.map((item, index) => {
            if (
              typeof item !== "object" ||
              item === null ||
              !("label" in item) ||
              typeof item.label !== "string" ||
              !("url" in item) ||
              typeof item.url !== "string"
            ) {
              return null;
            }
            const href = safeLinkUrl(item.url);
            if (!href) return null;
            const external = /^https?:\/\//i.test(href);
            return (
              <a
                key={index}
                href={href}
                className="inline-flex rounded-md bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
                target={external ? "_blank" : undefined}
                rel={external ? "noopener noreferrer" : undefined}
              >
                {item.label}
              </a>
            );
          })}
        </div>
      );
    }

    default:
      return null;
  }
}

function FaqSection({
  section,
  first,
}: {
  section: CmsSection;
  first: boolean;
}) {
  const blocks = [...section.blocks]
    .filter((block) => block.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const accordionBlocks = blocks.filter(
    (block) => block.type === "ACCORDION",
  );
  const introBlocks = blocks.filter(
    (block) => block.type !== "ACCORDION",
  );
  const items = accordionBlocks.flatMap((block) =>
    Array.isArray(block.content.items)
      ? block.content.items.filter(isAccordionItem)
      : [],
  );

  return (
    <section
      className={
        first
          ? "bg-muted/50 px-4 py-12 md:py-16"
          : "px-4 py-12 md:py-16"
      }
    >
      <div className="mx-auto max-w-4xl space-y-7">
        <div className={first ? "space-y-5 text-center" : "space-y-5"}>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            {section.name}
          </p>
          {introBlocks.map((block) => (
            <div key={block.id}>
              <FaqIntroContent block={block} />
            </div>
          ))}
        </div>

        {items.length > 0 ? (
          <div className="space-y-3">
            {items.map((item) => (
              <details
                key={item.id}
                className="rounded-xl border bg-card p-5"
              >
                <summary className="cursor-pointer font-semibold">
                  {item.label}
                </summary>
                <p className="mt-3 whitespace-pre-wrap leading-7 text-muted-foreground">
                  {item.value}
                </p>
              </details>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default function FaqPageContent({ page }: Props) {
  const sections = [...page.sections]
    .filter((section) => section.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <main>
      {sections.map((section, index) => (
        <FaqSection
          key={section.id}
          section={section}
          first={index === 0}
        />
      ))}
    </main>
  );
}
