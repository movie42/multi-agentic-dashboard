import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { openedBy, openedByLabel } from "./openedBy";

const scope = { kind: "app" as const, root: "/bots/sia", paths: [], projects: [] };
const asConductor = (bot: string | null) => ({
  conductor: { scope, knownProjects: [], worktreeRequest: null, projectRequest: null, bot },
  parentId: null,
  links: [],
});

const sia = agentCard({ id: "sia", orchestration: asConductor("sia") });
const conductor = agentCard({ id: "c", parentId: "sia", orchestration: asConductor(null) });
const worker = agentCard({ id: "w", parentId: "c" });
const siaTerminal = agentCard({ id: "t", parentId: "sia", agentType: "shell" });
const mine = agentCard({ id: "m" });
const agents = [sia, conductor, worker, siaTerminal, mine];

describe("openedBy", () => {
  it("names who opened a session from its direct parent, and the chain from the top down", () => {
    expect(openedBy(worker, agents)).toEqual({ kind: "conductor", chain: [sia, conductor] });
    expect(openedBy(conductor, agents)).toEqual({ kind: "sia", chain: [sia] });
    expect(openedBy(siaTerminal, agents)).toEqual({ kind: "sia", chain: [sia] });
    expect(openedBy(mine, agents)).toEqual({ kind: "person", chain: [] });
  });

  it("names a terminal opened from a plain session as opened from a session", () => {
    const fromSession = agentCard({ id: "ft", parentId: "m", agentType: "shell" });
    expect(openedBy(fromSession, [...agents, fromSession])).toEqual({ kind: "session", chain: [mine] });
    expect(openedByLabel("session")).toBe("세션에서 열었어요");
  });

  it("counts a session whose opener is gone from the board as opened by the person", () => {
    expect(openedBy(agentCard({ id: "orphan", parentId: "closed" }), agents)).toEqual({ kind: "person", chain: [] });
  });

  it("stops on a parent loop instead of walking forever", () => {
    const a = agentCard({ id: "a", parentId: "b", orchestration: asConductor(null) });
    const b = agentCard({ id: "b", parentId: "a", orchestration: asConductor(null) });
    expect(openedBy(a, [a, b]).chain.map((agent) => agent.id)).toEqual(["b"]);
  });

  it("reads as one Korean line", () => {
    expect(openedByLabel("sia")).toBe("시아가 열었어요");
    expect(openedByLabel("conductor")).toBe("지휘자가 열었어요");
    expect(openedByLabel("person")).toBe("내가 열었어요");
  });
});
