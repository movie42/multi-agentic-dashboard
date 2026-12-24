import { expect, it } from "vitest";
import { homeEdge, rawDelta, rawPoint, rotationOf, turnedPoint } from "./rotation";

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

it.each([
  [0, 3],
  [90, 4],
  [180, 2],
  [270, 1],
] as const)("takes a drag from the bottom of a screen turned by %i as coming in over the panel's side %i", (rotation, edge) => {
  expect(homeEdge(rotation, 0.98)).toBe(edge);
  expect(homeEdge(rotation, 0.8)).toBeUndefined();
});

it("scrolls a turned panel the way the wheel goes on the screen", () => {
  expect(rawDelta(0, { dx: 0.1, dy: 0.2 })).toEqual({ dx: 0.1, dy: 0.2 });
  expect(rawDelta(90, { dx: 0.1, dy: 0.2 })).toEqual({ dx: 0.2, dy: -0.1 });
  expect(rawDelta(180, { dx: 0.1, dy: 0.2 })).toEqual({ dx: -0.1, dy: -0.2 });
  expect(rawDelta(270, { dx: 0.1, dy: 0.2 })).toEqual({ dx: -0.2, dy: 0.1 });
});

it.each([0, 90, 180, 270] as const)("goes from the picture as it arrives to the one turned by %i and back", (rotation) => {
  const place = turnedPoint(rotation, rawPoint(rotation, { x: 0.2, y: 0.7 }));
  expect(place.x).toBeCloseTo(0.2);
  expect(place.y).toBeCloseTo(0.7);
});
