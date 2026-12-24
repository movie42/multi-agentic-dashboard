import { expect, it } from "vitest";
import { nextPose, unfolded } from "./fold";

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

it("finds the place on a tilted half that lies under the pointer", () => {
  expect(unfolded({ x: 0.3, y: 0.2 }, 50, 1.4)).toEqual({ x: 0.3, y: 0.2 });
  expect(unfolded({ x: 0.3, y: 0.9 }, 0, 1.4)).toEqual({ x: 0.3, y: 0.9 });
  // Forwards: a point 0.4 below the hinge line, tilted by 50 degrees and seen from four widths away.
  const tilt = (50 * Math.PI) / 180;
  const down = 0.4 * 1.4;
  const nearer = 4 / (4 - down * Math.sin(tilt));
  const seen = { x: 0.5 + 0.3 * nearer, y: 0.5 + (down * Math.cos(tilt) * nearer) / 1.4 };
  const place = unfolded(seen, 50, 1.4);
  expect(place.x).toBeCloseTo(0.8);
  expect(place.y).toBeCloseTo(0.9);
});
