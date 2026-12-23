import { describe, expect, it } from "vitest";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { OrchestrationLink } from "@/common/orchestration/types";
import { agentCard } from "../../../../../test/fixtures";
import { buildGraph, clusterId, projectKey, type ProjectGraph } from "./graph";
import { frameRects } from "./frames";
import { autoLayout, CONDUCTOR_GAP, intersects, PROJECT_GAP, siaSize, type HeadWidths, type Point, type Rect } from "./layout";
import { missingPins, settleLayout, type SettleFocus } from "./settle";

function worktree(path: string, repo = "shop"): WorktreeSummary {
  return {
    worktreeId: path,
    repo,
    name: path.split("/").pop() ?? path,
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
  };
}

const session = (id: string, path: string, repo = "shop") => agentCard({ id, worktreeId: path, repo });

interface Canvas {
  graph: ProjectGraph;
  projectFrames: boolean;
}

/** Two worktrees of one project, side by side on a project canvas. */
function projectCanvas(extra: string[] = []): Canvas {
  const agents = [session("a1", "/p/shop-a"), session("b1", "/p/shop-b"), ...extra.map((id) => session(id, "/p/shop-a"))];
  return { graph: buildGraph(agents, [worktree("/p/shop-a"), worktree("/p/shop-b")], []), projectFrames: false };
}

/** Two projects, each a frame, on the all-projects canvas. */
function allCanvas(): Canvas {
  const agents = [session("s1", "/p/shop-a"), session("w1", "/p/web-a", "web")];
  const graph = buildGraph(agents, [worktree("/p/shop-a"), worktree("/p/web-a", "web")], [], [], agents, { repos: ["shop", "web"] });
  return { graph, projectFrames: true };
}

/** Two projects with nothing open in them: each frame is its header alone. */
function emptyProjects(): Canvas {
  return { graph: buildGraph([], [], [], [], [], { repos: ["webview", "canceler"] }), projectFrames: true };
}

function settle({ graph, projectFrames }: Canvas, saved: Record<string, Point>, focus?: SettleFocus, headWidths: HeadWidths = {}, requested: Record<string, Point> = {}) {
  const auto = autoLayout(graph, { byProject: projectFrames, headWidths });
  const settled = settleLayout({ graph, auto, saved, requested, inArea: new Set(), sizes: {}, areas: [], projectFrames, headWidths, ...(focus ? { focus } : {}) });
  const frames = frameRects({ graph, positions: settled.positions, anchorOf: (id) => settled.anchors.get(id) ?? { x: 0, y: 0 }, sizes: {}, areas: [], projectFrames, headWidths });
  return { auto, settled, frames };
}

const shift = (point: Point, dx: number, dy: number): Point => ({ x: point.x + dx, y: point.y + dy });
const overlap = (a: Rect | undefined, b: Rect | undefined) => (a && b ? intersects(a, b) : false);
/** How far apart two rects are along the axis they are separated on; negative when they overlap. */
const spacing = (a: Rect, b: Rect) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
const projectRectOf = (frames: ReturnType<typeof settle>["frames"], repo: string) => {
  const rect = frames.projects.find((project) => project.repo === repo)?.rect;
  if (!rect) throw new Error(`no frame for ${repo}`);
  return rect;
};

describe("settleLayout", () => {
  it("comes to rest with a section stored holding frames of different levels, instead of pushing one away forever", () => {
    const { graph, projectFrames } = allCanvas();
    const auto = autoLayout(graph, { byProject: projectFrames });
    // A section kept by a shop worktree that also holds the whole web project, and covers both.
    const groups = [{ id: "s", anchor: clusterId("/p/shop-a"), offset: { x: -40, y: -40, w: 3000, h: 3000 }, frames: [clusterId("/p/shop-a"), projectKey("web")] }];
    const run = (saved: Record<string, Point>) =>
      settleLayout({ graph, auto, saved, inArea: new Set(), sizes: {}, areas: [], projectFrames, groups });
    const first = run({});
    const saved = Object.fromEntries(missingPins({}, first.positions, first.anchors, new Set()));
    const second = run(saved);
    expect(missingPins(saved, second.positions, second.anchors, new Set()).size).toBe(0);
  });

  it("leaves an auto layout as it is", () => {
    const canvas = projectCanvas();
    const { auto, settled } = settle(canvas, {});
    expect(settled.positions).toEqual(auto.positions);
    expect(settled.changed.size).toBe(0);
  });

  it("moves a dropped worktree frame off the one it landed on, to the nearest clear spot", () => {
    const canvas = projectCanvas();
    const { auto, settled: first } = settle(canvas, {});
    const pinned = Object.fromEntries(missingPins({}, first.positions, first.anchors, new Set()));
    const a = clusterId("/p/shop-a");
    const b = clusterId("/p/shop-b");
    // b dropped 40px right of a's corner: it covers most of a.
    const anchor = shift(auto.anchors.get(a)!, 40, 0);
    const box = shift(auto.positions.get("a1")!, 40, 0);
    const dropped = { ...pinned, [b]: anchor, b1: box };
    const { frames, settled } = settle(canvas, dropped, { yielding: [b] });
    expect(overlap(frames.clusters.get(a), frames.clusters.get(b))).toBe(false);
    expect(settled.positions.get("a1")).toEqual(auto.positions.get("a1"));
    // b moved as a whole: its session kept its place inside it.
    expect(settled.positions.get("b1")!.x - settled.anchors.get(b)!.x).toBe(box.x - anchor.x);
    expect(settled.changed.has("b1")).toBe(true);
  });

  it("keeps a worktree frame that grew where it is and moves the placed neighbour it grew over off it", () => {
    const canvas = projectCanvas();
    const first = settle(canvas, {}).settled;
    const pinned = Object.fromEntries(missingPins({}, first.positions, first.anchors, new Set()));
    // a1 dragged under b's session: a's frame now stretches across b.
    const grown = { ...pinned, a1: shift(first.positions.get("b1")!, 0, 80) };
    const { frames, settled } = settle(canvas, grown, { lead: ["a1"] });
    expect(settled.positions.get("a1")).toEqual(grown.a1);
    expect(overlap(frames.clusters.get(clusterId("/p/shop-a")), frames.clusters.get(clusterId("/p/shop-b")))).toBe(false);
    expect(settled.changed.has("b1")).toBe(true);
  });

  it("puts a new frame in a clear spot instead of under one a person placed", () => {
    const canvas = projectCanvas();
    const { auto } = settle(canvas, {});
    const a = clusterId("/p/shop-a");
    const b = clusterId("/p/shop-b");
    // a was dragged onto b's auto spot; b has no saved spot, so b is the one that finds room.
    const placed = { [a]: auto.anchors.get(b)!, a1: auto.positions.get("b1")! };
    const { frames, settled } = settle(canvas, placed);
    expect(settled.positions.get("a1")).toEqual(placed.a1);
    expect(overlap(frames.clusters.get(a), frames.clusters.get(b))).toBe(false);
  });

  it("puts a new session in a placed worktree beside its sessions, not on them", () => {
    const canvas = projectCanvas(["a2"]);
    const { auto } = settle(canvas, {});
    const a = clusterId("/p/shop-a");
    // a1 sits where a2 would go; a2 is new.
    const placed = { [a]: auto.anchors.get(a)!, a1: auto.positions.get("a2")! };
    const { settled } = settle(canvas, placed);
    const rect = (id: string): Rect => ({ ...settled.positions.get(id)!, w: 264, h: 112 });
    expect(intersects(rect("a1"), rect("a2"))).toBe(false);
  });

  it("moves a dropped project frame off another project's frame", () => {
    const canvas = allCanvas();
    const { frames: before, auto } = settle(canvas, {});
    const shop = projectKey("shop");
    const web = projectKey("web");
    const shopRect = before.projects.find((project) => project.repo === "shop")!.rect;
    const webRect = before.projects.find((project) => project.repo === "web")!.rect;
    const dx = shopRect.x + 30 - webRect.x;
    const dy = shopRect.y - webRect.y;
    const webCluster = clusterId("/p/web-a");
    const dropped = {
      [web]: shift(auto.anchors.get(web)!, dx, dy),
      [webCluster]: shift(auto.anchors.get(webCluster)!, dx, dy),
      w1: shift(auto.positions.get("w1")!, dx, dy),
    };
    const { frames } = settle(canvas, dropped, { yielding: [web] });
    const rectOf = (repo: string) => frames.projects.find((project) => project.repo === repo)?.rect;
    expect(overlap(rectOf("shop"), rectOf("web"))).toBe(false);
    expect(rectOf("shop")).toEqual(shopRect);
    expect(shop).toBe("project:shop");
  });

  it("leaves two project frames a person placed where they are, however close they sit", () => {
    // The spots a person saved: canceler 5px under webview's 84px-tall frame.
    const webview = { x: 984, y: 1185 };
    const canceler = { x: 995, y: 1274 };
    const saved = { [projectKey("webview")]: webview, [projectKey("canceler")]: canceler };
    const { frames, settled } = settle(emptyProjects(), saved);
    expect(projectRectOf(frames, "webview")).toMatchObject(webview);
    expect(projectRectOf(frames, "canceler")).toMatchObject(canceler);
    expect(settled.changed.size).toBe(0);
  });

  it("puts a project frame that has no spot yet clear of the placed ones, keeping the gap", () => {
    const first = settle(emptyProjects(), {});
    // canceler's auto spot is taken: webview was dragged onto it.
    const auto = first.settled.anchors.get(projectKey("canceler"))!;
    const { frames, settled } = settle(emptyProjects(), { [projectKey("webview")]: auto });
    expect(projectRectOf(frames, "webview")).toMatchObject(auto);
    expect(spacing(projectRectOf(frames, "webview"), projectRectOf(frames, "canceler"))).toBeGreaterThanOrEqual(PROJECT_GAP);
    expect(settled.changed.has(projectKey("webview"))).toBe(false);
  });

  it("draws a project frame as wide as its header and moves only a placed neighbour it now covers", () => {
    const webview = projectKey("webview");
    const first = settle(emptyProjects(), {});
    const saved = Object.fromEntries(missingPins({}, first.settled.positions, first.settled.anchors, new Set()));
    const { frames, settled } = settle(emptyProjects(), saved, { lead: [webview] }, { [webview]: 900 });
    expect(projectRectOf(frames, "webview")).toMatchObject({ ...first.settled.anchors.get(webview), w: 900 });
    const others = frames.projects.filter((project) => project.repo !== "webview");
    for (const other of others) expect([other.repo, overlap(projectRectOf(frames, "webview"), other.rect)]).toEqual([other.repo, false]);
    const covered = others.filter((other) => overlap({ ...first.settled.anchors.get(webview)!, w: 900, h: 84 }, { ...first.settled.anchors.get(projectKey(other.repo))!, w: other.rect.w, h: other.rect.h }));
    expect([...settled.changed.keys()].filter((id) => id.startsWith("project:")).sort()).toEqual(covered.map((other) => projectKey(other.repo)).sort());
  });

  it("moves a frame whose header was just measured for the first time, not its placed neighbour", () => {
    const webview = projectKey("webview");
    const canceler = projectKey("canceler");
    const first = settle(emptyProjects(), {});
    const saved = Object.fromEntries(missingPins({}, first.settled.positions, first.settled.anchors, new Set()));
    const { frames, settled } = settle(emptyProjects(), saved, { yielding: [webview] }, { [webview]: 900 });
    expect(settled.anchors.get(canceler)).toEqual(first.settled.anchors.get(canceler));
    expect(spacing(projectRectOf(frames, "webview"), projectRectOf(frames, "canceler"))).toBeGreaterThanOrEqual(PROJECT_GAP);
  });

  it("keeps a project frame's corner where it was when its last worktree closes", () => {
    const stale = { [projectKey("shop")]: { x: 5000, y: -900 }, [clusterId("/p/shop-a")]: { x: 100, y: 100 }, s1: { x: 120, y: 160 } };
    const open = settle(allCanvas(), stale);
    const corner = open.frames.projects.find((project) => project.repo === "shop")!.rect;
    const saved = { ...stale, ...Object.fromEntries(missingPins(stale, open.settled.positions, open.settled.anchors, new Set())) };

    const others = [session("w1", "/p/web-a", "web")];
    const closed: Canvas = { graph: buildGraph(others, [worktree("/p/web-a", "web")], [], [], others, { repos: ["shop", "web"] }), projectFrames: true };
    const empty = settle(closed, saved).frames.projects.find((project) => project.repo === "shop")!.rect;
    expect({ x: empty.x, y: empty.y }).toEqual({ x: corner.x, y: corner.y });
  });

  it("leaves conductors side by side in the auto layout although they sit closer than the frame gap", () => {
    const lead = (id: string) =>
      agentCard({
        id,
        worktreeId: "/p/shop",
        orchestration: {
          conductor: { scope: { kind: "project", root: "/p/shop", paths: [], projects: ["/p/shop"] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null },
          parentId: null,
          links: [],
        },
      });
    const graph = buildGraph([lead("c1"), lead("c2"), session("a1", "/p/shop-a")], [worktree("/p/shop"), worktree("/p/shop-a")], []);
    expect(graph.conductors).toHaveLength(2);
    const { auto, settled } = settle({ graph, projectFrames: false }, {});
    expect(settled.positions).toEqual(auto.positions);
  });
});

describe("settleLayout: where a new box lands in a placed worktree", () => {
  const STEP_X = 264 + 28;
  const STEP_Y = 112 + 28;
  const delegate = (from: string, to: string): OrchestrationLink => ({ id: `d-${from}-${to}`, kind: "delegate", from, to, prompt: null, trips: 0, paused: false, createdAt: 0 });
  const opener = (id: string, terminals: string[]) =>
    agentCard({ id, worktreeId: "/p/shop-a", repo: "shop", orchestration: { conductor: null, parentId: null, links: terminals.map((to) => delegate(id, to)) } });
  const terminal = (id: string) => agentCard({ id, worktreeId: "/p/shop-a", repo: "shop", agentType: "shell" });
  const canvasOf = (agents: AgentCard[]): Canvas => ({ graph: buildGraph([...agents, session("b1", "/p/shop-b")], [worktree("/p/shop-a"), worktree("/p/shop-b")], []), projectFrames: false });
  /** shop-a's sessions dragged far from their auto spots, so an auto spot says nothing about where they are. */
  const far = { x: 600, y: 900 };
  const at = (column: number, row: number): Point => ({ x: far.x + column * STEP_X, y: far.y + row * STEP_Y });

  it("puts a new session to the right of the last one in the bottom row", () => {
    const { settled } = settle(projectCanvas(["a2"]), { a1: at(0, 0) });
    expect(settled.positions.get("a2")).toEqual(at(1, 0));
  });

  it("starts a new row under the first session once the bottom row holds three", () => {
    const { settled } = settle(projectCanvas(["a2", "a3", "a4"]), { a1: at(0, 0), a2: at(1, 0), a3: at(2, 0) });
    expect(settled.positions.get("a4")).toEqual(at(0, 1));
  });

  it("hangs a terminal a session opened right under that session, and the next one under it", () => {
    const first = settle(canvasOf([opener("a1", ["t1"]), session("a2", "/p/shop-a"), terminal("t1")]), { a1: at(0, 0), a2: at(1, 0) }).settled;
    expect(first.positions.get("t1")).toEqual(at(0, 1));
    const second = settle(canvasOf([opener("a1", ["t1", "t2"]), session("a2", "/p/shop-a"), terminal("t1"), terminal("t2")]), { a1: at(0, 0), a2: at(1, 0), t1: at(0, 1) }).settled;
    expect(second.positions.get("t2")).toEqual(at(0, 2));
  });

  it("goes down past whatever sits under the session to hang its terminal", () => {
    const { settled } = settle(canvasOf([opener("a1", ["t1"]), session("a2", "/p/shop-a"), terminal("t1")]), { a1: at(0, 0), a2: at(0, 1) });
    expect(settled.positions.get("t1")).toEqual(at(0, 2));
  });

  it("leaves terminals out of the rows, so a new session still joins the sessions' bottom row", () => {
    const { settled } = settle(canvasOf([opener("a1", ["t1"]), session("a2", "/p/shop-a"), terminal("t1")]), { a1: at(0, 0), t1: at(0, 1) });
    expect(settled.positions.get("a2")).toEqual(at(1, 0));
  });
});

describe("settleLayout: what a growing project pushes", () => {
  const app = (id: string) =>
    agentCard({
      id,
      repo: "",
      orchestration: {
        conductor: { scope: { kind: "app", root: "/c", paths: [], projects: [] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: id },
        parentId: null,
        links: [],
      },
    });
  const SIA = app("SIA");
  const lead = (id: string) =>
    agentCard({
      id,
      repo: "shop",
      worktreeId: "/p/shop-a",
      orchestration: {
        conductor: { scope: { kind: "project", root: "/p/shop-a", paths: [], projects: ["/p/shop-a"] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null },
        parentId: null,
        links: [],
      },
    });
  const canvasOf = (agents: AgentCard[], worktrees: WorktreeSummary[], repos = ["shop", "web"]): Canvas => ({
    graph: buildGraph(agents, worktrees, [], [], [...agents, SIA], { repos, sia: { agent: SIA } }),
    projectFrames: true,
  });
  const worktrees = [worktree("/p/shop-a"), worktree("/p/web-a", "web")];
  const start = [session("s1", "/p/shop-a"), session("w1", "/p/web-a", "web")];
  const pinned = (canvas: Canvas, saved: Record<string, Point>) => {
    const { settled } = settle(canvas, saved);
    return { settled, saved: { ...saved, ...Object.fromEntries(missingPins(saved, settled.positions, settled.anchors, new Set())) } };
  };

  it("pushes 시아 only right or down when a project grows into her, never up or left", () => {
    const first = pinned(canvasOf(start, worktrees), {});
    const before = first.settled.positions.get("SIA")!;
    const grown = canvasOf([...start, session("k1", "/p/shop-b"), session("k2", "/p/shop-b")], [...worktrees, worktree("/p/shop-b")]);
    const after = settle(grown, first.saved).settled.positions.get("SIA")!;
    expect(after.x).toBeGreaterThanOrEqual(before.x);
    expect(after.y).toBeGreaterThanOrEqual(before.y);
  });

  it("puts a project's first 시아 above its worktrees, lined up with their left edge, moving none of them", () => {
    const first = pinned(canvasOf(start, worktrees), {});
    const before = settle(canvasOf(start, worktrees), first.saved).frames;
    const worktreeBefore = before.clusters.get(clusterId("/p/shop-a"))!;
    const { settled, frames } = settle(canvasOf([...start, lead("C1")], worktrees), first.saved);
    expect(settled.positions.get("C1")).toEqual({ x: worktreeBefore.x, y: worktreeBefore.y - 112 - CONDUCTOR_GAP / 2 });
    expect(frames.clusters.get(clusterId("/p/shop-a"))).toEqual(worktreeBefore);
  });

  it("puts a project's next 시아 to the right of its last one", () => {
    const first = pinned(canvasOf(start, worktrees), {});
    const withOne = pinned(canvasOf([...start, lead("C1")], worktrees), first.saved);
    const c1 = withOne.settled.positions.get("C1")!;
    const { settled } = settle(canvasOf([...start, lead("C1"), lead("C2")], worktrees), withOne.saved);
    expect(settled.positions.get("C2")).toEqual({ x: c1.x + 264 + 28, y: c1.y });
  });

  it("puts a 시아 outside every project to the right of the centre 시아, then the next one to the right of her", () => {
    const shopOnly = [worktree("/p/shop-a")];
    const one = [session("s1", "/p/shop-a")];
    const first = pinned(canvasOf(one, shopOnly, ["shop"]), {});
    const centre = first.settled.positions.get("SIA")!;
    const withX = pinned(canvasOf([...one, app("X")], shopOnly, ["shop"]), first.saved);
    expect(withX.settled.positions.get("X")).toEqual({ x: centre.x + siaSize(false).w + PROJECT_GAP, y: centre.y });
    const { settled } = settle(canvasOf([...one, app("X"), app("Y")], shopOnly, ["shop"]), withX.saved);
    expect(settled.positions.get("Y")).toEqual({ x: centre.x + siaSize(false).w + PROJECT_GAP + 264 + PROJECT_GAP, y: centre.y });
  });

  it("lets a 시아 dropped onto a worktree stay there, moving no frame", () => {
    const agents = [...start, lead("C1")];
    const first = pinned(canvasOf(agents, worktrees), {});
    const before = settle(canvasOf(agents, worktrees), first.saved).frames;
    const target = before.clusters.get(clusterId("/p/shop-a"))!;
    const dropped = { x: target.x + 10, y: target.y + 10 };
    const { settled, frames } = settle(canvasOf(agents, worktrees), { ...first.saved, C1: dropped }, { lead: ["C1"] });
    expect(settled.positions.get("C1")).toEqual(dropped);
    expect(frames.clusters.get(clusterId("/p/shop-a"))).toEqual(target);
    expect(projectRectOf(frames, "web")).toEqual(projectRectOf(before, "web"));
  });

  it("keeps a 시아 inside a worktree where she is when a session opens there and the worktree grows", () => {
    const agents = [...start, lead("C1")];
    const first = pinned(canvasOf(agents, worktrees), {});
    const target = settle(canvasOf(agents, worktrees), first.saved).frames.clusters.get(clusterId("/p/shop-a"))!;
    const inside = { ...first.saved, C1: { x: target.x + 10, y: target.y + 10 } };
    const grown = canvasOf([...agents, session("k1", "/p/shop-a"), session("k2", "/p/shop-a")], worktrees);
    for (const focus of [undefined, { lead: [clusterId("/p/shop-a")] }, { lead: ["k1"] }]) {
      expect(settle(grown, inside, focus).settled.positions.get("C1")).toEqual(inside.C1);
    }
  });

  it("carries a 시아 sitting in a worktree along when that worktree makes room for a growing neighbour", () => {
    const shop = [worktree("/p/shop-a"), worktree("/p/shop-b"), worktree("/p/web-a", "web")];
    const agents = [...start, session("b1", "/p/shop-b"), lead("C1")];
    const first = pinned(canvasOf(agents, shop), {});
    const rectOf = (frames: ReturnType<typeof settle>["frames"], id: string) => frames.clusters.get(clusterId(id))!;
    const within = (point: Point, rect: { x: number; y: number; w: number; h: number }) =>
      point.x >= rect.x && point.x + 264 <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
    for (const home of ["/p/shop-a", "/p/shop-b"]) {
      const target = rectOf(settle(canvasOf(agents, shop), first.saved).frames, home);
      const inside = { ...first.saved, C1: { x: target.x + 10, y: target.y + 40 } };
      const grownAgents = [...agents, ...["k1", "k2", "k3", "k4", "k5"].map((id) => session(id, "/p/shop-a"))];
      for (const focus of [undefined, { lead: [clusterId("/p/shop-a")] }]) {
        const { settled, frames } = settle(canvasOf(grownAgents, shop), inside, focus);
        expect(within(settled.positions.get("C1")!, rectOf(frames, home))).toBe(true);
        expect(within(settled.positions.get("C1")!, rectOf(frames, home === "/p/shop-a" ? "/p/shop-b" : "/p/shop-a"))).toBe(false);
      }
    }
  });

  it("moves a worktree dropped onto a 시아 off her", () => {
    const agents = [...start, lead("C1")];
    const first = pinned(canvasOf(agents, worktrees), {});
    const c1 = first.settled.positions.get("C1")!;
    const { settled, frames } = settle(canvasOf(agents, worktrees), { ...first.saved, s1: { x: c1.x, y: c1.y + 20 } }, { yielding: [clusterId("/p/shop-a")] });
    const sia = { ...settled.positions.get("C1")!, w: 264, h: 112 };
    expect(intersects(frames.clusters.get(clusterId("/p/shop-a"))!, sia)).toBe(false);
  });

  it("puts a 시아 or a session started from a right-click where the click was", () => {
    const first = pinned(canvasOf(start, worktrees), {});
    const requested = { X: { x: -900, y: 700 }, s2: { x: 40, y: 1600 } };
    const graph = canvasOf([...start, app("X"), session("s2", "/p/shop-a")], worktrees);
    const { settled } = settle(graph, first.saved, undefined, {}, requested);
    expect(settled.positions.get("X")).toEqual(requested.X);
    expect(settled.positions.get("s2")).toEqual(requested.s2);
  });
});

describe("settleLayout with sias outside every project", () => {
  const sia = (id: string) =>
    agentCard({
      id,
      repo: "",
      orchestration: {
        conductor: { scope: { kind: "app", root: "/c", paths: [], projects: [] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: id },
        parentId: null,
        links: [],
      },
    });

  it("keeps a project frame that sits between two far apart sias where it is, since no frame is drawn around them", () => {
    const agents = [session("s1", "/p/shop-a"), sia("x"), sia("y")];
    const graph = buildGraph(agents, [worktree("/p/shop-a")], [], [], agents, { repos: ["shop"] });
    const canvas = { graph, projectFrames: true };
    const { frames: before } = settle(canvas, {});
    const shopRect = projectRectOf(before, "shop")!;
    // One sia far up-left, the other far down-right: the shop frame sits between them and touches neither.
    const saved = { x: { x: shopRect.x - 2000, y: shopRect.y - 2000 }, y: { x: shopRect.x + 3000, y: shopRect.y + 3000 } };
    const { frames } = settle(canvas, saved);
    expect(projectRectOf(frames, "shop")).toEqual(shopRect);
  });
});

describe("missingPins", () => {
  it("lists every box and frame drawn without a saved spot, but not area headers or boxes in an area", () => {
    const positions = new Map([
      ["a1", { x: 0, y: 0 }],
      ["a2", { x: 300, y: 0 }],
      ["in-area", { x: 0, y: 200 }],
    ]);
    const anchors = new Map([
      ["wt:a", { x: -20, y: -40 }],
      ["area:x", { x: 0, y: 160 }],
    ]);
    const pins = missingPins({ a1: { x: 0, y: 0 } }, positions, anchors, new Set(["in-area"]));
    expect(Object.fromEntries(pins)).toEqual({ a2: { x: 300, y: 0 }, "wt:a": { x: -20, y: -40 } });
  });

  it("lists nothing once every spot is saved, so saving stops", () => {
    const positions = new Map([["a1", { x: 0, y: 0 }]]);
    const anchors = new Map([["wt:a", { x: -20, y: -40 }]]);
    expect(missingPins({ a1: { x: 0, y: 0 }, "wt:a": { x: -20, y: -40 } }, positions, anchors, new Set()).size).toBe(0);
  });

  it("keeps boxes where they were pinned when a session joins, and moves nothing when one closes", () => {
    const before = projectCanvas();
    const first = settle(before, {}).settled;
    const saved = Object.fromEntries(missingPins({}, first.positions, first.anchors, new Set()));
    // b is the right-hand worktree: a session joining it grows it into empty space.
    const joined = { graph: buildGraph([session("a1", "/p/shop-a"), session("b1", "/p/shop-b"), session("b2", "/p/shop-b")], [worktree("/p/shop-a"), worktree("/p/shop-b")], []), projectFrames: false };
    const grown = settle(joined, saved).settled;
    expect(grown.positions.get("a1")).toEqual(first.positions.get("a1"));
    expect(grown.positions.get("b1")).toEqual(first.positions.get("b1"));
    expect(grown.changed.size).toBe(0);
    const pinnedAgain = { ...saved, ...Object.fromEntries(missingPins(saved, grown.positions, grown.anchors, new Set())) };
    const closed = settle(before, pinnedAgain).settled;
    expect(closed.positions.get("a1")).toEqual(first.positions.get("a1"));
    expect(closed.positions.get("b1")).toEqual(first.positions.get("b1"));
  });

  it("keeps a pinned worktree where it is when sessions join it, and moves the placed neighbour only if it grew over it", () => {
    const first = settle(projectCanvas(), {}).settled;
    const saved = Object.fromEntries(missingPins({}, first.positions, first.anchors, new Set()));
    const grown = settle(projectCanvas(["a2", "a3"]), saved);
    expect(grown.settled.positions.get("a1")).toEqual(first.positions.get("a1"));
    expect(overlap(grown.frames.clusters.get(clusterId("/p/shop-a")), grown.frames.clusters.get(clusterId("/p/shop-b")))).toBe(false);
  });
});
