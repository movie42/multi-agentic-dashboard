import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES } from "@/common/roles/roles";
import type { SketchAgent, SketchItem } from "@/common/sketch/types";
import { agentsToStart, composeLaunch } from "./composeLaunch";

const agent = (id: string, overrides: Partial<SketchAgent> = {}): SketchAgent => ({
  kind: "agent", id, x: 0, y: 0, w: 100, h: 100, color: "ink", shape: "rect", role: null, persona: null, prompt: `${id} 일`, model: null, effort: null, sessionId: null, cwd: "/repo", ...overrides,
});
const arrow = (id: string, from: string, to: string, label?: string): SketchItem => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", from, to, ...(label ? { label } : {}) });
const memo: SketchItem = { kind: "note", id: "n", x: 500, y: 500, w: 100, h: 100, color: "yellow", text: "테스트부터 써" };
const secret: SketchItem = { kind: "secret", id: "k", x: 500, y: 700, w: 100, h: 60, color: "gray", keys: ["API_TOKEN"] };

describe("composeLaunch", () => {
  it("starts a first agent with its prompt, role harness, linked notes, secrets and automatic model", () => {
    const first = agent("a", { shape: "parallelogram" });
    const launch = composeLaunch(first, [first, memo, secret, arrow("1", "n", "a"), arrow("2", "k", "a")], DEFAULT_ROLES);
    expect(launch).toMatchObject({ prompt: "a 일", model: "sonnet", effort: "medium", mode: "work", secrets: [{ item: "k", key: "API_TOKEN" }] });
    expect(launch.harness).toContain("리뷰어");
    expect(launch.harness).toContain("테스트부터 써");
  });

  it("holds a downstream agent's prompt in its harness until the previous agent's answer arrives", () => {
    const first = agent("a");
    const second = agent("b", { model: "fable", effort: "max" });
    const launch = composeLaunch(second, [first, second, arrow("1", "a", "b")], DEFAULT_ROLES);
    expect(launch.prompt).toBeUndefined();
    expect(launch.harness).toContain("b 일");
    expect(launch).toMatchObject({ model: "fable", effort: "max" });
  });

  it("tells a judge which branch names it picks from", () => {
    const judge = agent("j", { shape: "diamond" });
    const launch = composeLaunch(judge, [judge, agent("p"), agent("f"), arrow("1", "j", "p", "통과"), arrow("2", "j", "f", "실패")], DEFAULT_ROLES);
    expect(launch.mode).toBe("judge");
    expect(launch.harness).toContain("choose_branch");
    expect(launch.harness).toContain("통과, 실패");
  });

  it("runs the 둥근 끝 shape as a conductor", () => {
    const lead = agent("c", { shape: "terminal" });
    expect(composeLaunch(lead, [lead], DEFAULT_ROLES).mode).toBe("conductor");
  });
});

describe("agentsToStart", () => {
  it("starts the agent and every unstarted agent downstream of it, once each", () => {
    const items = [agent("a"), agent("b"), agent("c", { sessionId: "s-c" }), agent("d"), agent("x"), arrow("1", "a", "b"), arrow("2", "b", "c"), arrow("3", "c", "d"), arrow("4", "d", "b"), arrow("5", "n", "x")];
    expect(agentsToStart("a", items)).toEqual(["a", "b", "d"]);
  });
});
