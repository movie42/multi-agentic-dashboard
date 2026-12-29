import { describe, expect, it } from "vitest";
import type { SketchItem } from "@/common/sketch/types";
import { keepCapture } from "./keepCapture";

const card = (id: string, udid: string): SketchItem => ({ kind: "simulator", id, x: 0, y: 0, w: 100, h: 200, color: "ink", device: { udid, name: udid } });
const shot = { id: "shot", kind: "image" as const, path: "/a.jpg", at: 1, sent: false };

describe("keepCapture", () => {
  it("adds it to one card of that device and leaves the rest as it was", () => {
    const boards = { a: [card("other", "android:B")], b: [card("one", "android:A"), card("two", "android:A")] };
    expect(keepCapture(boards, "android:A", shot)).toEqual({ a: boards.a, b: [{ ...boards.b[0], captures: [shot] }, boards.b[1]] });
  });

  it("changes nothing when no card shows the device", () => {
    expect(keepCapture({ a: [card("other", "android:B")] }, "android:A", shot)).toBeNull();
  });
});
