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

export default function HeroBanner({ page }: { page: CmsPage }) {
  const blocks = getBlocks(page);
  const textBlock = blocks.find((block) => block.type === "RICH_TEXT");
  const imageBlock = blocks.find((block) => block.type === "IMAGE");
  const buttonsBlock = blocks.find((block) => block.type === "BUTTONS");

  const editorState =
    typeof textBlock?.content.editorState === "string"
      ? textBlock.content.editorState
      : "";
  const textContent = editorState
    ? renderLexical(editorState)
    : typeof textBlock?.content.plainText === "string"
      ? textBlock.content.plainText
      : null;

  const media = imageBlock?.content.media;
  const rawImageUrl =
    typeof media === "string"
      ? media
      : typeof media === "object" && media !== null && "url" in media &&
          typeof media.url === "string"
        ? media.url
        : "";
  const imageUrl = safeMediaUrl(rawImageUrl);
  const altText =
    typeof imageBlock?.content.altText === "string"
      ? imageBlock.content.altText
      : page.name;

  const buttons = Array.isArray(buttonsBlock?.content.items)
    ? buttonsBlock.content.items
    : [];

  if (!textContent && !imageUrl && buttons.length === 0) return null;

  return (
    <section className="relative isolate overflow-hidden bg-muted">
      {imageUrl ? (
        <>
          <Image
            src={imageUrl}
            alt={altText}
            fill
            priority
            sizes="100vw"
            unoptimized
            className="object-cover"
          />
          <div className="absolute inset-0 bg-black/50" aria-hidden="true" />
        </>
      ) : null}

      <div className="relative mx-auto flex min-h-[420px] max-w-7xl flex-col items-start justify-center px-6 py-20 text-foreground md:min-h-[560px] md:px-10">
        <div className={imageUrl ? "max-w-2xl text-white" : "max-w-2xl"}>
          {textContent ? (
            <div className="text-lg leading-relaxed [&_h1]:text-4xl [&_h1]:font-bold [&_h1]:tracking-tight [&_h2]:text-3xl [&_h2]:font-bold [&_p]:mt-3 md:[&_h1]:text-6xl">
              {textContent}
            </div>
          ) : null}

          {buttons.length > 0 ? (
            <div className="mt-7 flex flex-wrap gap-3">
              {buttons.map((item, index) => {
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

                return (
                  <a
                    key={index}
                    href={href}
                    className="inline-flex rounded-md bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
                    target={/^https?:\/\//i.test(href) ? "_blank" : undefined}
                    rel={/^https?:\/\//i.test(href) ? "noopener noreferrer" : undefined}
                  >
                    {item.label}
                  </a>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
