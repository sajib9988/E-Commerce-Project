import Image from "next/image";
import type { AccordionItem, ContentBlock } from "@/type/cms";
import { safeLinkUrl, safeMediaUrl } from "@/lib/safe-url";
import { renderLexical } from "./lexical-renderer";
import { PublicProductCollectionBlock } from "./public-product-collection-block";

function isAccordionItem(value: unknown): value is AccordionItem {
  return typeof value === "object" && value !== null &&
    "id" in value && typeof value.id === "string" &&
    "label" in value && typeof value.label === "string" &&
    "value" in value && typeof value.value === "string";
}

function mediaUrl(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && "url" in value &&
      typeof value.url === "string") return value.url;
  return "";
}

/** Shared low-level CMS block renderer; page layouts remain page-specific. */
export default function CmsContentBlock({ block }: { block: ContentBlock }) {
  if (!block.isVisible) return null;
  const content = block.content;
  const width = block.settings.width ?? "full";
  const alignment = block.settings.alignment ?? "left";
  const widthClass = width === "narrow" ? "max-w-2xl" : width === "wide" ? "max-w-6xl" : "max-w-none";
  const alignClass = alignment === "center" ? "text-center" : alignment === "right" ? "text-right" : "text-left";
  const wrapperClass = `mx-auto w-full ${widthClass} ${alignClass}`;

  switch (block.type) {
    case "RICH_TEXT": {
      const state = typeof content.editorState === "string" ? content.editorState : "";
      const rich = state ? renderLexical(state) : null;
      const plain = typeof content.plainText === "string" ? content.plainText : "";
      return <div className={wrapperClass}>{rich ?? <p className="whitespace-pre-wrap leading-7">{plain}</p>}</div>;
    }
    case "BULLET_LIST":
    case "CHECKLIST": {
      const items = Array.isArray(content.items) ? content.items.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
      return <ul className={`${wrapperClass} space-y-2 ${block.type === "BULLET_LIST" ? "list-disc pl-6" : ""}`}>
        {items.map((item, index) => <li key={`${index}-${item}`}>{block.type === "CHECKLIST" ? "✓ " : ""}{item}</li>)}
      </ul>;
    }
    case "BUTTONS": {
      const items = Array.isArray(content.items) ? content.items : [];
      return <div className="flex flex-wrap gap-3">{items.map((item, index) => {
        if (typeof item !== "object" || item === null || !("label" in item) || typeof item.label !== "string" || !("url" in item) || typeof item.url !== "string") return null;
        const href = safeLinkUrl(item.url);
        if (!href) return null;
        const external = /^https?:\/\//i.test(href);
        return <a key={index} href={href} className="inline-flex rounded-md bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90" target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>{item.label}</a>;
      })}</div>;
    }
    case "IMAGE": {
      const url = safeMediaUrl(mediaUrl(content.media));
      if (!url) return null;
      return <figure className={wrapperClass}><Image src={url} alt={typeof content.altText === "string" ? content.altText : ""} width={1600} height={1000} sizes="(max-width: 768px) 100vw, 80vw" unoptimized className="h-auto max-h-[640px] w-full rounded-2xl object-cover" /></figure>;
    }
    case "GALLERY": {
      const items = Array.isArray(content.media) ? content.media : [];
      return <div className="grid grid-cols-2 gap-4 md:grid-cols-3">{items.map((item, index) => {
        const url = safeMediaUrl(mediaUrl(item));
        if (!url) return null;
        const alt = typeof item === "object" && item !== null && "altText" in item && typeof item.altText === "string" ? item.altText : "";
        return <Image key={index} src={url} alt={alt} width={800} height={800} sizes="(max-width: 768px) 50vw, 33vw" unoptimized className="aspect-square w-full rounded-xl object-cover" />;
      })}</div>;
    }
    case "VIDEO": {
      const url = safeMediaUrl(typeof content.url === "string" ? content.url : "");
      if (!url) return null;
      return <div className={wrapperClass}>{typeof content.caption === "string" && content.caption ? <p className="mb-3 text-sm text-muted-foreground">{content.caption}</p> : null}<video controls preload="metadata" className="w-full rounded-xl" src={url} /></div>;
    }
    case "ACCORDION": {
      const items = Array.isArray(content.items) ? content.items.filter(isAccordionItem) : [];
      return <div className={`${wrapperClass} space-y-3`}>{items.map(item => <details key={item.id} className="rounded-xl border bg-card p-5"><summary className="cursor-pointer font-semibold">{item.label}</summary><p className="mt-3 whitespace-pre-wrap leading-7 text-muted-foreground">{item.value}</p></details>)}</div>;
    }
    case "PRODUCT_COLLECTION": {
      const slug = typeof content.collectionSlug === "string" ? content.collectionSlug : "";
      if (!slug) return null;
      const title = typeof content.title === "string" ? content.title : undefined;
      const rawLimit = typeof content.limit === "number" && Number.isFinite(content.limit) ? Math.floor(content.limit) : 8;
      return <PublicProductCollectionBlock slug={slug} title={title} limit={Math.min(24, Math.max(1, rawLimit))} />;
    }
    case "SPACER": {
      const raw = typeof content.height === "number" && Number.isFinite(content.height) ? content.height : 32;
      return <div aria-hidden="true" style={{ height: Math.min(500, Math.max(0, raw)) }} />;
    }
    default:
      return null;
  }
}
