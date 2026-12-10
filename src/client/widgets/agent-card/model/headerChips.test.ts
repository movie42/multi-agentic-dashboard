import { describe, expect, it } from "vitest";
import { agentCard, worktreeSummary } from "../../../../../test/fixtures";
import { showsWorktreeName } from "./headerChips";

describe("showsWorktreeName", () => {
  it("leaves the worktree name to the clickable Jira chip when the name is that worktree's issue key", () => {
    const agent = agentCard({ worktreeName: "ABC-610", branch: "feat/ABC-610" });
    const worktree = worktreeSummary({ jira: { kind: "found", key: "ABC-610", url: "https://abc.atlassian.net/browse/ABC-610", status: "작업 중" } });
    expect(showsWorktreeName(agent, worktree)).toBe(false);
  });

  it("keeps a worktree name that is not the issue key, and hides one equal to the branch", () => {
    const worktree = worktreeSummary({ jira: { kind: "loading", key: "ABC-610", url: null } });
    expect(showsWorktreeName(agentCard({ worktreeName: "결제 수정", branch: "feat/ABC-610" }), worktree)).toBe(true);
    expect(showsWorktreeName(agentCard({ worktreeName: "feat/x", branch: "feat/x" }), null)).toBe(false);
  });
});
