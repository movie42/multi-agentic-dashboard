import { open, stat } from "node:fs/promises";
import { causeOf, isHandoff, isNotice, messageIn, type SegmentCause } from "../../src/common/bots/thread.ts";
import type { MessageRow } from "./BotDb.ts";

/**
 * Reading a bot's Claude Code transcripts in the daemon, which cannot load the app server's parser. The ids
 * follow the chat's (`<line>:prompt` for what was typed, `<line>:<block>` for an answer), so what is stored
 * lines up with what the screen draws; a test holds the two parsers to that.
 */

const PASTED = /<pasted_content id="([^"]*)">([\s\S]*?)<\/pasted_content id="\1">/g;
const NOT_TYPED = /^(<|\[Request interrupted|Base directory for this skill|Caveat: The messages below)/;

interface Line {
  uuid: string;
  type: string;
  at: number | null;
  blocks: Record<string, unknown>[];
  hidden: boolean;
  raw: Record<string, unknown>;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.flatMap((item: unknown) => {
    const found = record(item);
    return found ? [found] : [];
  }) : [];
}

function parsed(raw: string): Line | null {
  if (!raw.startsWith("{")) return null;
  try {
    const entry = record(JSON.parse(raw));
    if (!entry || typeof entry.type !== "string") return null;
    const content = record(entry.message)?.content;
    const blocks = typeof content === "string" ? [{ type: "text", text: content }] : records(content);
    const at = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : NaN;
    return {
      uuid: typeof entry.uuid === "string" ? entry.uuid : "",
      type: entry.type,
      at: Number.isNaN(at) ? null : at,
      blocks,
      hidden: entry.isSidechain === true || entry.isMeta === true || entry.isCompactSummary === true,
      raw: entry,
    };
  } catch {
    return null;
  }
}

/** What a person (or the daemon) typed on a user line; null for tool results and tag-only lines. */
function typedOf(line: Line): string | null {
  if (line.type !== "user") return null;
  const typed = line.blocks
    .flatMap((block) => (block.type === "text" && typeof block.text === "string" ? [block.text.replace(PASTED, (_, _id: string, body: string) => body.trim()).trim()] : []))
    .filter((body) => body.length > 0 && !NOT_TYPED.test(body))
    .join("\n");
  return typed || null;
}

function visible(lines: readonly string[]): Line[] {
  return lines.flatMap((raw) => {
    const line = parsed(raw);
    return line && !line.hidden ? [line] : [];
  });
}

export interface SegmentFacts {
  startedAt: number;
  cause: SegmentCause;
  firstPrompt: string | null;
  /** The first message, when the daemon opened the conversation with a handoff. */
  handoff: string | null;
}

/** When a conversation started, what started it, and the first thing a person said; null when nobody spoke. */
export function segmentFacts(lines: readonly string[]): SegmentFacts | null {
  const prompts = visible(lines).flatMap((line) => {
    const typed = typedOf(line);
    return typed ? [{ typed, at: line.at }] : [];
  });
  const first = prompts[0];
  if (!first) return null;
  const said = prompts.map(({ typed }) => messageIn(typed)).find((body): body is string => body !== null && !isNotice(body)) ?? null;
  return { startedAt: first.at ?? 0, cause: causeOf(first.typed), firstPrompt: said, handoff: isHandoff(first.typed) ? first.typed : null };
}

/** The messages worth keeping from transcript lines: what a person said, the bot's answers, daemon notices. */
export function messagesIn(lines: readonly string[], segmentId: string, botId: string): MessageRow[] {
  return visible(lines).flatMap((line): MessageRow[] => {
    if (line.type === "assistant") {
      return line.blocks.flatMap((block, index): MessageRow[] =>
        block.type === "text" && typeof block.text === "string" && block.text.trim() ? [{ id: `${line.uuid}:${index}`, segmentId, botId, at: line.at, role: "bot", text: block.text }] : [],
      );
    }
    const typed = typedOf(line);
    const said = typed === null ? null : messageIn(typed);
    if (said === null) return [];
    return [{ id: `${line.uuid}:prompt`, segmentId, botId, at: line.at, role: isNotice(said) ? "notice" : "person", text: said }];
  });
}

/** The conversation's latest title in the lines: one a person set wins over the one Claude Code wrote. */
export function titleIn(lines: readonly string[]): string | null {
  const titled = lines.filter((raw) => raw.includes('-title"')).flatMap((raw) => {
    const line = parsed(raw);
    return line ? [line.raw] : [];
  });
  const custom = titled.findLast((entry) => entry.type === "custom-title" && typeof entry.customTitle === "string")?.customTitle;
  const ai = titled.findLast((entry) => entry.type === "ai-title" && typeof entry.aiTitle === "string")?.aiTitle;
  return typeof custom === "string" ? custom : typeof ai === "string" ? ai : null;
}

/** Complete lines written after byte `from` (at most `limit` bytes of them); a half-written last line is left for the next read. */
export async function readNewLines(file: string, from: number, limit = Infinity): Promise<{ lines: string[]; resumeAt: number }> {
  const { size } = await stat(file);
  if (size <= from) return { lines: [], resumeAt: from };
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(Math.min(size - from, limit));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
    const chunk = buffer.subarray(0, bytesRead);
    const end = chunk.lastIndexOf(0x0a);
    if (end < 0) return { lines: [], resumeAt: from };
    return { lines: chunk.subarray(0, end).toString("utf8").split("\n"), resumeAt: from + end + 1 };
  } finally {
    await handle.close();
  }
}
