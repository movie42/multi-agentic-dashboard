import type { AgentCard } from "@/common/board/types";

/**
 * The sessions the all-projects canvas draws: those in view, plus every session outside any project — each sia's
 * own session among them, which no project focus or search hides. A sia's box carries her name, and a sia made
 * from a worktree is drawn in that worktree's project; the rest stand on the canvas with no frame of their own.
 */
export function canvasAgentsOf(
  visible: readonly AgentCard[],
  all: readonly AgentCard[],
  bots: readonly { id: string; name: string; originProject: string | null }[],
  worktrees: readonly { projectPath: string; repo: string }[],
): AgentCard[] {
  const shown = new Set(visible.map((agent) => agent.id));
  const outside = all.filter(
    (agent) =>
      !agent.repo && agent.orchestration?.conductor && !shown.has(agent.id),
  );
  return [...visible, ...outside].map((agent) => {
    const botId = agent.orchestration?.conductor?.bot;
    if (!botId) return agent;
    const bot = bots.find((each) => each.id === botId);
    const name = bot?.name ?? botId;
    const repo =
      worktrees.find((worktree) => worktree.projectPath === bot?.originProject)
        ?.repo ?? agent.repo;
    return {
      ...agent,
      repo,
      title: name,
      session: agent.session ? { ...agent.session, title: name } : null,
    };
  });
}
