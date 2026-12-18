import type { AgentCard } from "@/common/board/types";
import { displayStateOf } from "./classify";
import type { RestOf } from "./useRestOverrides";

/** The canvas filter chips: 내 차례 · 작업 중 · 중단 · 대기 · 터미널. */
export type StateChip = "myTurn" | "working" | "paused" | "waiting" | "terminal";

export const STATE_CHIPS: readonly StateChip[] = ["myTurn", "working", "paused", "waiting", "terminal"];

export function chipOf(agent: AgentCard, restOf?: RestOf): StateChip {
  if (agent.agentType === "shell") return "terminal";
  switch (displayStateOf(agent, restOf)) {
    case "working":
      return "working";
    case "paused":
      return "paused";
    case "idle":
    case "dormant":
      return "waiting";
    case "done":
    case "blocked":
    case "waiting":
      return "myTurn";
  }
}

export function countChips(agents: AgentCard[], restOf?: RestOf): Record<StateChip, number> {
  const counts: Record<StateChip, number> = { myTurn: 0, working: 0, paused: 0, waiting: 0, terminal: 0 };
  for (const agent of agents) counts[chipOf(agent, restOf)] += 1;
  return counts;
}

/** No chip on keeps every session. */
export function matchesChips(agent: AgentCard, chips: readonly StateChip[], restOf?: RestOf): boolean {
  return chips.length === 0 || chips.includes(chipOf(agent, restOf));
}
