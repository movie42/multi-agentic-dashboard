import { expect, it } from "vitest";
import { rawPoint, rotationOf } from "./rotation";

it("turns a screen the app shows sideways upright, and leaves one that already arrives sideways", () => {
  expect(rotationOf({ width: 1206, height: 2622, orientation: "portrait" })).toBe(0);
  expect(rotationOf({ width: 2007, height: 2853, orientation: "landscape_left" })).toBe(90);
  expect(rotationOf({ width: 2007, height: 2853, orientation: "landscape_right" })).toBe(270);
  expect(rotationOf({ width: 2007, height: 2853, orientation: "portrait_upside_down" })).toBe(180);
  expect(rotationOf({ width: 2622, height: 1206, orientation: "landscape_left" })).toBe(0);
  expect(rotationOf({ width: 1206, height: 2622 })).toBe(0);
});

it("finds the place on the screen as it arrives under a point on the turned one", () => {
  const shown = { x: 0.9, y: 0.2 };
  expect(rawPoint(0, shown)).toEqual(shown);
  // Turned a quarter clockwise, the arriving picture's top left is shown at the top right.
  expect(rawPoint(90, { x: 1, y: 0 })).toEqual({ x: 0, y: 0 });
  expect(rawPoint(90, { x: 1, y: 1 })).toEqual({ x: 1, y: 0 });
  expect(rawPoint(180, { x: 1, y: 0 })).toEqual({ x: 0, y: 1 });
  expect(rawPoint(270, { x: 0, y: 1 })).toEqual({ x: 0, y: 0 });
  expect(rawPoint(270, { x: 0, y: 0 })).toEqual({ x: 1, y: 0 });
});
