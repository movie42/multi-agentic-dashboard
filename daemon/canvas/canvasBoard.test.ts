import { describe, expect, it } from "vitest";
import type { SketchItem } from "../../src/common/sketch/types.ts";
import { canvasText, writeAnswer } from "./canvasBoard.ts";

const agent: SketchItem = { kind: "agent", id: "g", x: 300, y: 0, w: 100, h: 100, color: "ink", shape: "rect", role: null, persona: null, prompt: "결제 고쳐", model: null, effort: null, sessionId: "s1", cwd: "/repo" };
const memo: SketchItem = { kind: "note", id: "n", x: 0, y: 0, w: 100, h: 100, color: "yellow", text: "한국어로 답해" };
const secret: SketchItem = { kind: "secret", id: "k", x: 0, y: 200, w: 100, h: 60, color: "gray", keys: ["API_TOKEN"] };
const out: SketchItem = { kind: "note", id: "out", x: 600, y: 0, w: 100, h: 100, color: "yellow", text: "예전 결과" };
const arrow = (id: string, from: string, to: string): SketchItem => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", from, to });
const boards = { "/repo": [agent, memo, secret, out, arrow("a", "n", "g"), arrow("b", "k", "g"), arrow("c", "g", "out")], "/other": [memo] };

describe("canvas board in the daemon", () => {
  it("writes the agent's last answer into the notes it points at", () => {
    const next = writeAnswer(boards, "s1", "결제 버그 고쳤어요", 5000);
    expect(next?.["/repo"]?.find((item) => item.id === "out")).toMatchObject({ text: "결제 버그 고쳤어요", answeredAt: 5000 });
    expect(next?.["/repo"]?.find((item) => item.id === "n")).toMatchObject({ text: "한국어로 답해" });
    expect(next?.["/other"]).toBe(boards["/other"]);
  });

  it("changes nothing for a session no canvas agent holds, or one with no answer notes", () => {
    expect(writeAnswer(boards, "s9", "답", 1)).toBeNull();
    expect(writeAnswer({ "/repo": [agent] }, "s1", "답", 1)).toBeNull();
  });

  it("reads what is linked to the agent, with secret names but never values", () => {
    const text = canvasText(boards, "s1");
    expect(text).toContain("한국어로 답해");
    expect(text).toContain("API_TOKEN");
    expect(text).toContain("결제 고쳐");
    expect(canvasText(boards, "s9")).toBeNull();
  });
});
