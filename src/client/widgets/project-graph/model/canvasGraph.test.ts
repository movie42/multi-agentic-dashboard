import { describe, expect, it } from "vitest";
import type { SketchItem } from "@/common/sketch/types";
import { agentCard, worktreeSummary } from "../../../../../test/fixtures";
import { buildGraph } from "./graph";
import { withoutCanvasAgents } from "./canvasGraph";

const placedAgent = (sessionId: string): SketchItem => ({ kind: "agent", id: `item-${sessionId}`, x: 0, y: 0, w: 200, h: 140, color: "ink", shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId, cwd: "/p/shop-a" });

describe("withoutCanvasAgents", () => {
  it("leaves a session started from a canvas shape out of the auto layout, so it shows only as its shape", () => {
    const graph = buildGraph([agentCard({ id: "s1", worktreeId: "/p/shop-a" }), agentCard({ id: "s2", worktreeId: "/p/shop-a" })], [worktreeSummary({ worktreeId: "/p/shop-a", path: "/p/shop-a" })], [], [], []);
    const shown = withoutCanvasAgents(graph, [placedAgent("s1")]);
    expect([...shown.nodes.keys()]).toEqual(["s2"]);
    expect(shown.clusters.flatMap((cluster) => cluster.nodeIds)).toEqual(["s2"]);
  });

  it("returns the same graph when no shape holds a session", () => {
    const graph = buildGraph([agentCard({ id: "s1", worktreeId: "/p/shop-a" })], [], [], [], []);
    expect(withoutCanvasAgents(graph, [])).toBe(graph);
  });
});
