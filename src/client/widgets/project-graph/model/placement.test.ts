import { describe, expect, it } from "vitest";
import { intersects, type Rect } from "./layout";
import { freeSpot, separate } from "./placement";

const box = (x: number, y: number, w = 100, h = 100): Rect => ({ x, y, w, h });

describe("freeSpot", () => {
  it("keeps the spot when nothing is in the way", () => {
    expect(freeSpot(box(0, 0), [box(300, 0)], 20)).toEqual({ x: 0, y: 0 });
  });

  it("moves to the nearest side that is clear, leaving the gap", () => {
    // Overlaps the taken box by 30 on its right edge: stepping left is the shortest way out.
    expect(freeSpot(box(-70, 0), [box(0, 0)], 20)).toEqual({ x: -120, y: 0 });
    // Mostly below it: stepping down is shorter.
    expect(freeSpot(box(0, 80), [box(0, 0)], 20)).toEqual({ x: 0, y: 120 });
  });

  it("finds a spot clear of every taken box, not just the first", () => {
    const taken = [box(0, 0), box(120, 0), box(0, 120)];
    const spot = freeSpot(box(10, 10), taken, 20);
    const placed = { ...spot, w: 100, h: 100 };
    expect(taken.some((rect) => intersects(rect, placed))).toBe(false);
  });
});

describe("separate", () => {
  it("leaves items that do not overlap where they are", () => {
    expect(separate([{ id: "a", rect: box(0, 0) }, { id: "b", rect: box(200, 0) }], 20).size).toBe(0);
  });

  it("moves the later item out of an earlier one, and keeps the earlier one in place", () => {
    const moved = separate([{ id: "a", rect: box(0, 0) }, { id: "b", rect: box(60, 0) }], 20);
    expect([...moved.keys()]).toEqual(["b"]);
    expect(moved.get("b")).toEqual({ x: 120, y: 0 });
  });

  it("does not drop a moved item onto an item that was clear", () => {
    // b overlaps a; the spot right of a is where c already sits, so b goes elsewhere and c stays.
    const moved = separate(
      [
        { id: "a", rect: box(0, 0) },
        { id: "b", rect: box(60, 0) },
        { id: "c", rect: box(120, 0) },
      ],
      20,
    );
    expect(moved.has("c")).toBe(false);
    const b = { ...moved.get("b")!, w: 100, h: 100 };
    expect(intersects(b, box(0, 0)) || intersects(b, box(120, 0))).toBe(false);
  });

  it("moves a frame that sits closer than the gap to an earlier frame, but leaves boxes that close", () => {
    // 5px under a: not on top of it, but close enough that the two read as one.
    const frames = separate([{ id: "a", rect: box(0, 0), frame: true }, { id: "b", rect: box(0, 105), frame: true }], 20);
    expect(moved(frames, "b").y).toBeGreaterThanOrEqual(120);
    expect(separate([{ id: "a", rect: box(0, 0) }, { id: "b", rect: box(0, 105) }], 20).size).toBe(0);
  });

  it("leaves a frame exactly the gap away where it is", () => {
    expect(separate([{ id: "a", rect: box(0, 0), frame: true }, { id: "b", rect: box(0, 120), frame: true }], 20).size).toBe(0);
  });

  it("never moves a fixed item, even onto another, and moves only the loose one off them", () => {
    const spots = separate(
      [
        { id: "a", rect: box(0, 0), frame: true, fixed: true },
        { id: "b", rect: box(50, 0), frame: true, fixed: true },
        { id: "c", rect: box(20, 20), frame: true },
      ],
      20,
    );
    expect(spots.has("a")).toBe(false);
    expect(spots.has("b")).toBe(false);
    const c = { ...moved(spots, "c"), w: 100, h: 100 };
    expect(intersects(c, box(0, 0)) || intersects(c, box(50, 0))).toBe(false);
  });
});

function moved(spots: Map<string, { x: number; y: number }>, id: string) {
  const spot = spots.get(id);
  if (!spot) throw new Error(`${id} did not move`);
  return spot;
}
