import { describe, expect, it } from "vitest";
import { commitTree, resolveTree, sectionHolds, type TreeFrames } from "./tree";
import type { SketchItem } from "./types";

const project = { id: "project:shop", rect: { x: 0, y: 0, w: 1000, h: 1000 } };
const wtA = { id: "wt:a", rect: { x: 100, y: 100, w: 300, h: 200 }, within: "project:shop" };
const wtB = { id: "wt:b", rect: { x: 100, y: 500, w: 300, h: 200 }, within: "project:shop" };
const frames = (moved: Partial<Record<string, { x: number; y: number }>> = {}): TreeFrames => {
  const all = [project, wtA, wtB].map((frame) => {
    const to = moved[frame.id];
    return to ? { ...frame, rect: { ...frame.rect, ...to } } : frame;
  });
  return { frames: all, origins: new Map(all.map((frame) => [frame.id, { x: frame.rect.x, y: frame.rect.y }])) };
};
const section = (id: string, x: number, y: number, w: number, h: number): SketchItem => ({ kind: "section", id, x, y, w, h, color: "gray", title: "섹션" });
const text = (id: string, x: number, y: number): SketchItem => ({ kind: "text", id, x, y, w: 40, h: 20, color: "ink", text: "메모" });
const byId = (items: SketchItem[]) => new Map(items.map((item) => [item.id, item]));

describe("the sketch tree", () => {
  it("puts a dropped drawing in the innermost frame or section that holds it whole", () => {
    const placed = commitTree([], [text("t1", 120, 120), text("t2", 390, 150), section("s", 600, 600, 200, 200), text("t3", 620, 620)], new Set(["t1", "t2", "s", "t3"]), frames());
    const shown = byId(placed);
    expect(shown.get("t1")?.parent?.id).toBe("wt:a");
    expect(shown.get("t2")?.parent?.id).toBe("project:shop");
    expect(shown.get("s")?.parent?.id).toBe("project:shop");
    expect(shown.get("t3")?.parent?.id).toBe("s");
  });

  it("makes a section put down around a whole worktree hold it, and the drawings already lying in it its own", () => {
    const before = commitTree([], [text("t1", 60, 60)], new Set(["t1"]), frames());
    const after = commitTree(before, [...resolveTree(before, frames()), section("s", 50, 50, 400, 300)], new Set(["s"]), frames());
    const shown = byId(after);
    expect(sectionHolds(shown.get("s")!)).toEqual(["wt:a"]);
    expect(shown.get("t1")?.parent?.id).toBe("s");
  });

  it("moves a section's drawings and the frames it holds with it, and nothing else", () => {
    const items = commitTree([], [section("s", 50, 50, 400, 300), text("t1", 60, 60), text("t2", 700, 700)], new Set(["s", "t1", "t2"]), frames());
    const moved = frames({ "wt:a": { x: 600, y: 100 } });
    const shown = byId(resolveTree(items, moved));
    expect(shown.get("s")).toMatchObject({ x: 550, y: 50 });
    expect(shown.get("t1")).toMatchObject({ x: 560, y: 60 });
    expect(shown.get("t2")).toMatchObject({ x: 700, y: 700 });
  });

  it("keeps a section where it is while a frame it holds is dragged, and lets the frame go when it is dropped outside", () => {
    const items = commitTree([], [section("s", 50, 50, 400, 300)], new Set(["s"]), frames());
    const dragging = { ...frames({ "wt:a": { x: 600, y: 100 } }), still: frames().origins };
    expect(byId(resolveTree(items, dragging)).get("s")).toMatchObject({ x: 50, y: 50 });
    const dropped = commitTree(items, resolveTree(items, dragging), new Set(["s"]), frames({ "wt:a": { x: 600, y: 100 } }));
    expect(sectionHolds(byId(dropped).get("s")!)).toEqual([]);
    expect(byId(resolveTree(dropped, frames({ "wt:a": { x: 600, y: 100 } }))).get("s")).toMatchObject({ x: 50, y: 50 });
  });

  it("stores a section dragged with the frames it carries so it does not move twice once they land", () => {
    const items = commitTree([], [section("s", 50, 50, 400, 300)], new Set(["s"]), frames());
    const carrying = { ...frames({ "wt:a": { x: 600, y: 100 } }), still: frames().origins };
    const world = resolveTree(items, carrying).map((item) => (item.id === "s" ? { ...item, x: 550 } : item));
    const dropped = commitTree(items, world, new Set(["s"]), carrying);
    expect(byId(resolveTree(dropped, frames({ "wt:a": { x: 600, y: 100 } }))).get("s")).toMatchObject({ x: 550, y: 50 });
    expect(sectionHolds(byId(dropped).get("s")!)).toEqual(["wt:a"]);
  });

  it("holds a whole project rather than its worktrees", () => {
    const placed = commitTree([], [section("s", -50, -50, 1100, 1100)], new Set(["s"]), frames());
    expect(sectionHolds(byId(placed).get("s")!)).toEqual(["project:shop"]);
    expect(byId(placed).get("s")?.parent?.id).toBe("project:shop");
  });

  it("gives a drawing back to the section's frame once the section no longer holds it whole", () => {
    const items = commitTree([], [section("s", 600, 600, 200, 200), text("t1", 620, 620)], new Set(["s", "t1"]), frames());
    const shrunk = resolveTree(items, frames()).map((item) => (item.id === "s" ? { ...item, w: 10, h: 10 } : item));
    const after = byId(commitTree(items, shrunk, new Set(["s"]), frames()));
    expect(after.get("t1")?.parent?.id).toBe("project:shop");
  });

  it("follows its frame by how far the frame moved since it was put there, and stays put when its frame is gone", () => {
    const inFrame = { ...text("t", 0, 0), parent: { id: "wt:a", x: -20, y: 0 } };
    const orphan = { ...text("o", 0, 0), parent: { id: "wt:gone", x: 0, y: 0 } };
    const shown = byId(resolveTree([inFrame, orphan], { frames: [], origins: new Map([["wt:a", { x: 30, y: 10 }]]) }));
    expect(shown.get("t")).toMatchObject({ x: 50, y: 10 });
    expect(shown.get("o")).toMatchObject({ x: 0, y: 0 });
  });

  it("leaves every frame when dropped in none, a line as well as a box", () => {
    const arrow: SketchItem = { kind: "arrow", id: "a", x1: 2000, y1: 2000, x2: 2100, y2: 2100, color: "gray", parent: { id: "wt:a", x: 0, y: 0 } };
    const dropped = byId(commitTree([arrow], [arrow], new Set(["a"]), frames()));
    expect(dropped.get("a")).not.toHaveProperty("parent");
  });

  it("puts a new drawing in the frame or section where it was started, however far it reaches out", () => {
    const placed = commitTree([], [section("s", 150, 150, 400, 100)], new Set(["s"]), frames(), { startAt: new Map([["s", { x: 150, y: 150 }]]) });
    expect(byId(placed).get("s")?.parent?.id).toBe("wt:a");
  });

  it("keeps a resized item in its parent, while a resized section takes in what it now covers", () => {
    const items = commitTree([], [section("s", 150, 150, 50, 50), text("t1", 300, 200)], new Set(["s", "t1"]), frames());
    const grown = resolveTree(items, frames()).map((item) => (item.id === "s" ? { ...item, w: 400, h: 100 } : item));
    const after = byId(commitTree(items, grown, new Set(["s"]), frames(), { keep: new Set(["s"]) }));
    expect(after.get("s")?.parent?.id).toBe("wt:a");
    expect(after.get("t1")?.parent?.id).toBe("s");
  });

  it("takes in a drawing that is mostly in a section, and holds a frame the section goes all the way around, not one it only covers half of", () => {
    const half = commitTree([], [section("s", 150, 60, 300, 260)], new Set(["s"]), frames());
    expect(sectionHolds(byId(half).get("s")!)).toEqual([]);
    const items = commitTree([], [text("t1", 420, 120), section("s", 90, 60, 360, 260)], new Set(["t1", "s"]), frames());
    const shown = byId(items);
    expect(sectionHolds(shown.get("s")!)).toEqual(["wt:a"]);
    expect(shown.get("t1")?.parent?.id).toBe("s");
  });

  it("does not hold the frame a section lies in, however much of it the section covers", () => {
    const items = commitTree([], [section("s", 110, 110, 280, 180)], new Set(["s"]), frames());
    const shown = byId(items);
    expect(sectionHolds(shown.get("s")!)).toEqual([]);
    expect(shown.get("s")?.parent?.id).toBe("wt:a");
  });

  it("keeps a section in the worktree it was started in however far it is resized, holding neither that worktree nor its project", () => {
    const grown: TreeFrames = {
      ...frames(),
      frames: [
        { ...project, rect: { x: 0, y: 0, w: 2100, h: 2100 }, body: project.rect },
        { ...wtA, rect: { x: 100, y: 100, w: 2000, h: 2000 }, body: wtA.rect },
        wtB,
      ],
    };
    const started = commitTree([], [section("s", 150, 150, 50, 50)], new Set(["s"]), grown, { startAt: new Map([["s", { x: 150, y: 150 }]]) });
    const resized = resolveTree(started, grown).map((item) => (item.id === "s" ? { ...item, x: -50, y: -50, w: 1900, h: 1900 } : item));
    const after = byId(commitTree(started, resized, new Set(["s"]), grown, { keep: new Set(["s"]) }));
    expect(sectionHolds(after.get("s")!)).toEqual([]);
    expect(after.get("s")?.parent?.id).toBe("wt:a");
  });

  it("judges what a new section covers by the frames' own bodies, not as far as another section stretched them", () => {
    const grown: TreeFrames = { ...frames(), frames: [project, { ...wtA, rect: { x: 100, y: 100, w: 800, h: 380 }, body: wtA.rect }, wtB] };
    const placed = commitTree([], [section("s", 80, 80, 340, 240)], new Set(["s"]), grown);
    expect(sectionHolds(byId(placed).get("s")!)).toEqual(["wt:a"]);
  });

  it("lets a section in a project hold a worktree there once resized over it, never the project", () => {
    const items = commitTree([], [section("s", 60, 60, 30, 30)], new Set(["s"]), frames());
    const grown = resolveTree(items, frames()).map((item) => (item.id === "s" ? { ...item, w: 3000, h: 300 } : item));
    const after = byId(commitTree(items, grown, new Set(["s"]), frames(), { keep: new Set(["s"]) }));
    expect(sectionHolds(after.get("s")!)).toEqual(["wt:a"]);
  });

  it("holds frames of one level only: a whole project it covers, never a worktree of another project beside it", () => {
    const web = { id: "project:web", rect: { x: 1200, y: 0, w: 400, h: 300 } };
    const webA = { id: "wt:web-a", rect: { x: 1220, y: 40, w: 300, h: 200 }, within: "project:web" };
    const both: TreeFrames = { ...frames(), frames: [...frames().frames, web, webA] };
    const items = commitTree([], [section("s", 50, -10, 1600, 360)], new Set(["s"]), both);
    expect(sectionHolds(byId(items).get("s")!)).toEqual(["project:web"]);
  });
});

