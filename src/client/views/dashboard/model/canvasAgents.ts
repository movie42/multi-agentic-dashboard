import type { AgentCard } from "@/common/board/types";

/**
 * The sessions the all-projects canvas draws: those in view, plus every session outside any project — each sia's
 * own session among them, which no project focus or search hides. A sia's session has no title of its own, so it
 * is drawn under her name.
 */
export function canvasAgentsOf(visible: readonly AgentCard[], all: readonly AgentCard[], bots: readonly { id: string; name: string }[]): AgentCard[] {
  const shown = new Set(visible.map((agent) => agent.id));
  const outside = all.filter((agent) => !agent.repo && agent.orchestration?.conductor && !shown.has(agent.id));
  return [...visible, ...outside].map((agent) => {
    const botId = agent.orchestration?.conductor?.bot;
    return botId ? { ...agent, title: bots.find((bot) => bot.id === botId)?.name ?? botId } : agent;
  });
}
