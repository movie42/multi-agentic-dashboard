import type { AgentCard } from "@/common/board/types";
import { chipOf } from "./stateChips";
import { turnKey } from "./unseenTurn";
import type { RestOf } from "./useRestOverrides";

function stoppedAt(agent: AgentCard): number {
  if (agent.state === "done" && agent.finishedAt === null) return 0;
  return agent.finishedAt ?? agent.stateSince ?? 0;
}

export function myTurnSessions(agents: readonly AgentCard[], restOf?: RestOf): AgentCard[] {
  return agents.filter((agent) => chipOf(agent, restOf) === "myTurn").sort((a, b) => stoppedAt(b) - stoppedAt(a) || a.id.localeCompare(b.id));
}

export interface TurnStop {
  agent: AgentCard;
  visited: string[];
}

export function nextMyTurn(turns: readonly AgentCard[], visited: readonly string[]): TurnStop | null {
  const unvisited = turns.find((agent) => !visited.includes(turnKey(agent)));
  const agent = unvisited ?? turns[0];
  if (!agent) return null;
  return { agent, visited: unvisited ? [...visited, turnKey(agent)] : [turnKey(agent)] };
}
