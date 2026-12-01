import { statusOf } from "./board";
import { withActivity } from "./ops";
import type { TodoActivity, TodoActor, TodoBoard, TodoCard } from "./types";

function line(at: number, actor: TodoActor, text: string, extra: Partial<Pick<TodoActivity, "sessionId" | "url">> = {}): TodoActivity {
  return { at, actor, text, sessionId: extra.sessionId ?? null, url: extra.url ?? null };
}

function linesFor(before: TodoBoard, after: TodoBoard, prev: TodoCard | undefined, card: TodoCard, actor: TodoActor, now: number): TodoActivity[] {
  const lines: TodoActivity[] = [];
  if (!prev && card.origin === "jira") lines.push(line(now, actor, "Jira에서 가져옴", { url: card.jira[0]?.url ?? null }));
  if (prev && prev.statusId !== card.statusId) {
    const from = statusOf(before, prev.statusId)?.name ?? prev.statusId;
    const to = statusOf(after, card.statusId)?.name ?? card.statusId;
    lines.push(line(now, actor, `${from} → ${to}`));
  }
  const had = new Set(prev?.sessionIds ?? []);
  const has = new Set(card.sessionIds);
  card.sessionIds.filter((id) => !had.has(id)).forEach((id) => lines.push(line(now, actor, "세션 붙임", { sessionId: id })));
  (prev?.sessionIds ?? []).filter((id) => !has.has(id)).forEach((id) => lines.push(line(now, actor, "세션 뗌", { sessionId: id })));
  return lines;
}

/**
 * Writes what changed between two boards onto each card's activity: a move between statuses, a session
 * attached or detached, a card imported from Jira. Every path that writes the board goes through it,
 * so auto-linking and imports are recorded the same as a move on screen.
 */
export function recordActivity(before: TodoBoard, after: TodoBoard, actor: TodoActor, now: number): TodoBoard {
  const previous = new Map(before.cards.map((card) => [card.id, card]));
  const cards = after.cards.map((card) => withActivity(card, linesFor(before, after, previous.get(card.id), card, actor, now)));
  return cards.some((card, index) => card !== after.cards[index]) ? { ...after, cards } : after;
}
