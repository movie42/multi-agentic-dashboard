import { describe, expect, it } from "vitest";
import { nearestCorner, parseCorner } from "./corner";

describe("corner", () => {
  const screen = { w: 1440, h: 900 };

  it("snaps a dropped button to the nearest of the four corners", () => {
    expect(nearestCorner({ x: 100, y: 80 }, screen)).toBe("top-left");
    expect(nearestCorner({ x: 1300, y: 120 }, screen)).toBe("top-right");
    expect(nearestCorner({ x: 200, y: 800 }, screen)).toBe("bottom-left");
    expect(nearestCorner({ x: 721, y: 451 }, screen)).toBe("bottom-right");
  });

  it("reads a stored corner back, falling back to the bottom right", () => {
    expect(parseCorner("top-left")).toBe("top-left");
    expect(parseCorner("middle")).toBe("bottom-right");
    expect(parseCorner(undefined)).toBe("bottom-right");
  });
});
