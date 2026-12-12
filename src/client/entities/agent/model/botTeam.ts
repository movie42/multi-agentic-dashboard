import type { AgentCard } from "@/common/board/types";
import { groupAgents } from "./classify";
import type { RestOf } from "./useRestOverrides";

export interface BotTeam {
  /** The bot's own session; null while it is asleep. */
  bot: AgentCard | null;
  /** The bot and every session it handed work to, directly or through the conductors it opened, in board order. */
  members: AgentCard[];
}

export function botTeam(agents: readonly AgentCard[], botId: string): BotTeam {
  const bot = agents.find((agent) => agent.orchestration?.conductor?.bot === botId) ?? null;
  if (!bot) return { bot: null, members: [] };
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const underBot = (agent: AgentCard | undefined, seen: ReadonlySet<string>): boolean => {
    if (!agent || seen.has(agent.id)) return false;
    if (agent.id === bot.id) return true;
    return underBot(agent.parentId ? byId.get(agent.parentId) : undefined, new Set([...seen, agent.id]));
  };
  return { bot, members: agents.filter((agent) => underBot(agent, new Set())) };
}

/** What one sia is up to, for the side menu and the sia list. */
export interface SiaStatus {
  state: "working" | "needs-me" | "idle";
  /** Her sessions, herself included, waiting on the person. */
  waiting: number;
  /** The title of the session that matters most right now: one waiting on the person, else one working. */
  doing: string | null;
  /** Sessions she handed work to. */
  delegated: number;
}

export function siaStatus(team: BotTeam, restOf: RestOf): SiaStatus {
  const groups = groupAgents(team.members, restOf);
  const handedOut = (agent: AgentCard) => agent.id !== team.bot?.id;
  const focus = groups.needsMe.find(handedOut) ?? groups.working.find(handedOut) ?? null;
  return {
    state: groups.needsMe.length > 0 ? "needs-me" : groups.working.length > 0 ? "working" : "idle",
    waiting: groups.needsMe.length,
    doing: focus ? (focus.session?.title ?? focus.title ?? focus.worktreeName) : null,
    delegated: team.members.filter(handedOut).length,
  };
}
