import { describe, expect, it } from "vitest";
import type { WorktreeSummary } from "@/common/board/types";
import { resolveTree } from "@/common/sketch/tree";
import type { SketchItem } from "@/common/sketch/types";
import type { SessionArea } from "@/client/entities/session-area";
import { agentCard } from "../../../../../test/fixtures";
import { boxSizeOf, drawingReachOf, frameRects } from "./frames";
import { buildGraph, clusterId, projectKey, type ProjectGraph } from "./graph";
import { areaKey, autoLayout, CLUSTER_GAP, intersects, nodeRect, NODE_GAP, PROJECT_GAP, PROJECT_HEAD, PROJECT_PAD, type HeadWidths, type Point, type Rect, type Sizes } from "./layout";
import { missingPins, settleLayout } from "./settle";
import { tidyLayout, type TidyUnit } from "./tidy";

const conductor = { scope: { kind: "project" as const, root: "/p/shop", paths: [], projects: ["/p/shop"] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null };

const worktree = (path: string, repo: string): WorktreeSummary => ({
  worktreeId: path,
  repo,
  name: path,
  branch: null,
  path,
  projectPath: `/p/${repo}`,
  isMain: false,
  parentWorktreeId: null,
  unread: false,
  lastActivityAt: null,
  flowTasks: [],
  otherFlowTasks: [],
  pullRequest: { kind: "none" },
  jira: { kind: "not-applicable" },
  featureId: null,
});

interface Shape {
  projects: Record<string, number[]>;
  sias?: Record<string, number>;
  free?: number;
  leads?: Record<string, string[]>;
  areas?: Record<string, SessionArea[]>;
}

const wt = (repo: string, index: number) => clusterId(`/p/${repo}-${index}`);

function graphOf({ projects, sias = {}, free = 0, leads = {} }: Shape, projectFrames: boolean): ProjectGraph {
  const linksOf = (id: string) => (leads[id] ?? []).map((to) => ({ id: `${id}>${to}`, from: id, to, kind: "delegate" as const, prompt: null, paused: false, createdAt: 0, trips: 0 }));
  const agents = [
    ...Object.entries(projects).flatMap(([repo, counts]) => [
      ...counts.flatMap((count, index) => Array.from({ length: count }, (_, at) => agentCard({ id: `${repo}-${index}-${at}`, repo, worktreeId: `/p/${repo}-${index}` }))),
      ...Array.from({ length: sias[repo] ?? 0 }, (_, at) => agentCard({ id: `sia-${repo}-${at}`, repo, worktreeId: "", orchestration: { conductor, parentId: null, links: [] } })),
    ]),
    ...Array.from({ length: free }, (_, at) => agentCard({ id: `sia-${at}`, repo: "", worktreeId: "", orchestration: { conductor, parentId: null, links: linksOf(`sia-${at}`) } })),
  ];
  const worktrees = Object.entries(projects).flatMap(([repo, counts]) => counts.map((_, index) => worktree(`/p/${repo}-${index}`, repo)));
  return buildGraph(agents, worktrees, [], [], agents, projectFrames ? { repos: Object.keys(projects) } : {});
}

interface Board {
  shape: Shape;
  saved?: Record<string, Point>;
  sizes?: Sizes;
  headWidths?: HeadWidths;
  items?: SketchItem[];
  projectFrames?: boolean;
}

function open({ shape, saved = {}, sizes = {}, headWidths = {}, items = [], projectFrames = true }: Board) {
  const graph = graphOf(shape, projectFrames);
  const areasOf = (id: string) => shape.areas?.[id] ?? [];
  const areas = graph.clusters.flatMap((cluster) => areasOf(cluster.worktree.worktreeId).map((area) => ({ area, clusterId: cluster.id, memberIds: area.memberIds })));
  const inArea = new Set(areas.flatMap((entry) => entry.memberIds));
  const settledFrom = (spots: Record<string, Point>, drawn: SketchItem[]) =>
    settleLayout({ graph, auto: autoLayout(graph, { sizes, byProject: projectFrames, areasOf, headWidths }), saved: spots, inArea, sizes, areas, projectFrames, headWidths, ...drawingReachOf(drawn) });
  const pinned = (spots: Record<string, Point>, drawn: SketchItem[]) => {
    const settled = settledFrom(spots, drawn);
    return { ...spots, ...Object.fromEntries(missingPins(spots, settled.positions, settled.anchors, inArea)) };
  };
  const state = { saved: pinned(saved, items), items };
  const see = () => {
    const { positions, anchors } = settledFrom(state.saved, state.items);
    const frames = frameRects({ graph, positions, anchorOf: (id) => anchors.get(id) ?? { x: 0, y: 0 }, sizes, areas, projectFrames, headWidths, ...drawingReachOf(state.items) });
    const drawings = new Map(resolveTree(state.items, { frames: [], origins: frames.origins }).flatMap((item): Array<[string, Rect]> => ("w" in item ? [[item.id, { x: item.x, y: item.y, w: item.w, h: item.h }]] : [])));
    const sizeOf = boxSizeOf(graph, sizes);
    const box = (id: string) => nodeRect(positions.get(id)!, sizeOf(id));
    return {
      project: (repo: string) => frames.projects.find((entry) => entry.repo === repo)!.rect,
      worktree: (repo: string, index: number) => frames.clusters.get(wt(repo, index))!,
      box,
      area: (id: string) => frames.areas.find((entry) => entry.area.id === id)!.rect,
      drawing: (id: string) => drawings.get(id)!,
      all: {
        ...Object.fromEntries([...positions.keys()].map((id) => [id, box(id)])),
        ...Object.fromEntries([...frames.clusters]),
        ...Object.fromEntries(frames.projects.filter((entry) => entry.repo !== "").map((entry) => [projectKey(entry.repo), entry.rect])),
        ...Object.fromEntries(frames.areas.map((entry) => [areaKey(entry.area.id), entry.rect])),
        ...Object.fromEntries(drawings),
      } as Record<string, Rect>,
      origin: (id: string) => frames.origins.get(id)!,
    };
  };
  const tidy = (unit: TidyUnit) => {
    const tidied = tidyLayout({ graph, saved: state.saved, inArea, sizes, areas, areasOf, projectFrames, headWidths, items: state.items }, unit);
    state.saved = pinned(tidied.positions, tidied.carry(state.items));
    state.items = tidied.carry(state.items);
    return see();
  };
  return {
    see,
    tidy,
    draw: (make: (now: ReturnType<typeof see>) => SketchItem[]) => {
      state.items = [...state.items, ...make(see())];
      state.saved = pinned(state.saved, state.items);
    },
  };
}

const section = (id: string, box: Rect, parent: string | null, origin: Point = { x: 0, y: 0 }, holds?: string[]): SketchItem => ({
  kind: "section",
  id,
  color: "gray",
  title: "섹션",
  ...box,
  ...(parent ? { parent: { id: parent, ...origin } } : {}),
  ...(holds ? { holds } : {}),
});

const corner = (rect: Rect): Point => ({ x: rect.x, y: rect.y });
const from = (origin: Rect, rect: Rect) => ({ ...rect, x: rect.x - origin.x, y: rect.y - origin.y });
const right = (rect: Rect) => rect.x + rect.w;
const bottom = (rect: Rect) => rect.y + rect.h;
const near = (actual: Record<string, Rect>, expected: Record<string, Rect>) =>
  Object.entries(expected).filter(([id, rect]) => (["x", "y", "w", "h"] as const).some((side) => Math.abs((actual[id]?.[side] ?? NaN) - rect[side]) > 0.01 || actual[id] === undefined)).map(([id]) => id);

const mixed: Board = {
  shape: { projects: { shop: [3, 1], web: [], docs: [1, 2, 1, 1], app: [0], api: [5] }, sias: { shop: 2 } },
  sizes: { [projectKey("web")]: { w: 700, h: 900 }, "docs-1-0": { w: 500, h: 300 }, [wt("app", 0)]: { w: 600, h: 260 } },
  headWidths: { [projectKey("app")]: 880 },
};

describe("tidying the canvas", () => {
  it("stands the project frames in sidebar order with one gap between neighbours and between rows, by their drawn size", () => {
    const board = open({ ...mixed, saved: { [projectKey("web")]: { x: 5000, y: -900 }, "api-0-0": { x: -3000, y: 4000 } } });
    const now = board.tidy({ kind: "canvas" });
    const [shop, web, docs, app, api] = ["shop", "web", "docs", "app", "api"].map(now.project) as [Rect, Rect, Rect, Rect, Rect];
    expect(web.x - right(shop)).toBeCloseTo(PROJECT_GAP);
    expect(docs.x - right(web)).toBeCloseTo(PROJECT_GAP);
    expect([web.y, docs.y]).toEqual([shop.y, shop.y]);
    expect(app.y - Math.max(bottom(shop), bottom(web), bottom(docs))).toBeCloseTo(PROJECT_GAP);
    expect(api.x - right(app)).toBeCloseTo(PROJECT_GAP);
    expect(web).toMatchObject({ w: 700, h: 900 });
  });

  it("carries each project's inside along just as it was arranged", () => {
    const board = open({ ...mixed, saved: { "shop-0-1": { x: 900, y: 1300 }, "docs-1-1": { x: -700, y: 5000 } } });
    const before = board.see();
    const after = board.tidy({ kind: "canvas" });
    for (const id of ["shop-0-0", "shop-0-1", "sia-shop-1", wt("shop", 1)]) expect(from(after.project("shop"), after.all[id]!)).toEqual(from(before.project("shop"), before.all[id]!));
    expect(from(after.project("docs"), after.all["docs-1-1"]!)).toEqual(from(before.project("docs"), before.all["docs-1-1"]!));
  });

  it("stands the worktree frames in rows on the canvas of one project, leaving their insides alone", () => {
    const board = open({ shape: { projects: { shop: [2, 1, 1] } }, projectFrames: false, saved: { "shop-0-1": { x: 400, y: 700 }, "shop-2-0": { x: 3000, y: 100 } } });
    const before = board.see();
    const after = board.tidy({ kind: "canvas" });
    const [a, b, c] = [0, 1, 2].map((index) => after.worktree("shop", index)) as [Rect, Rect, Rect];
    expect(b.x - right(a)).toBe(CLUSTER_GAP);
    expect(c.y - Math.max(bottom(a), bottom(b))).toBe(CLUSTER_GAP);
    expect(from(a, after.box("shop-0-1"))).toEqual(from(before.worktree("shop", 0), before.box("shop-0-1")));
  });

  it("moves a section around projects and what it holds as one block, and stands the rows clear of a section in no frame without moving it", () => {
    const board = open({ shape: { projects: { shop: [1], web: [1], docs: [1] } }, saved: { "web-0-0": { x: 3000, y: 0 } } });
    board.draw((now) => {
      const web = now.project("web");
      const shop = now.project("shop");
      return [
        section("around", { x: web.x - 50, y: web.y - 80, w: web.w + 100, h: web.h + 120 }, projectKey("web"), now.origin(projectKey("web")), [projectKey("web")]),
        section("free", { x: right(shop) + 100, y: shop.y + 20, w: 300, h: 200 }, null),
      ];
    });
    const before = board.see();
    const after = board.tidy({ kind: "canvas" });
    expect(from(after.project("web"), after.drawing("around"))).toEqual(from(before.project("web"), before.drawing("around")));
    expect(after.drawing("around").x - right(after.project("shop"))).toBeCloseTo(PROJECT_GAP);
    expect(after.project("docs").x - right(after.drawing("around"))).toBeCloseTo(PROJECT_GAP);
    expect(after.drawing("free")).toEqual(before.drawing("free"));
    for (const id of ["shop", "web", "docs"]) expect(intersects(after.drawing("free"), after.project(id))).toBe(false);
  });
});

describe("tidying a project", () => {
  it("lines up its 시아 and worktrees only, keeps the frame's corner and every other project", () => {
    const board = open({ ...mixed, saved: { "shop-0-0": { x: 40, y: 900 }, "shop-0-1": { x: 700, y: 1300 }, "shop-1-0": { x: 1500, y: 200 }, "sia-shop-1": { x: 1200, y: 1500 } } });
    const before = board.see();
    const after = board.tidy({ kind: "project", repo: "shop" });
    const shop = after.project("shop");
    expect(corner(shop)).toEqual(corner(before.project("shop")));
    expect(corner(after.box("sia-shop-0"))).toEqual({ x: shop.x + PROJECT_PAD, y: shop.y + PROJECT_HEAD });
    expect(after.box("sia-shop-1").x - right(after.box("sia-shop-0"))).toBe(CLUSTER_GAP);
    expect(after.worktree("shop", 0).y - bottom(after.box("sia-shop-0"))).toBe(CLUSTER_GAP);
    expect(after.worktree("shop", 1).y - bottom(after.worktree("shop", 0))).toBe(CLUSTER_GAP);
    expect(from(after.worktree("shop", 0), after.box("shop-0-1"))).toEqual(from(before.worktree("shop", 0), before.box("shop-0-1")));
    for (const repo of ["web", "docs", "app", "api"]) expect(after.project(repo)).toEqual(before.project(repo));
  });

  it("pushes a neighbour the tidied frame now covers just clear of it, and nothing else", () => {
    const saved = { "shop-0-0": { x: 0, y: 0 }, "shop-1-0": { x: 600, y: 0 }, "web-0-0": { x: 0, y: 330 }, "docs-0-0": { x: 3000, y: 0 } };
    const board = open({ shape: { projects: { shop: [1, 1], web: [1], docs: [1] } }, saved });
    const before = board.see();
    expect(intersects(before.project("shop"), before.project("web"))).toBe(false);
    const after = board.tidy({ kind: "project", repo: "shop" });
    expect(corner(after.project("shop"))).toEqual(corner(before.project("shop")));
    expect(after.project("web").y - bottom(after.project("shop"))).toBe(PROJECT_GAP);
    expect(after.project("web").x).toBe(before.project("web").x);
    expect(after.project("docs")).toEqual(before.project("docs"));
  });

  it("keeps a section around worktrees, a section of its own and its drawings where they belong", () => {
    const board = open({ shape: { projects: { shop: [1, 1, 1], web: [1] } }, saved: { "shop-1-0": { x: 900, y: 1200 }, "web-0-0": { x: 6000, y: 0 } } });
    board.draw((now) => {
      const around = now.worktree("shop", 1);
      const shop = now.project("shop");
      return [
        section("around", { x: around.x - 30, y: around.y - 50, w: around.w + 60, h: around.h + 80 }, wt("shop", 1), now.origin(wt("shop", 1)), [wt("shop", 1)]),
        section("own", { x: shop.x - 300, y: shop.y - 200, w: 200, h: 160 }, projectKey("shop"), now.origin(projectKey("shop"))),
        section("nested", { x: shop.x - 280, y: shop.y - 150, w: 60, h: 40 }, "own", { x: shop.x - 300, y: shop.y - 200 }),
      ];
    });
    const before = board.see();
    const after = board.tidy({ kind: "project", repo: "shop" });
    expect(corner(after.project("shop"))).toEqual(corner(before.project("shop")));
    expect(from(after.worktree("shop", 1), after.drawing("around"))).toEqual(from(before.worktree("shop", 1), before.drawing("around")));
    expect(after.drawing("around").y - bottom(after.worktree("shop", 0))).toBe(CLUSTER_GAP);
    expect(after.worktree("shop", 2).y - bottom(after.drawing("around"))).toBe(CLUSTER_GAP);
    expect(from(after.drawing("own"), after.drawing("nested"))).toEqual(from(before.drawing("own"), before.drawing("nested")));
    for (const index of [0, 1, 2]) expect(intersects(after.drawing("own"), after.worktree("shop", index))).toBe(false);
  });
});

describe("tidying a 시아 that controls sessions", () => {
  it("puts her right beside the project she controls, level with her worktree, not with the project she lay over", () => {
    const board = open({
      shape: { projects: { shop: [1, 2], web: [1], docs: [1], app: [1] }, free: 1, leads: { "sia-0": ["shop-1-0", "shop-1-1", "web-0-0"] } },
      saved: { "sia-0": { x: 30, y: 3010 }, "shop-0-0": { x: 0, y: 0 }, "app-0-0": { x: 0, y: 3000 } },
    });
    expect(intersects(board.see().box("sia-0"), board.see().project("app"))).toBe(true);
    const after = board.tidy({ kind: "canvas" });
    const sia = after.box("sia-0");
    expect(after.project("shop").x - right(sia)).toBe(CLUSTER_GAP);
    expect(sia.y).toBe(after.worktree("shop", 1).y);
    for (const repo of ["shop", "web", "docs", "app"]) expect(intersects(sia, after.project(repo))).toBe(false);
    expect(near(board.tidy({ kind: "canvas" }).all, after.all)).toEqual([]);
  });

  it("stacks two of them beside the same project without overlapping", () => {
    const board = open({ shape: { projects: { shop: [1], web: [1] }, free: 2, leads: { "sia-0": ["web-0-0"], "sia-1": ["web-0-0"] } }, saved: { "sia-0": { x: 5000, y: 0 }, "sia-1": { x: -3000, y: 900 } } });
    const after = board.tidy({ kind: "canvas" });
    for (const id of ["sia-0", "sia-1"]) expect(after.project("web").x - right(after.box(id))).toBe(CLUSTER_GAP);
    expect(after.box("sia-1").y - bottom(after.box("sia-0"))).toBe(NODE_GAP);
    for (const id of ["sia-0", "sia-1"]) expect(intersects(after.box(id), after.project("shop"))).toBe(false);
  });

  it("puts her beside her worktree on a canvas of one project", () => {
    const board = open({ shape: { projects: { shop: [1, 1, 1] }, free: 1, leads: { "sia-0": ["shop-1-0"] } }, saved: { "sia-0": { x: 4000, y: 3000 } }, projectFrames: false });
    const after = board.tidy({ kind: "canvas" });
    expect(after.worktree("shop", 1).x - right(after.box("sia-0"))).toBe(CLUSTER_GAP);
    expect(after.box("sia-0").y).toBe(after.worktree("shop", 1).y);
    expect(near(board.tidy({ kind: "canvas" }).all, after.all)).toEqual([]);
  });
});

describe("tidying a worktree", () => {
  it("lines up its sessions and areas only, one gap apart, keeping its corner and hand-set sizes", () => {
    const areas = { "/p/shop-0": [{ id: "doing", name: "하는 일", memberIds: ["shop-0-3"], collapsed: false }] };
    const sizes = { "shop-0-0": { w: 420, h: 240 } };
    const board = open({ shape: { projects: { shop: [4, 2] }, areas }, sizes, saved: { "shop-0-0": { x: 300, y: 500 }, "shop-0-1": { x: 1500, y: 300 }, "shop-1-1": { x: 900, y: 2500 } } });
    const before = board.see();
    const after = board.tidy({ kind: "worktree", id: wt("shop", 0) });
    expect(corner(after.worktree("shop", 0))).toEqual(corner(before.worktree("shop", 0)));
    expect(after.box("shop-0-0")).toMatchObject({ w: 420, h: 240 });
    expect(after.box("shop-0-1").x - right(after.box("shop-0-0"))).toBe(NODE_GAP);
    expect(after.area("doing").y - bottom(after.box("shop-0-0"))).toBe(NODE_GAP);
    expect(after.worktree("shop", 1)).toEqual(before.worktree("shop", 1));
    expect(from(after.worktree("shop", 1), after.box("shop-1-1"))).toEqual(from(before.worktree("shop", 1), before.box("shop-1-1")));
  });

  it("keeps the sessions lying on a section on it, and lines the rest up clear of it", () => {
    const board = open({ shape: { projects: { shop: [3] } }, saved: { "shop-0-0": { x: 0, y: 0 }, "shop-0-1": { x: 900, y: 40 }, "shop-0-2": { x: 200, y: 700 } } });
    board.draw((now) => {
      const seat = now.box("shop-0-0");
      return [section("sec", { x: seat.x - 30, y: seat.y - 40, w: seat.w + 60, h: seat.h + 80 }, wt("shop", 0), now.origin(wt("shop", 0)))];
    });
    const before = board.see();
    const after = board.tidy({ kind: "worktree", id: wt("shop", 0) });
    expect(from(after.drawing("sec"), after.box("shop-0-0"))).toEqual(from(before.drawing("sec"), before.box("shop-0-0")));
    expect(after.box("shop-0-2").x - right(after.box("shop-0-1"))).toBe(NODE_GAP);
    for (const id of ["shop-0-1", "shop-0-2"]) expect(intersects(after.drawing("sec"), after.box(id))).toBe(false);
    expect(corner(after.worktree("shop", 0))).toEqual(corner(before.worktree("shop", 0)));
  });

  it("moves a 시아 lying in it off the sessions it lines up, clear of the other worktrees", () => {
    const saved = { "shop-0-0": { x: 700, y: 200 }, "shop-0-1": { x: 700, y: 400 }, "shop-0-2": { x: 200, y: 700 }, "sia-shop-0": { x: 220, y: 280 } };
    const board = open({ shape: { projects: { shop: [3, 1] }, sias: { shop: 1 } }, saved });
    const after = board.tidy({ kind: "worktree", id: wt("shop", 0) });
    for (const id of ["shop-0-0", "shop-0-1", "shop-0-2", "shop-1-0"]) expect(intersects(after.box("sia-shop-0"), after.box(id))).toBe(false);
    expect(near(board.tidy({ kind: "worktree", id: wt("shop", 0) }).all, after.all)).toEqual([]);
  });

  it("leaves a section reaching over another project where it is", () => {
    const board = open({ shape: { projects: { shop: [3], web: [2] } } });
    board.draw((now) => [section("sec", { x: now.project("web").x + 20, y: bottom(now.project("web")) - 40, w: 300, h: 200 }, null)]);
    const before = board.see().drawing("sec");
    expect(board.tidy({ kind: "worktree", id: wt("shop", 0) }).drawing("sec")).toEqual(before);
  });
});

describe("any canvas", () => {
  const random = (seed: number) => {
    const state = { value: seed * 2654435761 };
    return (max: number) => {
      state.value = (Math.imul(state.value ^ (state.value >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
      return ((state.value ^ (state.value >>> 13)) >>> 0) % max;
    };
  };
  const boardOf = (seed: number) => {
    const pick = random(seed + 1);
    const repos = ["shop", "web", "docs", "app", "api"].slice(0, 2 + pick(4));
    const projects = Object.fromEntries(repos.map((repo) => [repo, Array.from({ length: pick(5) }, () => pick(5))]));
    const sias = Object.fromEntries(repos.map((repo) => [repo, pick(3)]));
    const ids = Object.entries(projects).flatMap(([repo, counts]) => counts.flatMap((count, index) => Array.from({ length: count }, (_, at) => `${repo}-${index}-${at}`)));
    const frames = [...repos.map(projectKey), ...Object.entries(projects).flatMap(([repo, counts]) => counts.map((_, index) => wt(repo, index)))];
    const board = open({
      shape: { projects, sias, free: pick(3), leads: { "sia-0": ids.filter(() => pick(6) === 0), "sia-1": ids.filter(() => pick(6) === 0) } },
      saved: Object.fromEntries(ids.filter(() => pick(3) === 0).map((id) => [id, { x: pick(4000) - 1000, y: pick(3000) - 1000 }])),
      sizes: Object.fromEntries([...ids.filter(() => pick(5) === 0).map((id) => [id, { w: 200 + pick(400), h: 88 + pick(300) }]), ...frames.filter(() => pick(4) === 0).map((id) => [id, { w: 240 + pick(900), h: 120 + pick(900) }])]),
      headWidths: Object.fromEntries(frames.filter(() => pick(3) === 0).map((id) => [id, 300 + pick(500)])),
    });
    board.draw((now) =>
      frames
        .filter(() => pick(4) === 0)
        .map((id): SketchItem => {
          const rect = now.all[id]!;
          const around = pick(3) === 0;
          return around
            ? section(`around ${id}`, { x: rect.x - 20 - pick(60), y: rect.y - 20 - pick(60), w: rect.w + 160, h: rect.h + 160 }, id, now.origin(id), [id])
            : section(`in ${id}`, { x: rect.x + pick(rect.w) - 100, y: rect.y + pick(rect.h) - 100, w: 60 + pick(700), h: 60 + pick(500) }, id, now.origin(id));
        }),
    );
    return { board, repos, projects, units: [{ kind: "canvas" }, ...repos.map((repo) => ({ kind: "project", repo })), ...frames.filter((id) => id.startsWith("wt:")).map((id) => ({ kind: "worktree", id }))] as TidyUnit[], pick };
  };
  const apart = (now: Record<string, Rect>, ids: string[]) => ids.flatMap((a, index) => ids.slice(index + 1).filter((b) => intersects(now[a]!, now[b]!)).map((b) => `${a} × ${b}`));

  it("comes to rest after one tidy of any unit, keeps that unit's corner, and leaves no two frames of a level overlapping", () => {
    const wrong = Array.from({ length: 250 }, (_, seed) => seed).flatMap((seed) => {
      const { board, repos, projects, units, pick } = boardOf(seed);
      const unit = units[pick(units.length)]!;
      const before = board.see().all;
      const once = board.tidy(unit).all;
      const twice = board.tidy(unit).all;
      const key = unit.kind === "project" ? projectKey(unit.repo) : unit.kind === "worktree" ? unit.id : null;
      const problems = [
        ...near(twice, once).map((id) => `moved again: ${id}`),
        ...(key && (Math.abs(before[key]!.x - once[key]!.x) > 0.01 || Math.abs(before[key]!.y - once[key]!.y) > 0.01) ? [`corner moved: ${key}`] : []),
        ...apart(once, repos.map(projectKey)),
        ...repos.flatMap((repo) => apart(once, projects[repo]!.map((_, index) => wt(repo, index)))),
      ];
      return problems.length > 0 ? [`${seed} ${JSON.stringify(unit)}: ${problems.join(", ")}`] : [];
    });
    expect(wrong).toEqual([]);
  });
});
