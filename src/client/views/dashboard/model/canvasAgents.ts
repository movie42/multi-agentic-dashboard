import type { AgentCard } from "@/common/board/types";

/**
 * The sessions the all-projects canvas draws: those in view, plus every session outside any project — each sia's
 * own session among them, which no project focus or search hides. A sia's box carries her name and stands in the
 * project she was made in or moved to; with none she stands on the canvas with no frame of her own. Until the list
 * of sias is read (`bots` undefined) sias stay off the canvas, so none is drawn under her id or in the wrong project
 * and pinned there.
 */
export function canvasAgentsOf(
  visible: readonly AgentCard[],
  all: readonly AgentCard[],
  bots: readonly { id: string; name: string; originProject: string | null }[] | undefined,
  worktrees: readonly { projectPath: string; repo: string }[],
): AgentCard[] {
  const shown = new Set(visible.map((agent) => agent.id));
  const outside = all.filter(
    (agent) =>
      !agent.repo && agent.orchestration?.conductor && !shown.has(agent.id),
  );
  return [...visible, ...outside].flatMap((agent) => {
    const botId = agent.orchestration?.conductor?.bot;
    if (!botId) return [agent];
    if (!bots) return [];
    const bot = bots.find((each) => each.id === botId);
    if (!bot) return [agent];
    const repo = worktrees.find((worktree) => worktree.projectPath === bot.originProject)?.repo ?? "";
    return [{ ...agent, repo, title: bot.name, session: agent.session ? { ...agent.session, title: bot.name } : null }];
  });
}
