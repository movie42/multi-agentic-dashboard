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
    expect(Math.abs(ya! - yb!)).toBeLessThanOrEqual(24);
  });
});

/** The board from the screenshot: a conductor above a worktree whose sessions stand one gap apart, and a recorder they all lead to. */
describe("a crowded board", () => {
  const session = (column: number, row: number) => box(40 + column * 248, 200 + row * 122, 220, 94);
  const sia = box(20, 0, 220, 94);
  const recorder = box(800, 600, 180, 110);
  const [a, b, c, d, e] = [session(1, 0), session(2, 0), session(1, 1), session(2, 1), session(1, 2)];
  const workers = [a!, b!, c!, d!, e!];
  const boxes = [sia, recorder, session(0, 0), session(0, 1), ...workers];
  const frame = box(20, 140, 980, 600);
  const requests = [
    ...workers.map((to, index) => ({ id: `out${index}`, group: "sia", from: sia, to })),
    ...workers.map((from, index) => ({ id: `next${index}`, group: `w${index}`, from, to: recorder })),
  ];
  const cables = routeCables(requests, [...boxes, frame]);
  const all = requests.map(({ id }) => cables.get(id)!);

  it("never runs a line through a box, its own two included", () => {
    const through = requests.flatMap(({ id }) => segments(cables.get(id)!.points).flatMap((segment) => boxes.filter((rect) => crosses(segment, rect)).map(() => id)));
    expect(through).toEqual([]);
  });

  it("gives every line its own place on a box's side", () => {
    const ends = all.flatMap(({ start, end }) => [start, end]);
    const close = ends.flatMap((p, i) => ends.slice(i + 1).filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 10));
    expect(close).toEqual([]);
  });

  it("leaves room for a tag between the lines on a side that is long enough", () => {
    const into = workers.map((_, index) => cables.get(`next${index}`)!.end).filter((end) => end.y === recorder.y).map((end) => end.x).sort((p, q) => p - q);
    expect(into.length).toBeGreaterThan(1);
    expect(into.slice(1).every((x, index) => x - into[index]! >= 22)).toBe(true);
  });

  it("keeps every tag off the other tags and off the boxes", () => {
    const tags = all.map(({ mid }) => box(mid.x - 24, mid.y - 11, 48, 22));
    const meet = (p: Rect, q: Rect) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    expect(tags.flatMap((tag, i) => [...tags.slice(i + 1), ...boxes].filter((other) => meet(tag, other)))).toEqual([]);
  });

  it("does not cross lines that leave one box side by side", () => {
    const targets = [box(600, -300), box(600, -100), box(600, 100), box(600, 300)];
    const fan = routeCables(targets.map((to, index) => ({ id: `${index}`, group: "s", from: sia, to })), [sia, ...targets]);
    const lines = targets.map((_, index) => segments(fan.get(`${index}`)!.points));
    const cross = ([p, q]: [Point, Point], [r, t]: [Point, Point]) =>
      p.y === q.y && r.x === t.x && r.x > Math.min(p.x, q.x) && r.x < Math.max(p.x, q.x) && p.y > Math.min(r.y, t.y) && p.y < Math.max(r.y, t.y);
    const crossings = lines.flatMap((one, i) => lines.flatMap((two, j) => (i === j ? [] : one.flatMap((p) => two.filter((q) => cross(p, q))))));
    expect(crossings).toEqual([]);
  });
});

it("keeps a tag off a frame's title, which its line may run through", () => {
  const [from, to] = [box(0, 0), box(0, 300)];
  const head = box(-50, 200, 300, 60);
  const { mid } = routeCables([{ id: "a", group: "s", from, to }], [from, to], [head]).get("a")!;
  expect(mid.y + 11 <= head.y || mid.y - 11 >= head.y + head.h).toBe(true);
});

it("joins two boxes one gap apart, or almost level, with one straight piece", () => {
  const [top, below, right] = [box(0, 0), box(0, 78), box(400, 6)];
  const cables = routeCables(
    [
      { id: "down", group: "s", from: top, to: below },
      { id: "level", group: "s", from: top, to: right },
    ],
    [top, below, right],
  );
  expect(cables.get("down")!.points).toHaveLength(2);
  expect(cables.get("level")!.points).toHaveLength(2);
});
