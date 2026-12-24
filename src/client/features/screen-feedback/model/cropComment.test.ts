import { expect, it } from "vitest";
import type { ScreenComment } from "@/common/sketch/types";
import { closeUpOf } from "./cropComment";

const comment: ScreenComment = { id: "c1", frame: { path: "/data/a.jpg", width: 1000, height: 2000 }, x: 0.5, y: 0.5, w: 0, h: 0, text: "글", sent: false };

it("shows what is around a point", () => {
  expect(closeUpOf(comment)).toEqual({ x: 300, y: 800, w: 400, h: 400 });
});

it("shows an area with a margin around it", () => {
  expect(closeUpOf({ ...comment, x: 0.2, y: 0.2, w: 0.5, h: 0.1 })).toEqual({ x: 100, y: 300, w: 700, h: 400 });
});

it("stays on the screen near an edge", () => {
  expect(closeUpOf({ ...comment, x: 0, y: 1 })).toEqual({ x: 0, y: 1800, w: 200, h: 200 });
});
