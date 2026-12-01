import type { AgentCard } from "@/common/board/types";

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
