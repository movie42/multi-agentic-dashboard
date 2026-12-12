import { describe, expect, it } from "vitest";
import type { WorktreeSummary } from "@/common/board/types";
import { DEFAULT_ROLES } from "@/common/roles/roles";
import type { RunnerLaunchRequest, RunnerSession } from "@/common/runner/types";
import type { SketchAgent, SketchItem } from "@/common/sketch/types";
import { CanvasAgents } from "./CanvasAgents";

const agent = (id: string, overrides: Partial<SketchAgent> = {}): SketchAgent => ({
  kind: "agent", id, x: 0, y: 0, w: 100, h: 100, color: "ink", shape: "rect", role: null, persona: null, prompt: `${id} 일`, model: null, effort: null, sessionId: null, cwd: "/repo", ...overrides,
});
const arrow = (id: string, from: string, to: string, label?: string): SketchItem => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", from, to, ...(label ? { label } : {}) });
const worktree = { path: "/repo", projectPath: "/repo", repo: "repo", branch: "main", isMain: true } as unknown as WorktreeSummary;

function setup(failOn: string | null = null) {
  const launched: RunnerLaunchRequest[] = [];
  let next = 0;
  const agents = new CanvasAgents({
    roles: async () => [...DEFAULT_ROLES],
    worktrees: async () => [worktree],
    runner: {
      launch: async (request) => {
        if (failOn !== null && `${request.prompt ?? ""}${request.harness ?? ""}`.includes(failOn)) throw new Error("러너가 거절했어요");
        launched.push(request);
        return { id: `s${(next += 1)}` } as RunnerSession;
      },
      handoff: async () => {},
    },
  });
  return { agents, launched };
}

describe("CanvasAgents", () => {
  it("starts only the chosen agent; the agents after it start when their turn comes", async () => {
    const { agents, launched } = setup();
    const items = [agent("a"), agent("j", { shape: "diamond" }), agent("p"), arrow("1", "a", "j"), arrow("2", "j", "p", "통과")];
    const { started } = await agents.start(items, "a");
    expect(started).toEqual({ a: "s1" });
    expect(launched).toHaveLength(1);
    expect(launched[0]).toMatchObject({ cwd: "/repo", prompt: "a 일", model: "opus" });
  });

  it("starts an agent the arrows lead to with its own request when a person starts it", async () => {
    const { agents, launched } = setup();
    await agents.start([agent("a", { sessionId: "old" }), agent("b"), arrow("1", "a", "b")], "b");
    expect(launched[0]?.prompt).toBe("b 일");
  });

  it("starts the 둥근 끝 shape as a conductor over its worktree", async () => {
    const { agents, launched } = setup();
    await agents.start([agent("c", { shape: "terminal" })], "c");
    expect(launched[0]?.conductor?.scope).toMatchObject({ kind: "worktree", root: "/repo" });
  });

  it("refuses an agent with no folder to work in", async () => {
    const { agents } = setup();
    await expect(agents.start([agent("a", { cwd: null })], "a")).rejects.toThrow("작업 폴더");
  });

  it("returns why the launch failed", async () => {
    const { agents } = setup("a 일");
    expect(await agents.start([agent("a")], "a")).toEqual({ started: {}, error: "러너가 거절했어요" });
  });

  it("starts the diamond shape as a judge with the branch tool", async () => {
    const { agents, launched } = setup();
    await agents.start([agent("j", { shape: "diamond" })], "j");
    expect(launched[0]).toMatchObject({ judge: true });
  });
});
