import { displayStateOf, type RestOf } from "@/client/entities/agent";
import { INBOX_STATUS_ID, type TodoBoard, type TodoCard } from "@/common/todos/types";
import { cardMotion, type CardMotion } from "./motion";
import type { SessionLookup } from "./sessions";

export type OverviewAsk = "permission" | "question" | "turn" | "done";

export const ASK_LABEL: Record<OverviewAsk, string> = {
  permission: "권한",
  question: "질문",
  turn: "내 차례",
  done: "끝으로 옮기기",
};

export interface OverviewRow {
  card: TodoCard;
  motion: CardMotion;
  asks: OverviewAsk[];
  lastChange: { text: string | null; at: number };
}

function asksOf(card: TodoCard, sessionOf: SessionLookup, restOf?: RestOf): OverviewAsk[] {
  const asks = card.sessionIds.flatMap((id): OverviewAsk[] => {
    const { agent } = sessionOf(id);
    if (!agent) return [];
    if (agent.permission) return ["permission"];
    const state = displayStateOf(agent, restOf);
    if (state === "blocked" || state === "waiting") return ["question"];
    return state === "done" ? ["turn"] : [];
  });
  return [...new Set([...asks, ...(card.doneSuggestedAt !== null ? (["done"] as const) : [])])];
}

function lastChangeOf(card: TodoCard): OverviewRow["lastChange"] {
  const candidates = [card.activity.at(-1), card.nowLine].filter((each): each is { text: string; at: number } => each !== undefined && each !== null);
  const latest = candidates.sort((a, b) => b.at - a.at)[0];
  return latest ? { text: latest.text, at: latest.at } : { text: null, at: card.updatedAt };
}

function rank(row: OverviewRow): number {
  if (row.asks.length > 0 || row.motion === "mine") return 0;
  return row.motion === "stale" ? 1 : 2;
}

/**
 * One row per card that is under way, cards in the first and the last status and the inbox left out: cards with
 * something for me first (the longest waiting on top), then the stale ones, then the rest, most recent first.
 */
export function overviewRows(board: TodoBoard, cards: readonly TodoCard[], sessionOf: SessionLookup, now: number, restOf?: RestOf): OverviewRow[] {
  const first = board.statuses[0]?.id;
  const last = board.statuses.at(-1)?.id;
  return cards
    .filter((card) => card.archivedAt === null && !card.hidden && card.statusId !== first && card.statusId !== last && card.statusId !== INBOX_STATUS_ID)
    .map((card) => ({
      card,
      motion: cardMotion(card.sessionIds.map(sessionOf), now, restOf),
      asks: asksOf(card, sessionOf, restOf),
      lastChange: lastChangeOf(card),
    }))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.lastChange.at - b.lastChange.at : b.lastChange.at - a.lastChange.at));
}
