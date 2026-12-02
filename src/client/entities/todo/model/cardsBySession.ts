import type { AgentCard } from "@/common/board/types";
import type { TodoCard, TodoStatus } from "@/common/todos/types";

/**
 * The to-do cards a session on the canvas belongs to. A card keeps the runner id the daemon attached
 * or the Claude conversation id the board linked, so both are looked up; a conductor a bot opened for
 * a card also names it in `cardId`.
 */
export function cardsOfAgent(cards: readonly TodoCard[]): (agent: AgentCard) => TodoCard[] {
  const live = cards.filter((card) => !card.archivedAt && !card.hidden);
  const bySession = new Map<string, TodoCard[]>();
  for (const card of live) for (const id of card.sessionIds) bySession.set(id, [...(bySession.get(id) ?? []), card]);
  const byId = new Map(live.map((card) => [card.id, card]));
  return (agent) => {
    const found = [
      ...(bySession.get(agent.id) ?? []),
      ...(agent.session ? (bySession.get(agent.session.id) ?? []) : []),
      ...(agent.orchestration?.conductor?.cardId ? [byId.get(agent.orchestration.conductor.cardId)].flatMap((card) => card ?? []) : []),
    ];
    return [...new Map(found.map((card) => [card.id, card])).values()];
  };
}

export interface CardLabel {
  key: string;
  status: string | null;
}

export function cardLabel(card: TodoCard, statuses: readonly TodoStatus[]): CardLabel {
  return { key: card.jira[0]?.key ?? card.title, status: statuses.find((status) => status.id === card.statusId)?.name ?? null };
}
