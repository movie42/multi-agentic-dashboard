import { create } from "zustand";
import type { AgentCard } from "@/common/board/types";

/** Opening a terminal or a session returns no id; past this the one that was opened is assumed lost. */
export const ARRIVAL_TTL_MS = 90_000;

export type ArrivalKind = "shell" | "session";

interface ExpectedArrival {
  worktreePath: string;
  kind: ArrivalKind;
  /** What the worktree already had, so the opened one is the first id outside this set. */
  knownIds: string[];
  at: number;
}

export const useArrivalStore = create<{ expected: ExpectedArrival[] }>(() => ({ expected: [] }));

const fits = (kind: ArrivalKind, worktreePath: string) => (agent: AgentCard) =>
  agent.worktreePath === worktreePath && (kind === "shell" ? agent.agentType === "shell" : agent.agentType !== "shell" && agent.parentId === null);

/** Notes that a terminal or a session was just asked for in this worktree. */
export function expectArrival(worktreePath: string, kind: ArrivalKind, agents: readonly AgentCard[], now = Date.now()): void {
  const knownIds = agents.filter(fits(kind, worktreePath)).map((agent) => agent.id);
  useArrivalStore.setState((state) => ({ expected: [...state.expected, { worktreePath, kind, knownIds, at: now }] }));
}

/** The ids that arrived since they were asked for; each expectation is used up by one, and old ones are dropped. */
export function settleArrivals(agents: readonly AgentCard[], now = Date.now()): string[] {
  const arrived: string[] = [];
  const left = useArrivalStore.getState().expected.filter((entry) => {
    if (now - entry.at > ARRIVAL_TTL_MS) return false;
    const found = agents.find((agent) => fits(entry.kind, entry.worktreePath)(agent) && !entry.knownIds.includes(agent.id) && !arrived.includes(agent.id));
    if (!found) return true;
    arrived.push(found.id);
    return false;
  });
  if (left.length !== useArrivalStore.getState().expected.length) useArrivalStore.setState({ expected: left });
  return arrived;
}
