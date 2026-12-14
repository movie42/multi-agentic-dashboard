import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLES } from "../../src/common/roles/roles.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import type { SketchAgent, SketchItem } from "../../src/common/sketch/types.ts";
import { MAX_TRIPS } from "../../src/common/orchestration/types.ts";
import { CanvasFlow, followersOf } from "./canvasFlow.ts";

const agent = (id: string, extra: Partial<SketchAgent> = {}): SketchAgent => ({
  kind: "agent",
  id,
  x: 0,
  y: 0,
  w: 220,
  h: 140,
  color: "ink",
  shape: "rect",
  role: null,
  persona: null,
  prompt: `${id} 일`,
  model: null,
  effort: null,
  sessionId: null,
  cwd: "/repo",
  ...extra,
});
const arrow = (id: string, from: string, to: string, label?: string): SketchItem => ({
  kind: "arrow",
  id,
  x1: 0,
  y1: 0,
  x2: 1,
  y2: 1,
  color: "ink",
  from,
  to,
  ...(label ? { label } : {}),
});

function setup(items: SketchItem[], alive: ReadonlySet<string> = new Set()) {
  let boards: Record<string, SketchItem[]> = { ":all": items };
  const launched: RunnerLaunchRequest[] = [];
  const delivered: { to: string; text: string }[] = [];
  const flow = new CanvasFlow({
    boards: async () => boards,
    update: async (edit) => {
      boards = edit(boards) ?? boards;
    },
    roles: async () => DEFAULT_ROLES,
    launch: async (request) => {
      launched.push(request);
      return { id: `s-${launched.length}` } as RunnerSession;
    },
    alive: (id) => alive.has(id),
    deliver: (to, text) => {
      delivered.push({ to, text });
      return true;
    },
    trust: vi.fn(async () => {}),
  });
  return { flow, launched, delivered, board: () => boards[":all"] ?? [] };
}

describe("followersOf", () => {
  it("follows every arrow to an agent, and only the picked branch out of a judge", () => {
    const items = [agent("a"), agent("b"), agent("c"), agent("d"), arrow("1", "a", "b", "통과"), arrow("2", "a", "c", "실패"), arrow("3", "a", "d")];
    expect(followersOf(items, "a", { judge: false, picked: null }).map((item) => item.id)).toEqual(["b", "c", "d"]);
    expect(followersOf(items, "a", { judge: true, picked: "통과" }).map((item) => item.id)).toEqual(["b", "d"]);
    expect(followersOf(items, "a", { judge: true, picked: null }).map((item) => item.id)).toEqual(["d"]);
  });

  it("does not follow an arrow to a session box or a note", () => {
    const items = [agent("a"), { kind: "note", id: "n", x: 0, y: 0, w: 1, h: 1, color: "yellow", text: "" } as SketchItem, arrow("1", "a", "n"), arrow("2", "a", "session-1")];
    expect(followersOf(items, "a", { judge: false, picked: null })).toEqual([]);
  });
});

describe("CanvasFlow", () => {
  it("starts an agent that has not started with the previous answer, and records its session", async () => {
    const { flow, launched, board } = setup([agent("a", { sessionId: "sa" }), agent("b"), arrow("1", "a", "b")]);
    await flow.afterTurn("sa", "5", null);
    expect(launched).toHaveLength(1);
    expect(launched[0]).toMatchObject({ cwd: "/repo" });
    expect(launched[0]?.prompt).toContain("5");
    expect(launched[0]?.harness).toContain("b 일");
    expect(board().find((item) => item.id === "b")).toMatchObject({ sessionId: "s-1" });
  });

  it("puts the answer into a follower that is already running", async () => {
    const { flow, launched, delivered } = setup([agent("a", { sessionId: "sa" }), agent("b", { sessionId: "sb" }), arrow("1", "a", "b")], new Set(["sb"]));
    await flow.afterTurn("sa", "5", null);
    expect(launched).toEqual([]);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.to).toBe("sb");
    expect(delivered[0]?.text).toContain("5");
  });

  it("queues the answer for a follower busy with a turn, and starts no second session for it", async () => {
    const { flow, launched, delivered, board } = setup([agent("a", { sessionId: "sa" }), agent("b", { sessionId: "sb" }), arrow("1", "a", "b")], new Set(["sb"]));
    await flow.afterTurn("sa", "5", null);
    await flow.afterTurn("sa", "6", null);
    expect(launched).toEqual([]);
    expect(delivered.map((each) => each.to)).toEqual(["sb", "sb"]);
    expect(board().find((item) => item.id === "b")).toMatchObject({ sessionId: "sb" });
  });

  it("stops handing answers around a loop of arrows after a few rounds, and opens it again when a person starts a turn", async () => {
    const items = [agent("a", { sessionId: "sa" }), agent("b", { sessionId: "sb" }), arrow("1", "a", "b"), arrow("2", "b", "a")];
    const { flow, delivered } = setup(items, new Set(["sa", "sb"]));
    await flow.afterTurn("sa", "시작", null);
    for (let round = 0; round < 10; round++) {
      await flow.afterTurn("sb", `b ${round}`, null);
      await flow.afterTurn("sa", `a ${round}`, null);
    }
    const handed = delivered.length;
    expect(handed).toBeLessThanOrEqual(2 * MAX_TRIPS);
    flow.personPrompted("sa");
    await flow.afterTurn("sa", "다시", null);
    expect(delivered.length).toBe(handed + 1);
  });

  it("follows only the branch a judge picked", async () => {
    const items = [agent("j", { sessionId: "sj", shape: "diamond" }), agent("ok"), agent("no"), arrow("1", "j", "ok", "통과"), arrow("2", "j", "no", "실패")];
    const { flow, board } = setup(items);
    await flow.afterTurn("sj", "통과예요", "통과");
    expect(board().find((item) => item.id === "ok")).toMatchObject({ sessionId: "s-1" });
    expect(board().find((item) => item.id === "no")).toMatchObject({ sessionId: null });
  });

  it("starts a follower once when two turns end together", async () => {
    const items = [agent("a", { sessionId: "sa" }), agent("c", { sessionId: "sc" }), agent("b"), arrow("1", "a", "b"), arrow("2", "c", "b")];
    const { flow, launched } = setup(items);
    await Promise.all([flow.afterTurn("sa", "x", null), flow.afterTurn("sc", "y", null)]);
    expect(launched).toHaveLength(1);
  });

  it("does nothing for a session no canvas holds", async () => {
    const { flow, launched, delivered } = setup([agent("a"), agent("b"), arrow("1", "a", "b")]);
    await flow.afterTurn("other", "5", null);
    expect(launched).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("gives a judge the labels of its arrows to pick from, and a work agent none", async () => {
    const items = [agent("j", { sessionId: "sj", shape: "diamond" }), agent("w", { sessionId: "sw" }), agent("ok"), arrow("1", "j", "ok", "통과"), arrow("2", "j", "ok", "실패"), arrow("3", "w", "ok", "통과")];
    const { flow } = setup(items);
    expect(await flow.branchesOf("sj")).toEqual(["통과", "실패"]);
    expect(await flow.branchesOf("sw")).toEqual([]);
    expect(await flow.branchesOf("other")).toEqual([]);
  });

  it("follows the one branch a judge named in its answer when it picked none with the tool", async () => {
    const items = [agent("j", { sessionId: "sj", shape: "diamond" }), agent("ok"), agent("no"), arrow("1", "j", "ok", "통과"), arrow("2", "j", "no", "실패")];
    const { flow, board } = setup(items);
    await flow.afterTurn("sj", "통과", null);
    expect(board().find((item) => item.id === "ok")).toMatchObject({ sessionId: "s-1" });
    expect(board().find((item) => item.id === "no")).toMatchObject({ sessionId: null });
  });

  it("holds both branches when the answer names both", async () => {
    const items = [agent("j", { sessionId: "sj", shape: "diamond" }), agent("ok"), agent("no"), arrow("1", "j", "ok", "통과"), arrow("2", "j", "no", "실패")];
    const { flow, launched } = setup(items);
    await flow.afterTurn("sj", "통과인지 실패인지 모르겠어요", null);
    expect(launched).toEqual([]);
  });
});
