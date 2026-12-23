import type { AgentCard } from "@/common/board/types";
import { displayStateOf } from "./classify";
import { turnKey } from "./unseenTurn";
import type { RestOf } from "./useRestOverrides";

const finishedAtOf = (agent: AgentCard) => agent.finishedAt ?? agent.stateSince ?? 0;

function hasFinished(agent: AgentCard, restOf?: RestOf): boolean {
  if (agent.agentType === "shell" || agent.orchestration?.conductor) return false;
  if (agent.state !== "done" || agent.interrupted || agent.finishedAt === null) return false;
  return displayStateOf({ ...agent, dormant: false }, restOf) === "done";
}

export function finishedSessions(agents: readonly AgentCard[], restOf?: RestOf): AgentCard[] {
  return agents.filter((agent) => hasFinished(agent, restOf)).sort((a, b) => finishedAtOf(b) - finishedAtOf(a) || a.id.localeCompare(b.id));
}

export interface FinishedStop {
  agent: AgentCard;
  visited: string[];
}

export function nextFinished(finished: readonly AgentCard[], visited: readonly string[]): FinishedStop | null {
  const unvisited = finished.find((agent) => !visited.includes(turnKey(agent)));
  const agent = unvisited ?? finished[0];
  if (!agent) return null;
  return { agent, visited: unvisited ? [...visited, turnKey(agent)] : [turnKey(agent)] };
}
