import Image from "next/image";
import type { ReactNode } from "react";
import type { CmsPage, CmsSection, ContentBlock } from "@/type/cms";
import { safeLinkUrl, safeMediaUrl } from "@/lib/safe-url";
import { renderLexical } from "../lexical-renderer";

type Props = { page: CmsPage };

function sortedVisibleBlocks(section: CmsSection): ContentBlock[] {
  return [...section.blocks]
    .filter((block) => block.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder);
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

/** Contact page owns its content rendering and fixed layout. */
function ContactContent({ block }: { block: ContentBlock }): ReactNode {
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
          className="h-auto w-full rounded-xl object-cover"
        />
      );
    }

    case "BUTTONS": {
      const items = Array.isArray(content.items) ? content.items : [];
      return (
        <div className="flex flex-wrap gap-3">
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

    case "BULLET_LIST":
    case "CHECKLIST": {
      const items = Array.isArray(content.items)
        ? content.items.filter(
            (item): item is string =>
              typeof item === "string" && item.length > 0,
          )
        : [];
      return (
        <ul
          className={
            block.type === "BULLET_LIST"
              ? "list-disc space-y-2 pl-6"
              : "space-y-2"
          }
        >
          {items.map((item, index) => (
            <li key={index}>
              {block.type === "CHECKLIST" ? "✓ " : ""}
              {item}
            </li>
          ))}
        </ul>
      );
    }

    case "VIDEO": {
      const url = safeMediaUrl(
        typeof content.url === "string" ? content.url : "",
      );
      if (!url) return null;
      return (
        <div>
          {typeof content.caption === "string" && content.caption ? (
            <p className="mb-3 text-sm text-muted-foreground">
              {content.caption}
            </p>
          ) : null}
          <video
            controls
            preload="metadata"
            className="w-full rounded-xl"
            src={url}
          />
        </div>
      );
    }

    // Contact page layout does not support generic collections, accordions,
    // galleries or spacer-driven positioning.
    default:
      return null;
  }
}

function ContactHero({ section }: { section: CmsSection }) {
  const blocks = sortedVisibleBlocks(section);
  return (
    <section className="bg-muted/50 px-4 py-16 md:py-20">
      <div className="mx-auto max-w-5xl space-y-7 text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {section.name}
        </p>
        {blocks.map((block) => (
          <ContactContent key={block.id} block={block} />
        ))}
      </div>
    </section>
  );
}

function ContactInformation({ section }: { section: CmsSection }) {
  const blocks = sortedVisibleBlocks(section);
  if (blocks.length === 0) return null;

  return (
    <section className="px-4 py-12 md:py-16">
      <div className="mx-auto max-w-7xl space-y-7">
        <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">
          {section.name}
        </h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {blocks.map((block) => (
            <div
              key={block.id}
              className="min-w-0 rounded-2xl border bg-card p-5 md:p-7"
            >
              <ContactContent block={block} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function ContactPage({ page }: Props) {
  const sections = [...page.sections]
    .filter((section) => section.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <main>
      {sections.map((section, index) =>
        index === 0 ? (
          <ContactHero key={section.id} section={section} />
        ) : (
          <ContactInformation key={section.id} section={section} />
        ),
      )}
    </main>
  );
}
