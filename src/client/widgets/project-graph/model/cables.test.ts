import { describe, expect, it } from "vitest";
import { routeCables } from "./cables";
import type { Point, Rect } from "./layout";

const box = (x: number, y: number, w = 100, h = 50): Rect => ({ x, y, w, h });

function segments(points: Point[]): [Point, Point][] {
  return points.slice(1).map((point, index) => [points[index]!, point]);
}

/** Whether a straight segment passes through the inside of a rect. */
function crosses([a, b]: [Point, Point], rect: Rect): boolean {
  const [x1, x2] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [y1, y2] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  return x1 < rect.x + rect.w && x2 > rect.x && y1 < rect.y + rect.h && y2 > rect.y;
}

describe("routeCables", () => {
  it("runs only straight and square, around a box in the way", () => {
    const from = box(0, 0);
    const to = box(600, 0);
    const wall = box(250, -100, 100, 250);
    const cable = routeCables([{ id: "a", group: "s", from, to }], [from, to, wall]).get("a")!;
    for (const [a, b] of segments(cable.points)) {
      expect(a.x === b.x || a.y === b.y).toBe(true);
      expect(crosses([a, b], wall)).toBe(false);
    }
  });

  it("leaves from the side that does not double back, when a frame sits right above", () => {
    const sia = box(0, 600);
    const target = box(800, 0);
    const frame = box(-200, 450, 700, 120);
    const { points } = routeCables([{ id: "a", group: "s", from: sia, to: target }], [sia, target, frame]).get("a")!;
    for (const [a, b] of segments(points)) {
      expect(b.x).toBeGreaterThanOrEqual(a.x);
      expect(b.y).toBeLessThanOrEqual(a.y);
    }
  });

  it("keeps a side a person pinned", () => {
    const from = box(0, 0);
    const to = box(600, 0);
    const cable = routeCables([{ id: "a", group: "s", from, to, ends: { from: "bottom", to: "top" } }], [from, to]).get("a")!;
    expect(cable.start).toEqual({ x: 50, y: 50 });
    expect(cable.end).toEqual({ x: 650, y: 0 });
  });

  it("goes into the frames that hold its own boxes", () => {
    const from = box(0, 400);
    const to = box(500, 40);
    const frame = box(450, 0, 300, 200);
    const cable = routeCables([{ id: "a", group: "s", from, to }], [from, to, frame]).get("a")!;
    const onBorder = cable.end.x === to.x || cable.end.x === to.x + to.w || cable.end.y === to.y || cable.end.y === to.y + to.h;
    expect(onBorder).toBe(true);
  });

  it("bundles cables from one box into parallel lanes until they part", () => {
    const sia = box(0, 600);
    const a = box(800, 0);
    const b = box(1000, 0);
    const cables = routeCables(
      [
        { id: "a", group: "sia", from: sia, to: a },
        { id: "b", group: "sia", from: sia, to: b },
      ],
      [sia, a, b],
    );
    const horizontal = (id: string) =>
      segments(cables.get(id)!.points)
        .filter(([p, q]) => p.y === q.y && p.x !== q.x)
        .map(([p]) => p.y);
    const [ya] = horizontal("a");
    const [yb] = horizontal("b");
    expect(ya).toBeDefined();
    expect(ya).not.toBe(yb);
    expect(Math.abs(ya! - yb!)).toBeLessThanOrEqual(12);
  });
});
