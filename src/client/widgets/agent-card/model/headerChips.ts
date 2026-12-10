import type { AgentCard, WorktreeSummary } from "@/common/board/types";

/**
 * A worktree named after its own issue key already shows as the Jira chip, which opens the issue;
 * a name equal to the branch already shows as the branch chip.
 */
export function showsWorktreeName(agent: AgentCard, worktree: WorktreeSummary | null): boolean {
  if (agent.worktreeName === agent.branch) return false;
  return !(worktree && worktree.jira.kind !== "not-applicable" && worktree.jira.key === agent.worktreeName);
}
