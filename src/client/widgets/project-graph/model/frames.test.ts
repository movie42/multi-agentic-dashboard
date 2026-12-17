import { describe, expect, it } from "vitest";
import type { WorktreeSummary } from "@/common/board/types";
import { agentCard } from "../../../../../test/fixtures";
import { buildGraph, clusterId, projectKey } from "./graph";
import { frameRects, sketchFramesOf } from "./frames";

function worktree(path: string): WorktreeSummary {
  return {
    worktreeId: path,
    repo: "shop",
    name: path.split("/").pop() ?? path,
    branch: null,
    path,
    projectPath: "/p/shop",
    isMain: false,
    parentWorktreeId: null,
    unread: false,
    lastActivityAt: null,
    flowTasks: [],
    otherFlowTasks: [],
    pullRequest: { kind: "none" },
    jira: { kind: "not-applicable" },
    featureId: null,
  };
}

describe("frameRects with drawings that widen a frame", () => {
  const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", repo: "shop" })];
  const graph = buildGraph(agents, [worktree("/p/shop-a")], [], [], agents, { repos: ["shop"] });
  const positions = new Map([["a", { x: 100, y: 100 }]]);
  const rects = (extents?: Map<string, { x: number; y: number; w: number; h: number }[]>) =>
    frameRects({ graph, positions, anchorOf: () => ({ x: 0, y: 0 }), sizes: {}, areas: [], projectFrames: true, ...(extents ? { extents } : {}) });
  const wt = clusterId("/p/shop-a");

  it("grows a worktree frame to wrap a section put in it, and its project frame with it, keeping where the section sits", () => {
    const base = rects().clusters.get(wt)!;
    const grown = rects(new Map([[wt, [{ x: 40, y: 60, w: 900, h: 700 }]]]));
    expect(grown.clusters.get(wt)).toEqual({ x: base.x, y: base.y, w: 940, h: 760 });
    const project = grown.projects.find((entry) => entry.repo === "shop")!.rect;
    expect(project.x + project.w).toBeGreaterThan(base.x + 940);
  });

  it("places drawings by the frame's corner before its drawings widened it, so a section sticking out up-left does not chase itself", () => {
    const base = rects().clusters.get(wt)!;
    const grown = rects(new Map([[wt, [{ x: -200, y: -100, w: 100, h: 100 }]]]));
    expect(grown.clusters.get(wt)).toMatchObject({ x: base.x - 200, y: base.y - 100 });
    expect(sketchFramesOf(grown).origins.get(wt)).toEqual({ x: base.x, y: base.y });
  });

  it("widens a project frame by a section put straight in it", () => {
    const key = projectKey("shop");
    const base = rects().projects[0]!.rect;
    const grown = rects(new Map([[key, [{ x: 0, y: 0, w: base.w + 500, h: 50 }]]])).projects[0]!.rect;
    expect(grown).toEqual({ ...base, w: base.w + 500 });
  });

});

