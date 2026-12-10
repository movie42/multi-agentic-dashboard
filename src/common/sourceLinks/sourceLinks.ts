import { linkCaption, parseCardLink } from "@/common/todos/links";

export type SourceLinkKind = "notion" | "jira" | "figma";

export interface SourceLink {
  kind: SourceLinkKind;
  label: string;
  /** Null for a Jira key whose site is not known. */
  url: string | null;
}

export interface SourceInput {
  links: { url: string; label: string | null }[];
  jira: { key: string; url: string | null }[];
  texts: string[];
}

const KIND_ORDER: readonly SourceLinkKind[] = ["notion", "jira", "figma"];

// Prose has no structure to parse: pick address-shaped runs, then let `URL` validate each one.
const ADDRESS_IN_TEXT = /https?:\/\/[^\s<>()"'`[\]]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

function toUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** Frames of one Figma file open the same file, so they share one chip. */
function figmaFileKey(url: string): string {
  const parsed = toUrl(url);
  const [, , fileKey] = parsed?.pathname.split("/") ?? [];
  return fileKey ? `figma:${fileKey}` : url;
}

function toSourceLink(url: string, label: string | null): { key: string; link: SourceLink } | null {
  const parsed = parseCardLink(url);
  if (!parsed) return null;
  if (parsed.type === "jira") {
    return { key: `jira:${parsed.jira.key}`, link: { kind: "jira", label: parsed.jira.key, url: parsed.jira.url } };
  }
  const { kind, url: href } = parsed.link;
  if (kind !== "notion" && kind !== "figma") return null;
  const name = label?.trim() || linkCaption(parsed.link);
  return { key: kind === "figma" ? figmaFileKey(href) : href, link: { kind, label: name, url: href } };
}

/** The PRD (Notion), Jira issues and Figma files a session leans on, one chip each, ordered PRD → Jira → Figma. */
export function collectSourceLinks({ links, jira, texts }: SourceInput): SourceLink[] {
  const found = [
    ...links.map((link) => toSourceLink(link.url, link.label)),
    ...jira.map((issue) => ({ key: `jira:${issue.key}`, link: { kind: "jira" as const, label: issue.key, url: issue.url } })),
    ...texts.flatMap((text) => [...text.matchAll(ADDRESS_IN_TEXT)].map((match) => toSourceLink(match[0].replace(TRAILING_PUNCTUATION, ""), null))),
  ];
  const byKey = new Map<string, SourceLink>();
  for (const entry of found) {
    if (!entry) continue;
    const held = byKey.get(entry.key);
    if (!held || (held.url === null && entry.link.url !== null)) byKey.set(entry.key, entry.link);
  }
  return [...byKey.values()].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

/** The address that opens a link in its desktop app, or null when the link only opens in a browser. */
export function appUrlOf(url: string): string | null {
  const parsed = parseCardLink(url);
  if (parsed?.type !== "link") return null;
  const { kind, url: href } = parsed.link;
  const target = new URL(href);
  // Public notion.site pages belong to someone else's workspace and only open on the web.
  if (kind === "notion" && !target.hostname.endsWith(".notion.site")) {
    return `notion://${target.host}${target.pathname}${target.search}${target.hash}`;
  }
  if (kind === "figma") return `figma:/${target.pathname}${target.search}${target.hash}`;
  return null;
}
