import { isNotice, messageIn } from "../../src/common/bots/thread.ts";

const SAID_CHARS = 300;
const ANSWER_CHARS = 400;

interface Exchange {
  /** Null for a handoff that carried no message: its answer belongs to it, and it is left out. */
  said: string | null;
  notice: boolean;
  answer: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

/** Plain text of a message; null when it is made of tool calls or tool results only. */
function textOf(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const texts = content.flatMap((block: unknown) => {
    const raw = record(block);
    return raw?.type === "text" && typeof raw.text === "string" ? [raw.text] : [];
  });
  return texts.length > 0 ? texts.join("\n") : null;
}

function parsed(line: string): Record<string, unknown> | null {
  if (!line.trim()) return null;
  try {
    return record(JSON.parse(line));
  } catch {
    return null;
  }
}

function clip(text: string, limit: number): string {
  const flat = text.trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

function exchangesIn(raw: string): Exchange[] {
  const exchanges: Exchange[] = [];
  for (const line of raw.split("\n")) {
    const entry = parsed(line);
    if (!entry || entry.isSidechain === true || entry.isMeta === true || entry.isCompactSummary === true) continue;
    const text = textOf(record(entry.message)?.content)?.trim();
    if (!text) continue;
    if (entry.type === "user") {
      if (text.startsWith("<")) continue;
      const said = messageIn(text);
      exchanges.push({ said, notice: said !== null && isNotice(said), answer: null });
    } else if (entry.type === "assistant") {
      const last = exchanges.at(-1);
      if (last) last.answer = text;
    }
  }
  return exchanges;
}

/**
 * The end of a conversation in a few lines, for the first message of the next one: each message the bot got,
 * with its final answer. A daemon message shows by its first line; an earlier handoff by the message it carried.
 */
export function recentExchanges(raw: string, botName: string, count: number): string {
  return exchangesIn(raw)
    .flatMap(({ said, notice, answer }) => (said === null ? [] : [{ said, notice, answer }]))
    .slice(-count)
    .map(({ said, notice, answer }) => {
      const head = notice ? `- Agent Control: ${clip(said.split("\n")[0] ?? "", SAID_CHARS)}` : `- 사람: ${clip(said, SAID_CHARS)}`;
      return answer ? `${head}\n  ${botName}: ${clip(answer, ANSWER_CHARS)}` : head;
    })
    .join("\n");
}
