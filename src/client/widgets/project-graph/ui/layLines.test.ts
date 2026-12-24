import { expect, it } from "vitest";
import { layLines, type DrawnArrow } from "./layLines";

const rects: Record<string, { x: number; y: number; w: number; h: number }> = { memo: { x: 0, y: 0, w: 100, h: 100 }, one: { x: 600, y: 0, w: 100, h: 100 }, two: { x: 600, y: 24, w: 100, h: 100 } };
const lay = (arrows: DrawnArrow[]) =>
  layLines({ edges: [], arrows, rectOf: (id) => rects[id] ?? null, obstacles: [], titles: [], ends: {}, endDrag: null, selectedId: null, focusClusters: new Set() }).arrowCables;

it("keeps room for everything an arrow shows, its name and its button", () => {
  const [first, second] = [...lay([{ id: "a", from: "memo", to: "one", tags: ["아주 긴 이름의 화살표", "다시 보내기"] }, { id: "b", from: "memo", to: "two", tags: ["아주 긴 이름의 화살표", "다시 보내기"] }]).values()];
  const apart = Math.abs(first!.mid.y - second!.mid.y) >= 22 || Math.abs(first!.mid.x - second!.mid.x) >= 200;
  expect(apart).toBe(true);
});
