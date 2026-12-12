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
  const links: Array<{ from: string; to: string; label: string | null }> = [];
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
      connect: async (from, to, _kind, _prompt, label) => void links.push({ from, to, label }),
    },
  });
  return { agents, launched, links };
}

describe("CanvasAgents", () => {
  it("starts an agent and the agents after it, then joins them along the arrows", async () => {
    const { agents, launched, links } = setup();
    const items = [agent("a"), agent("j", { shape: "diamond" }), agent("p"), arrow("1", "a", "j"), arrow("2", "j", "p", "통과")];
    const { started } = await agents.start(items, "a");
    expect(started).toEqual({ a: "s1", j: "s2", p: "s3" });
    expect(launched[0]).toMatchObject({ cwd: "/repo", prompt: "a 일", model: "opus" });
    expect(launched[1]?.prompt).toBeUndefined();
    expect(links).toEqual([{ from: "s1", to: "s2", label: null }, { from: "s2", to: "s3", label: "통과" }]);
  });

  it("joins a new agent to one already running", async () => {
    const { agents, links } = setup();
    await agents.start([agent("a", { sessionId: "old" }), agent("b"), arrow("1", "a", "b")], "b");
    expect(links).toEqual([{ from: "old", to: "s1", label: null }]);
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

  it("keeps a label only on lines leaving a judge, so a work agent's labelled arrow still fires", async () => {
    const { agents, links } = setup();
    await agents.start([agent("a"), agent("b"), arrow("1", "a", "b", "통과")], "a");
    expect(links).toEqual([{ from: "s1", to: "s2", label: null }]);
  });

  it("returns the sessions that started and joins them when a later launch fails", async () => {
    const { agents, links } = setup("c 일");
    const result = await agents.start([agent("a"), agent("b"), agent("c"), arrow("1", "a", "b"), arrow("2", "b", "c")], "a");
    expect(result).toEqual({ started: { a: "s1", b: "s2" }, error: "러너가 거절했어요" });
    expect(links).toEqual([{ from: "s1", to: "s2", label: null }]);
  });

  it("launches nothing when one agent of the chain cannot start at all", async () => {
    const { agents, launched } = setup();
    await expect(agents.start([agent("a"), agent("b", { cwd: null }), arrow("1", "a", "b")], "a")).rejects.toThrow("작업 폴더");
    expect(launched).toEqual([]);
  });
});
