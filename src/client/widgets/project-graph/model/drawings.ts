import type { SketchItem } from "@/common/sketch/types";
import type { Point, Rect } from "./layout";

type Spots = ReadonlyMap<string, Point>;

const EPSILON = 0.001;
const NONE: Point = { x: 0, y: 0 };

export const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const isMove = (by: Point) => Math.abs(by.x) > EPSILON || Math.abs(by.y) > EPSILON;

export function rebaseDrawings(before: Spots, after: Spots, moved: Spots, drift: Spots = new Map()) {
  return (items: SketchItem[]): SketchItem[] => {
    const next = items.map((item): SketchItem => {
      const push = drift.get(item.id);
      const placed = push && item.kind === "section" ? { ...item, x: item.x + push.x, y: item.y + push.y } : item;
      const from = item.parent && before.get(item.parent.id);
      const to = item.parent && after.get(item.parent.id);
      if (!item.parent || !from || !to) return placed;
      const off = minus(minus(to, from), moved.get(item.parent.id) ?? NONE);
      return isMove(off) ? { ...placed, parent: { ...item.parent, x: item.parent.x + off.x, y: item.parent.y + off.y } } : placed;
    });
    return next.some((item, index) => item !== items[index]) ? next : items;
  };
}

const boxOf = (item: SketchItem): Rect | null => (item.kind === "section" ? { x: item.x, y: item.y, w: item.w, h: item.h } : null);
const sameBox = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

export function replayDrawings(before: readonly SketchItem[], after: readonly SketchItem[]) {
  const changes = new Map(
    after.flatMap((item, index) => {
      const old = before[index];
      if (!old || old === item) return [];
      const from = boxOf(old);
      const to = boxOf(item);
      return [[item.id, { parent: item.parent && old.parent ? { id: item.parent.id, by: minus(item.parent, old.parent) } : null, box: from && to && !sameBox(from, to) ? { from, to } : null }] as const];
    }),
  );
  return (items: SketchItem[]): SketchItem[] => {
    if (changes.size === 0) return items;
    return items.map((item): SketchItem => {
      const change = changes.get(item.id);
      if (!change) return item;
      const box = boxOf(item);
      const placed = item.kind === "section" && box && change.box && sameBox(box, change.box.from) ? { ...item, ...change.box.to } : item;
      if (!change.parent || !placed.parent || placed.parent.id !== change.parent.id) return placed;
      return { ...placed, parent: { ...placed.parent, x: placed.parent.x + change.parent.by.x, y: placed.parent.y + change.parent.by.y } };
    });
  };
}
