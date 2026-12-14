import { describe, expect, it } from "vitest";
import { arrowEnds, inputsOf, outlineOf, outputsOf, targetAt } from "./wiring";
import type { SketchArrow, SketchItem } from "./types";

const agent: SketchItem = { kind: "agent", id: "g", x: 300, y: 0, w: 100, h: 100, color: "ink", shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: null };
const note: SketchItem = { kind: "note", id: "n", x: 0, y: 0, w: 100, h: 100, color: "yellow", text: "한국어로 답해" };
const secret: SketchItem = { kind: "secret", id: "k", x: 0, y: 200, w: 100, h: 60, color: "gray", keys: ["API_TOKEN"] };
const result: SketchItem = { kind: "note", id: "out", x: 600, y: 0, w: 100, h: 100, color: "yellow", text: "" };
const label: SketchItem = { kind: "rect", id: "r", x: 0, y: 400, w: 100, h: 50, color: "ink", text: "결제 모듈만 봐" };
const arrow = (id: string, from: string, to: string): SketchArrow => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", from, to });

describe("canvas wiring", () => {
  it("draws an attached arrow from the edge of one box to the edge of the other", () => {
    const rects = new Map([["n", { x: 0, y: 0, w: 100, h: 100 }], ["g", { x: 300, y: 0, w: 100, h: 100 }]]);
    const ends = arrowEnds(arrow("a", "n", "g"), (id) => rects.get(id));
    expect(ends).toEqual({ x1: 100, y1: 50, x2: 300, y2: 50 });
  });

  it("starts an arrow on a diamond's or a circle's outline, not on its box", () => {
    const loose: SketchArrow = { kind: "arrow", id: "a", x1: 0, y1: 0, x2: 150, y2: 150, color: "ink", from: "d" };
    expect(arrowEnds(loose, () => ({ x: 0, y: 0, w: 100, h: 100, outline: "diamond" }))).toMatchObject({ x1: 75, y1: 75 });
    const circle = arrowEnds(loose, () => ({ x: 0, y: 0, w: 100, h: 100, outline: "ellipse" }));
    expect(circle.x1).toBeCloseTo(50 + 50 / Math.SQRT2);
    expect(outlineOf({ ...agent, kind: "agent", shape: "diamond" } as SketchItem)).toBe("diamond");
    expect(outlineOf({ ...agent, kind: "agent", shape: "circle" } as SketchItem)).toBe("ellipse");
    expect(outlineOf(note)).toBe("box");
  });

  it("keeps the stored end of an arrow whose box is gone", () => {
    expect(arrowEnds(arrow("a", "n", "gone"), () => undefined)).toEqual({ x1: 0, y1: 0, x2: 1, y2: 1 });
  });

  it("collects notes, shape text and secrets that point at the agent", () => {
    const items = [agent, note, secret, label, arrow("a1", "n", "g"), arrow("a2", "k", "g"), arrow("a3", "r", "g")];
    expect(inputsOf("g", items)).toEqual({ texts: [{ id: "n", text: "한국어로 답해" }, { id: "r", text: "결제 모듈만 봐" }], secrets: [{ id: "k", keys: ["API_TOKEN"] }] });
  });

  it("gives every agent in a section the notes and secrets lying in that section", () => {
    const section: SketchItem = { kind: "section", id: "sec", x: -50, y: -50, w: 500, h: 400, color: "gray", title: "결제" };
    expect(inputsOf("g", [section, agent, note, secret, label])).toEqual({ texts: [{ id: "n", text: "한국어로 답해" }], secrets: [{ id: "k", keys: ["API_TOKEN"] }] });
  });

  it("finds the notes an agent writes its answer into", () => {
    expect(outputsOf("g", [agent, result, note, arrow("a", "g", "out"), arrow("b", "n", "g")])).toEqual(["out"]);
  });

  it("attaches an arrow end to the topmost box under the point, or a session box when no drawing is there", () => {
    const drawn = [label, note, agent];
    expect(targetAt({ x: 50, y: 50 }, drawn, [])).toBe("n");
    expect(targetAt({ x: 350, y: 50 }, drawn, [{ id: "session-1", x: 300, y: 0, w: 200, h: 200 }])).toBe("g");
    expect(targetAt({ x: 450, y: 150 }, drawn, [{ id: "session-1", x: 300, y: 0, w: 200, h: 200 }])).toBe("session-1");
    expect(targetAt({ x: 1000, y: 1000 }, drawn, [])).toBeNull();
  });
});
