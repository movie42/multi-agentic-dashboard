import { intersects, type Point, type Rect } from "./layout";

const grow = (rect: Rect, by: number): Rect => ({ x: rect.x - by, y: rect.y - by, w: rect.w + by * 2, h: rect.h + by * 2 });

/**
 * The spot nearest to where `rect` is now at which it overlaps none of `taken`, keeping `gap` from
 * each. The nearest clear spot always lines up with the current spot or with an edge of a taken box
 * on each axis, so only those coordinates are tried.
 */
export function freeSpot(rect: Rect, taken: ReadonlyArray<Rect>, gap: number): Point {
  const blocked = taken.map((other) => grow(other, gap));
  const clear = (x: number, y: number) => !blocked.some((other) => intersects(other, { x, y, w: rect.w, h: rect.h }));
  if (clear(rect.x, rect.y)) return { x: rect.x, y: rect.y };
  const xs = [rect.x, ...blocked.flatMap((other) => [other.x + other.w, other.x - rect.w])];
  const ys = [rect.y, ...blocked.flatMap((other) => [other.y + other.h, other.y - rect.h])];
  const distance = (spot: Point) => Math.hypot(spot.x - rect.x, spot.y - rect.y);
  const spots = xs.flatMap((x) => ys.map((y) => ({ x, y }))).sort((a, b) => distance(a) - distance(b));
  return spots.find((spot) => clear(spot.x, spot.y)) ?? { x: rect.x, y: rect.y };
}

/**
 * Items in order of who keeps their spot: each one that overlaps an item before it moves to the
 * nearest spot clear of every other item, including the ones after it, so a move never lands on a
 * box that was fine. Returns the new top-left of each item that moved.
 */
export function separate(items: ReadonlyArray<{ id: string; rect: Rect }>, gap: number): Map<string, Point> {
  const settled: Rect[] = [];
  const moved = new Map<string, Point>();
  items.forEach((item, index) => {
    if (!settled.some((other) => intersects(other, item.rect))) {
      settled.push(item.rect);
      return;
    }
    const spot = freeSpot(item.rect, [...settled, ...items.slice(index + 1).map((later) => later.rect)], gap);
    moved.set(item.id, spot);
    settled.push({ ...item.rect, ...spot });
  });
  return moved;
}
