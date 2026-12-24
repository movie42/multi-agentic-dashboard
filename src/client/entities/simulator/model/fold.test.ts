import { expect, it } from "vitest";
import { BODY_ASPECT, flatScreen, nextPose, panelPlace } from "./fold";

const cover = { width: 1398, height: 2034 };
const inner = { width: 2007, height: 2853 };

it("turns the short way round", () => {
  const start = nextPose(null, { ...inner, rotation: 270 });
  const once = nextPose(start, { ...inner, rotation: 0 });
  expect([start.angle, once.angle, once.jump]).toEqual([270, 360, false]);
  expect(nextPose(once, { ...inner, rotation: 270 }).angle).toBe(270);
});

it("swaps to the other panel without turning on the way", () => {
  const open = nextPose(null, { ...inner, rotation: 90 });
  expect(nextPose(open, { ...cover, rotation: 0 })).toMatchObject({ angle: 0, jump: true });
});

/** As the renderer reports a half-folded device on its side: the outer edges lean towards the viewer. */
const HALF_FOLDED = [
  [[0.23, 0.51], [0.77, 0.51], [0.78, 0.91], [0.22, 0.91], [0, 0.5, 1, 0.5]],
  [[0.22, 0.12], [0.78, 0.12], [0.77, 0.51], [0.23, 0.51], [0, 0, 1, 0.5]],
];

it("finds the place on a half-folded panel that lies under the pointer", () => {
  const hinge = panelPlace(HALF_FOLDED, { x: 0.5, y: 0.51 });
  expect(hinge.x).toBeCloseTo(0.5);
  expect(hinge.y).toBeCloseTo(0.5);
  const corner = panelPlace(HALF_FOLDED, { x: 0.78, y: 0.91 });
  expect([corner.x, corner.y].map((share) => share.toFixed(3))).toEqual(["1.000", "1.000"]);
  // The diagonals of a leaf cross in its middle, which perspective moves towards the far edge.
  const across = 0.54 / (0.54 + 0.56);
  const middle = panelPlace(HALF_FOLDED, { x: 0.5, y: 0.51 + 0.4 * across });
  expect(middle.x).toBeCloseTo(0.5);
  expect(middle.y).toBeCloseTo(0.75);
});

it("keeps a pointer that left the panel on its edge", () => {
  expect(panelPlace(HALF_FOLDED, { x: 0.5, y: 0.02 }).y).toBe(0);
  expect(panelPlace(HALF_FOLDED, { x: 0.95, y: 0.7 }).x).toBe(1);
});

it("tells where a flat panel lies and how far it is turned", () => {
  // Open and upright, the inner panel's own top is on the right.
  const open = flatScreen([
    [[0.9, 0.2], [0.9, 0.8], [0.5, 0.8], [0.5, 0.2], [0, 0, 1, 0.5]],
    [[0.5, 0.2], [0.5, 0.8], [0.1, 0.8], [0.1, 0.2], [0, 0.5, 1, 0.5]],
  ]);
  expect(open?.angle).toBeCloseTo(90);
  expect(open?.middle.x).toBeCloseTo(0.5);
  expect(open?.middle.y).toBeCloseTo(0.5);
  expect(open?.width).toBeCloseTo(0.6 / BODY_ASPECT);
  expect(open?.height).toBeCloseTo(0.8 * BODY_ASPECT);
  expect(flatScreen([])).toBeNull();
});
