import Image from "next/image";
import type { CmsPage, ContentBlock } from "@/type/cms";
import { safeLinkUrl, safeMediaUrl } from "@/lib/safe-url";
import { renderLexical } from "../lexical-renderer";

function getBlocks(page: CmsPage): ContentBlock[] {
  return [...page.sections]
    .filter((section) => section.isVisible)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((section) =>
      [...section.blocks]
        .filter((block) => block.isVisible)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    );
}

function getImageUrl(value: unknown): string {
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

function getButtonItems(value: unknown): Array<{ label: string; url: string }> {
  if (!Array.isArray(value)) return [];

  return value.filter(
    (item): item is { label: string; url: string } =>
      typeof item === "object" &&
      item !== null &&
      "label" in item &&
      typeof item.label === "string" &&
      "url" in item &&
      typeof item.url === "string",
  );
}

export default function HeroBanner({ page }: { page: CmsPage }) {
  const blocks = getBlocks(page);
  const textBlock = blocks.find((block) => block.type === "RICH_TEXT");
  const imageBlock = blocks.find((block) => block.type === "IMAGE");
  const buttonsBlock = blocks.find((block) => block.type === "BUTTONS");

  const editorState =
    typeof textBlock?.content.editorState === "string"
      ? textBlock.content.editorState
      : "";
  const plainText =
    typeof textBlock?.content.plainText === "string"
      ? textBlock.content.plainText
      : "";
  const textContent = editorState
    ? renderLexical(editorState) ?? plainText
    : plainText;

  const imageUrl = safeMediaUrl(getImageUrl(imageBlock?.content.media));
  const altText =
    typeof imageBlock?.content.altText === "string" &&
    imageBlock.content.altText.trim()
      ? imageBlock.content.altText
      : page.name;

  const buttons = getButtonItems(buttonsBlock?.content.items);

  if (!textContent && !imageUrl && buttons.length === 0) return null;

  return (
    <section
      aria-label="Homepage hero"
      className="relative isolate flex min-h-[520px] items-center overflow-hidden bg-slate-950 md:min-h-[640px]"
    >
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt={altText}
          fill
          priority
          sizes="100vw"
          unoptimized
          className="object-cover object-center"
        />
      ) : null}

      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/65 to-black/20"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/10"
      />

      <div className="relative z-10 mx-auto w-full max-w-7xl px-5 py-20 sm:px-8 md:px-10 md:py-28">
        <div className="max-w-3xl">
          {textContent ? (
            <div
              className={[
                "max-w-3xl text-white",
                "[&_h1]:!mb-5 [&_h1]:!text-4xl [&_h1]:!font-bold [&_h1]:!leading-[1.08] [&_h1]:!tracking-tight",
                "[&_h2]:!mb-5 [&_h2]:!text-4xl [&_h2]:!font-bold [&_h2]:!leading-[1.08] [&_h2]:!tracking-tight",
                "[&_h3]:!mb-4 [&_h3]:!text-2xl [&_h3]:!font-semibold",
                "[&_p]:!mb-0 [&_p]:!mt-4 [&_p]:!max-w-2xl [&_p]:!text-base [&_p]:!leading-7 [&_p]:!text-white/85",
                "sm:[&_h1]:!text-5xl sm:[&_h2]:!text-5xl sm:[&_p]:!text-lg",
                "md:[&_h1]:!text-6xl md:[&_h2]:!text-6xl md:[&_p]:!leading-8",
                "[&_ul]:mt-5 [&_ol]:mt-5 [&_li]:text-white/90",
                "[&_a]:text-white [&_strong]:font-semibold",
              ].join(" ")}
            >
              {textContent}
            </div>
          ) : null}

          {buttons.length > 0 ? (
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {buttons.map((item, index) => {
                const href = safeLinkUrl(item.url);
                if (!href) return null;

                const external = /^https?:\/\//i.test(href);
                const isPrimary = index === 0;

                return (
                  <a
                    key={index}
                    href={href}
                    target={external ? "_blank" : undefined}
                    rel={external ? "noopener noreferrer" : undefined}
                    className={
                      isPrimary
                        ? "inline-flex min-h-12 items-center justify-center rounded-full bg-white px-7 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-black/20 transition duration-200 hover:-translate-y-0.5 hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
                        : "inline-flex min-h-12 items-center justify-center rounded-full border border-white/55 bg-white/5 px-7 py-3 text-sm font-semibold text-white backdrop-blur-sm transition duration-200 hover:-translate-y-0.5 hover:border-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
                    }
                  >
                    {item.label}
                  </a>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent"
      />
    </section>
  );
}
