import { describe, expect, it } from "vitest";
import { type Chrome, layoutBezel } from "./bezel";

const button = (anchor: "left" | "right" | "top" | "bottom", x: number, y: number) => ({ accessibilityTitle: "Volume Up", usagePage: 12, usage: 233, image: "Button", onTop: false, anchor, align: "leading", offsets: { rollover: { x, y } } });
const duo: Chrome = {
  images: { composite: "Body", sizing: { leftWidth: 26, rightWidth: 22, topHeight: 14, bottomHeight: 14 } },
  inputs: [button("top", 236, 2), button("right", -10, 202)],
};

describe("layoutBezel", () => {
  it("puts the screen in the opening of the body and lets the side buttons stand out", () => {
    const sizes = new Map([
      ["Body", { width: 514, height: 706 }],
      ["Button", { width: 16, height: 16 }],
    ]);
    const layout = layoutBezel(duo, sizes, { width: 466, height: 678 });
    // The top button stands 6 out of the body, so everything else moves down by that much.
    expect(layout).toMatchObject({ width: 514, height: 712, screen: { x: 26, y: 20, width: 466, height: 678 } });
    expect(layout.parts).toEqual([
      { image: "Button", x: 236, y: 0, width: 16, height: 16 },
      { image: "Button", x: 496, y: 208, width: 16, height: 16 },
      { image: "Body", x: 0, y: 6, width: 514, height: 706 },
    ]);
    expect(layout.buttons[1]).toEqual({ name: "Volume Up", page: 12, usage: 233, x: 496, y: 208, width: 16, height: 16 });
  });

  it("lays a button along its edge when its picture is drawn across it", () => {
    const sizes = new Map([
      ["Body", { width: 660, height: 924 }],
      ["Button", { width: 63, height: 16 }],
    ]);
    const layout = layoutBezel({ images: duo.images, inputs: [button("left", 5, 114)] }, sizes, { width: 626, height: 890 });
    expect(layout.parts[0]).toEqual({ image: "Button", x: 0, y: 114, width: 16, height: 63 });
  });

  it("stretches the sides between the corners for a body that comes in pieces", () => {
    const pieces = { topLeft: "TL", top: "T", topRight: "TR", right: "R", bottomRight: "BR", bottom: "B", bottomLeft: "BL", left: "L" };
    const corner = { width: 60, height: 60 };
    const sizes = new Map([["TL", corner], ["TR", corner], ["BL", corner], ["BR", corner], ["T", { width: 1, height: 60 }], ["B", { width: 1, height: 60 }], ["L", { width: 60, height: 1 }], ["R", { width: 60, height: 1 }]]);
    const layout = layoutBezel({ images: { ...pieces, sizing: { leftWidth: 20, rightWidth: 20, topHeight: 20, bottomHeight: 20 } }, inputs: [] }, sizes, { width: 360, height: 760 });
    expect(layout).toMatchObject({ width: 400, height: 800, screen: { x: 20, y: 20, width: 360, height: 760 } });
    expect(layout.parts).toContainEqual({ image: "T", x: 60, y: 0, width: 280, height: 60 });
    expect(layout.parts).toContainEqual({ image: "R", x: 340, y: 60, width: 60, height: 680 });
    expect(layout.parts).toContainEqual({ image: "BR", x: 340, y: 740, width: 60, height: 60 });
  });
});
