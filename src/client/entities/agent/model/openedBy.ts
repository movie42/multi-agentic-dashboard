import type { AgentCard } from "@/common/board/types";

export type OpenerKind = "sia" | "conductor" | "session" | "person";

export interface OpenedBy {
  /** Who opened the session itself: a bot, a conductor, a plain session (a terminal opened from it), or the person (no opener on the board). */
  kind: OpenerKind;
  /** The openers above the session, the topmost first and the direct parent last. */
  chain: AgentCard[];
}

/** Follows `parentId` up the board; a template run or the worktree wizard leaves none, so those count as the person's. */
export function openedBy(agent: AgentCard, agents: readonly AgentCard[]): OpenedBy {
  const byId = new Map(agents.map((each) => [each.id, each]));
  const chain: AgentCard[] = [];
  const seen = new Set([agent.id]);
  // eslint-disable-next-line no-restricted-syntax -- walks up the parent chain until it ends or loops
  for (let parent = agent.parentId ? byId.get(agent.parentId) : undefined; parent && !seen.has(parent.id); parent = parent.parentId ? byId.get(parent.parentId) : undefined) {
    seen.add(parent.id);
    chain.unshift(parent);
  }
  const direct = chain.at(-1);
  const kind: OpenerKind = !direct ? "person" : direct.orchestration?.conductor?.bot ? "sia" : direct.orchestration?.conductor ? "conductor" : "session";
  return { kind, chain };
}

const OPENER_LABEL: Record<OpenerKind, string> = { sia: "시아가 열었어요", conductor: "지휘자가 열었어요", session: "세션에서 열었어요", person: "내가 열었어요" };

export const openedByLabel = (kind: OpenerKind): string => OPENER_LABEL[kind];
