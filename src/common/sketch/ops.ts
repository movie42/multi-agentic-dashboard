import type { SketchItem, SketchPoint, SketchRect } from "./types";

export const SKETCH_MIN_SIZE = 16;

type PenPoint = [number, number];

export function dragBox(from: SketchPoint, to: SketchPoint): SketchRect {
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
}

export function boundsOf(item: SketchItem): SketchRect {
  if (item.kind === "arrow") return dragBox({ x: item.x1, y: item.y1 }, { x: item.x2, y: item.y2 });
  if (item.kind === "pen") {
    const xs = item.points.map(([x]) => x);
    const ys = item.points.map(([, y]) => y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { x: item.x, y: item.y, w: item.w, h: item.h };
}

export function shift(item: SketchItem, by: SketchPoint): SketchItem {
  if (item.kind === "arrow") return { ...item, x1: item.x1 + by.x, y1: item.y1 + by.y, x2: item.x2 + by.x, y2: item.y2 + by.y };
  if (item.kind === "pen") return { ...item, points: item.points.map(([x, y]): PenPoint => [x + by.x, y + by.y]) };
  return { ...item, x: item.x + by.x, y: item.y + by.y };
}

export function moveItems(items: SketchItem[], ids: ReadonlySet<string>, by: SketchPoint): SketchItem[] {
  return items.map((item) => (ids.has(item.id) ? shift(item, by) : item));
}

/** A box's bottom-right corner dragged to `corner`; lines and pen strokes have no corner. */
export function resizeItem(item: SketchItem, corner: SketchPoint): SketchItem {
  if (item.kind === "arrow" || item.kind === "pen") return item;
  return { ...item, w: Math.max(SKETCH_MIN_SIZE, corner.x - item.x), h: Math.max(SKETCH_MIN_SIZE, corner.y - item.y) };
}

const touches = (a: SketchRect, b: SketchRect) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

export function hitItems(items: SketchItem[], area: SketchRect): SketchItem[] {
  return items.filter((item) => touches(boundsOf(item), area));
}

/** Keeps a point only once it is `tolerance` away from the last kept one; both ends always stay. */
/** Evenly drops points past `limit` (the save limit), keeping the first and last. */
export function capPoints(points: PenPoint[], limit: number): PenPoint[] {
  if (points.length <= limit) return points;
  const step = (points.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, index) => points[Math.round(index * step)]).filter((point): point is PenPoint => point !== undefined);
}

export function simplify(points: PenPoint[], tolerance: number): PenPoint[] {
  const [first, ...rest] = points;
  const last = rest.pop();
  if (!first || !last) return points;
  const kept = rest.reduce<PenPoint[]>((acc, point) => {
    const anchor = acc.at(-1) ?? first;
    return Math.hypot(point[0] - anchor[0], point[1] - anchor[1]) < tolerance ? acc : [...acc, point];
  }, [first]);
  return [...kept, last];
}

export function penPath(points: PenPoint[]): string {
  const [first, ...rest] = points;
  if (!first) return "";
  const tail = rest.length > 0 ? rest : [[first[0] + 0.01, first[1]] satisfies PenPoint];
  return [`M ${first[0]} ${first[1]}`, ...tail.map(([x, y]) => `L ${x} ${y}`)].join(" ");
}

export interface FrameExtent extends SketchRect {
  section?: true;
}

/** How far the drawings in each frame reach, by frame id, measured from the frame's corner they were placed by. */
export function frameExtentsOf(items: readonly SketchItem[]): Map<string, FrameExtent[]> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const holdsFrames = (item: SketchItem) => item.kind === "section" && (item.holds?.length ?? 0) > 0;
  const placed = (item: SketchItem, depth = 0): { frame: string; at: SketchPoint } | null => {
    if (!item.parent || holdsFrames(item) || depth > items.length) return null;
    const box = boundsOf(item);
    const offset = { x: box.x - item.parent.x, y: box.y - item.parent.y };
    const host = byId.get(item.parent.id);
    if (!host) return { frame: item.parent.id, at: offset };
    const outer = item.kind === "section" ? placed(host, depth + 1) : null;
    return outer && { frame: outer.frame, at: { x: outer.at.x + offset.x, y: outer.at.y + offset.y } };
  };
  const extents = new Map<string, FrameExtent[]>();
  items.forEach((item) => {
    const spot = placed(item);
    if (!spot) return;
    const { w, h } = boundsOf(item);
    extents.set(spot.frame, [...(extents.get(spot.frame) ?? []), { ...spot.at, w, h, ...(item.kind === "section" ? { section: true } : {}) }]);
  });
  return extents;
}
