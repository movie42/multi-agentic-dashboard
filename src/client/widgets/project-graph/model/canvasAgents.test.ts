import { afterEach, describe, expect, it, vi } from "vitest";
import type { SketchAgent, SketchItem } from "@/common/sketch/types";
import { startCanvasAgent } from "./canvasAgents";

const agent = (id: string): SketchAgent => ({ kind: "agent", id, x: 0, y: 0, w: 100, h: 100, color: "ink", shape: "rect", role: null, persona: null, prompt: "일", model: null, effort: null, sessionId: null, cwd: "/repo" });

describe("startCanvasAgent", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the drawing and writes the started sessions onto their agents", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true, started: { a: "s1", b: "s2" } }))));
    vi.stubGlobal("fetch", fetchMock);
    const state = { items: [agent("a"), agent("b"), agent("c")] as SketchItem[] };
    await expect(startCanvasAgent({ items: state.items, change: (edit) => (state.items = edit(state.items)) }, "a")).resolves.toBe("s1");
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({ itemId: "a" });
    expect(state.items.map((item) => (item.kind === "agent" ? item.sessionId : null))).toEqual(["s1", "s2", null]);
  });

  it("throws the server's reason when the start fails", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: false, error: "작업 폴더가 없는 에이전트가 있어요." }), { status: 500 }))));
    await expect(startCanvasAgent({ items: [agent("a")], change: () => undefined }, "a")).rejects.toThrow("작업 폴더");
  });

  it("writes the sessions that did start, then throws the reason the rest did not", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true, started: { a: "s1" }, error: "러너가 거절했어요" })))));
    const state = { items: [agent("a"), agent("b")] as SketchItem[] };
    await expect(startCanvasAgent({ items: state.items, change: (edit) => (state.items = edit(state.items)) }, "a")).rejects.toThrow("러너가 거절했어요");
    expect(state.items.map((item) => (item.kind === "agent" ? item.sessionId : null))).toEqual(["s1", null]);
  });
});
