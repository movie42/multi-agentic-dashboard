import { intersects, type Point, type Rect } from "./layout";

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const grow = (rect: Rect, by: number): Rect => ({ x: rect.x - by, y: rect.y - by, w: rect.w + by * 2, h: rect.h + by * 2 });

/**
 * The spot nearest to where `rect` is now at which it overlaps none of `taken`, keeping `gap` from
 * each. The nearest clear spot always lines up with the current spot or with an edge of a taken box
 * on each axis, so only those coordinates are tried. `forward` only looks right of and below where it is.
 */
export function freeSpot(rect: Rect, taken: ReadonlyArray<Rect>, gap: number, forward = false, floor?: Point): Point {
  const blocked = taken.map((other) => grow(other, gap));
  const clear = (x: number, y: number) => !blocked.some((other) => intersects(other, { x, y, w: rect.w, h: rect.h }));
  if (clear(rect.x, rect.y)) return { x: rect.x, y: rect.y };
  const xs = [rect.x, ...blocked.flatMap((other) => [other.x + other.w, other.x - rect.w])];
  const ys = [rect.y, ...blocked.flatMap((other) => [other.y + other.h, other.y - rect.h])];
  const distance = (spot: Point) => Math.hypot(spot.x - rect.x, spot.y - rect.y);
  const spots = xs
    .flatMap((x) => ys.map((y) => ({ x, y })))
    .filter((spot) => !forward || (spot.x >= rect.x && spot.y >= rect.y))
    .filter((spot) => !floor || (spot.x >= Math.min(floor.x, rect.x) && spot.y >= Math.min(floor.y, rect.y)))
    .sort((a, b) => distance(a) - distance(b));
  return spots.find((spot) => clear(spot.x, spot.y)) ?? { x: rect.x, y: rect.y };
}

/** The first spot at or under `rect`, on the same x, that overlaps none of `taken`, keeping `gap` from each. */
export function freeBelow(rect: Rect, taken: ReadonlyArray<Rect>, gap: number): Point {
  const blocked = taken.map((other) => grow(other, gap));
  // eslint-disable-next-line no-restricted-syntax -- position loop: steps down past each box in the way until none is
  let y = rect.y;
  // Each step clears at least one box for good, so it needs at most one step per box.
  // eslint-disable-next-line no-restricted-syntax -- step counter of the same loop
  for (let step = 0; step <= blocked.length; step += 1) {
    const hits = blocked.filter((other) => intersects(other, { ...rect, y }));
    if (hits.length === 0) return { x: rect.x, y };
    y = Math.max(...hits.map((other) => other.y + other.h));
  }
  return { x: rect.x, y };
}

/** A box or a frame to keep apart from its siblings. */
export interface Spaced {
  id: string;
  rect: Rect;
  /** A frame keeps the gap from every sibling; two boxes only must not overlap. */
  frame?: boolean;
  /** Holds its spot even when it overlaps another; only the others make room. */
  fixed?: boolean;
  /** Placed by a person or an earlier draw: makes room only when it really overlaps, however close it sits. */
  placed?: boolean;
  /** Pushed aside by something that grew: moves only right or down, so the canvas grows one way. */
  forward?: boolean;
  floor?: Point | undefined;
  home?: Point | undefined;
  over?: ReadonlySet<string> | undefined;
}

/**
 * Items in order of who keeps their spot: a fixed item never moves; each loose one that overlaps an
 * item before it — or, for a frame, sits closer than `gap` to it — moves to the nearest spot clear of
 * every other item, including the ones after it, so a move never lands on a box that was fine.
 * Returns the new top-left of each item that moved.
 */
export function separate(items: ReadonlyArray<Spaced>, gap: number): Map<string, Point> {
  const settled: Spaced[] = [];
  const moved = new Map<string, Point>();
  const crowds = (a: Spaced, b: Spaced) => intersects(!b.placed && (a.frame || b.frame) ? grow(a.rect, gap) : a.rect, b.rect);
  items.forEach((item, index) => {
    if (item.fixed || !settled.some((other) => !item.over?.has(other.id) && crowds(other, item))) {
      settled.push(item);
      return;
    }
    const others = [...settled.map((other) => other.rect), ...items.slice(index + 1).map((later) => later.rect)];
    const nearest = freeSpot(item.rect, others, gap, item.forward, item.floor);
    const spot = item.home && far(item.home, item.rect) < far(nearest, item.rect) && !others.some((other) => intersects(other, { ...item.rect, ...item.home })) ? item.home : nearest;
    moved.set(item.id, spot);
    settled.push({ ...item, rect: { ...item.rect, ...spot } });
  });
  return moved;
}
