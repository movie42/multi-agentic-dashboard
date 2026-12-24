import { describe, expect, it } from "vitest";
import type { SketchItem } from "@/common/sketch/types";
import { agentCard, worktreeSummary } from "../../../../../test/fixtures";
import { buildGraph } from "./graph";
import { withArrowLines, withoutCanvasAgents } from "./canvasGraph";

const placedAgent = (sessionId: string): SketchItem => ({ kind: "agent", id: `item-${sessionId}`, x: 0, y: 0, w: 200, h: 140, color: "ink", shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId, cwd: "/p/shop-a" });

const arrow: SketchItem = { kind: "arrow", id: "r", x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from: "item-s1", to: "item-s2", label: "기록" };

it("reads an arrow between two agent shapes as a line that hands the answer on when a turn ends", () => {
  const graph = buildGraph([], [], [], [], []);
  expect(withArrowLines(graph, [placedAgent("s1"), placedAgent("s2"), arrow]).edges).toMatchObject([{ id: "arrow:r", kind: "next", from: "item-s1", to: "item-s2", flow: { arrowId: "r", name: "기록" } }]);
});

describe("withoutCanvasAgents", () => {
  it("leaves a session started from a canvas shape out of the auto layout, so it shows only as its shape", () => {
    const graph = buildGraph([agentCard({ id: "s1", worktreeId: "/p/shop-a" }), agentCard({ id: "s2", worktreeId: "/p/shop-a" })], [worktreeSummary({ worktreeId: "/p/shop-a", path: "/p/shop-a" })], [], [], []);
    const shown = withoutCanvasAgents(graph, [placedAgent("s1")]);
    expect([...shown.nodes.keys()]).toEqual(["s2"]);
    expect(shown.clusters.flatMap((cluster) => cluster.nodeIds)).toEqual(["s2"]);
  });

  it("keeps a line between two shapes' sessions unless an arrow already shows it", () => {
    const links = [{ id: "l", from: "s1", to: "s2", kind: "next" as const, paused: false, prompt: null, trips: 0, createdAt: 0 }];
    const graph = buildGraph([agentCard({ id: "s1", orchestration: { conductor: null, parentId: null, links } }), agentCard({ id: "s2" })], [], [], [], []);
    const shapes = [placedAgent("s1"), placedAgent("s2")];
    expect(withoutCanvasAgents(graph, shapes).edges.map((edge) => edge.id)).toEqual(["l"]);
    expect(withoutCanvasAgents(graph, [...shapes, arrow]).edges).toEqual([]);
  });

  it("keeps the work one shape's session handed another in sight next to their arrow", () => {
    const links = [{ id: "l", from: "s1", to: "s2", kind: "delegate" as const, paused: false, prompt: "일", trips: 0, createdAt: 0 }];
    const graph = buildGraph([agentCard({ id: "s1", orchestration: { conductor: null, parentId: null, links } }), agentCard({ id: "s2" })], [], [], [], []);
    expect(withoutCanvasAgents(graph, [placedAgent("s1"), placedAgent("s2"), arrow]).edges.map((edge) => edge.id)).toEqual(["l"]);
  });

  it("returns the same graph when no shape holds a session", () => {
    const graph = buildGraph([agentCard({ id: "s1", worktreeId: "/p/shop-a" })], [], [], [], []);
    expect(withoutCanvasAgents(graph, [])).toBe(graph);
  });
});
