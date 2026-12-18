import { describe, expect, it } from "vitest";
import { EMPTY_CANVAS, inheritHandedOver, pruneCanvas } from "./canvasState";

describe("inheritHandedOver", () => {
  const before = { ...EMPTY_CANVAS, positions: { old: { x: 40, y: 80 }, fresh: { x: 900, y: 0 } }, sizes: { old: { w: 320, h: 200 } } };

  it("puts the fresh session's box where the old one was, at the old one's size, once the old one is gone", () => {
    const after = inheritHandedOver(before, [{ from: "old", to: "fresh" }], new Set(["fresh"]));
    expect(after.positions).toEqual({ fresh: { x: 40, y: 80 } });
    expect(after.sizes).toEqual({ fresh: { w: 320, h: 200 } });
  });

  it("leaves both boxes alone while the old session is still drawn", () => {
    expect(inheritHandedOver(before, [{ from: "old", to: "fresh" }], new Set(["old", "fresh"]))).toBe(before);
  });

  it("changes nothing when there is no spot to take over", () => {
    expect(inheritHandedOver(EMPTY_CANVAS, [{ from: "old", to: "fresh" }], new Set(["fresh"]))).toBe(EMPTY_CANVAS);
  });
});

describe("pruneCanvas with a handoff", () => {
  const before = { ...EMPTY_CANVAS, positions: { old: { x: 40, y: 80 }, fresh: { x: 900, y: 0 }, gone: { x: 0, y: 500 } }, sizes: { old: { w: 320, h: 200 } } };

  it("keeps the closed session's spot while a live session it handed off to has not taken it yet", () => {
    // A frame header measured right after the old session closes saves the canvas before the fresh box moves.
    const pruned = pruneCanvas(before, new Set(["fresh"]), [{ from: "old", to: "fresh" }]);
    expect(pruned.positions).toEqual({ old: { x: 40, y: 80 }, fresh: { x: 900, y: 0 } });
    expect(inheritHandedOver(pruned, [{ from: "old", to: "fresh" }], new Set(["fresh"])).positions).toEqual({ fresh: { x: 40, y: 80 } });
  });

  it("drops the spot when the session it handed off to is gone too", () => {
    expect(pruneCanvas(before, new Set([]), [{ from: "old", to: "fresh" }]).positions).toEqual({});
  });
});
