import path from "node:path";
import type { Artifact, ArtifactKind } from "@/common/board/types";

const MARKDOWN_LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const BARE_URL = /https?:\/\/[^\s)<>"'`\]]+/g;
const BARE_PATH = /(?<![\w(/])(\/[^\s)<>"'`\]]+\.(?:html?|md|pdf|png|jpe?g|svg))/g;
const FILE_EXTENSION = /\.(html?|md|pdf|png|jpe?g|svg)$/i;

const CLAUDE_ARTIFACT = /^https:\/\/claude\.ai\/(code\/)?artifact\//;
const GITHUB_PR = /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/(\d+)/;
const FIGMA = /^https:\/\/(www\.)?figma\.com\//;
const NOTION = /^https:\/\/([\w-]+\.)?notion\.(so|site)\//;

const BARE_URL_LABEL: Partial<Record<ArtifactKind, string>> = { figma: "Figma", notion: "Notion" };

function kindOf(target: string): ArtifactKind | null {
  if (CLAUDE_ARTIFACT.test(target)) return "artifact";
  if (GITHUB_PR.test(target)) return "pr";
  if (FIGMA.test(target)) return "figma";
  if (NOTION.test(target)) return "notion";
  if (/^https?:\/\//.test(target)) return null;
  if (/\.html?$/i.test(target)) return "html";
  if (/\.md$/i.test(target)) return "markdown";
  return "file";
}

function normalizeTarget(raw: string, worktreePath: string): string | null {
  const target = raw.replace(/[.,;:]+$/, "");
  if (/^https?:\/\//.test(target)) return target;
  if (target.startsWith("file://")) return decodeURI(target.slice("file://".length));
  const withoutHash = target.split("#")[0] ?? target;
  if (!FILE_EXTENSION.test(withoutHash)) return null;
  if (path.isAbsolute(withoutHash)) return withoutHash;
  if (/^[a-z]+:/i.test(withoutHash)) return null;
  return path.resolve(worktreePath, withoutHash);
}

export function extractArtifacts(message: string | null, worktreePath: string): Artifact[] {
  if (!message) return [];
  const found = new Map<string, Artifact>();

  const add = (raw: string, label: string) => {
    const target = normalizeTarget(raw, worktreePath);
    if (!target || found.has(target)) return;
    const kind = kindOf(target);
    if (!kind) return;
    const prNumber = target.match(GITHUB_PR)?.[1];
    found.set(target, { target, label: prNumber ? `#${prNumber}` : label, kind });
  };

  for (const [, label = "", target = ""] of message.matchAll(MARKDOWN_LINK)) {
    add(target, label);
  }
  const withoutLinks = message.replace(MARKDOWN_LINK, " ");
  for (const match of withoutLinks.matchAll(BARE_URL)) {
    add(match[0], BARE_URL_LABEL[kindOf(match[0]) ?? "artifact"] ?? "claude.ai artifact");
  }
  for (const [, target = ""] of withoutLinks.matchAll(BARE_PATH)) {
    add(target, path.basename(target));
  }

  return [...found.values()];
}

/** Links from every reply of a conversation, newest reply first, each target once. */
export function extractConversationArtifacts(newestFirst: readonly string[], worktreePath: string): Artifact[] {
  const found = new Map<string, Artifact>();
  for (const artifact of newestFirst.flatMap((message) => extractArtifacts(message, worktreePath))) {
    if (!found.has(artifact.target)) found.set(artifact.target, artifact);
  }
  return [...found.values()];
}
