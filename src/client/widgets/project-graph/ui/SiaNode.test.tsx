import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import type { GraphNode } from "../model/graph";
import { SiaNode, siaChildren } from "./SiaNode";

const sia = agentCard({ id: "sia", state: "working", context: { percent: 42, tokens: 175943, windowSize: 1000000 } });
const node = (id: string, kind: GraphNode["kind"], parentId: string | null): GraphNode => ({ id, kind, agent: agentCard({ id, parentId }) });

describe("SiaNode", () => {
  it("counts only what 시아 opened herself, by kind", () => {
    const nodes = [node("c", "conductor", "sia"), node("w", "session", "c"), node("s", "session", "sia"), node("t", "shell", "sia"), node("m", "session", null)];
    expect(siaChildren({ id: "sia", agent: sia, ghost: false }, nodes)).toEqual({ conductors: 1, sessions: 1, terminals: 1 });
    expect(siaChildren({ id: "sia-spot", agent: null, ghost: false }, nodes)).toEqual({ conductors: 0, sessions: 0, terminals: 0 });
  });

  it("shows her as asleep when she has no session", () => {
    render(<SiaNode spot={{ id: "sia-spot", agent: null, ghost: false }} opened={{ conductors: 0, sessions: 0, terminals: 0 }} selected={false} />);
    expect(screen.getByText("잠듦")).toBeTruthy();
  });

  it("says what she opened in this project on her dashed spot", () => {
    render(<SiaNode spot={{ id: "sia", agent: sia, ghost: true }} opened={{ conductors: 1, sessions: 0, terminals: 1 }} selected={false} />);
    expect(screen.getByText("이 프로젝트에서 지휘 1 · 터미널 1")).toBeTruthy();
  });
});
