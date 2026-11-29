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

/** About page owns its content rendering; page layout is not read from CMS settings. */
function AboutContent({ block }: { block: ContentBlock }): ReactNode {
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
        <figure className="overflow-hidden rounded-2xl">
          <Image
            src={url}
            alt={typeof content.altText === "string" ? content.altText : ""}
            width={1600}
            height={1000}
            sizes="(max-width: 768px) 100vw, 80vw"
            unoptimized
            className="h-auto max-h-[640px] w-full object-cover"
          />
        </figure>
      );
    }

    case "GALLERY": {
      const media = Array.isArray(content.media) ? content.media : [];
      return (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {media.map((item, index) => {
            const url = safeMediaUrl(getMediaUrl(item));
            if (!url) return null;
            const altText =
              typeof item === "object" &&
              item !== null &&
              "altText" in item &&
              typeof item.altText === "string"
                ? item.altText
                : "";
            return (
              <Image
                key={index}
                src={url}
                alt={altText}
                width={800}
                height={800}
                sizes="(max-width: 768px) 50vw, 33vw"
                unoptimized
                className="aspect-square w-full rounded-xl object-cover"
              />
            );
          })}
        </div>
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

    case "ACCORDION": {
      const items = Array.isArray(content.items) ? content.items : [];
      return (
        <div className="space-y-3">
          {items.map((item, index) => {
            if (
              typeof item !== "object" ||
              item === null ||
              !("label" in item) ||
              typeof item.label !== "string" ||
              !("value" in item) ||
              typeof item.value !== "string"
            ) {
              return null;
            }
            const id =
              "id" in item && typeof item.id === "string"
                ? item.id
                : String(index);
            return (
              <details key={id} className="rounded-xl border bg-card p-5">
                <summary className="cursor-pointer font-semibold">
                  {item.label}
                </summary>
                <p className="mt-3 whitespace-pre-wrap leading-7 text-muted-foreground">
                  {item.value}
                </p>
              </details>
            );
          })}
        </div>
      );
    }

    // Product collections and spacer blocks are not generic page layout
    // instructions. Add a dedicated About section if this page needs them.
    default:
      return null;
  }
}

function AboutHero({ section }: { section: CmsSection }) {
  const blocks = sortedVisibleBlocks(section);
  return (
    <section className="bg-muted/50 px-4 py-16 md:py-24">
      <div className="mx-auto max-w-7xl space-y-8">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {section.name}
        </p>
        {blocks.map((block) => (
          <AboutContent key={block.id} block={block} />
        ))}
      </div>
    </section>
  );
}

function AboutStory({ section }: { section: CmsSection }) {
  const blocks = sortedVisibleBlocks(section);
  if (blocks.length === 0) return null;

  return (
    <section className="px-4 py-12 md:py-16">
      <div className="mx-auto max-w-7xl space-y-7">
        <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">
          {section.name}
        </h2>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
          {blocks.map((block) => (
            <div key={block.id} className="min-w-0">
              <AboutContent block={block} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function AboutPage({ page }: Props) {
  const sections = [...page.sections]
    .filter((section) => section.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <main>
      {sections.map((section, index) =>
        index === 0 ? (
          <AboutHero key={section.id} section={section} />
        ) : (
          <AboutStory key={section.id} section={section} />
        ),
      )}
    </main>
  );
}
