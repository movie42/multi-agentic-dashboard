import { describe, expect, it } from "vitest";
import type { AgentCard } from "@/common/board/types";
import { agentCard } from "../../../../../test/fixtures";
import { finishedSessions, nextFinished } from "./finishedTour";

const done = (id: string, at: number, more: Partial<AgentCard> = {}) => agentCard({ id, state: "done", stateSince: at, ...more });
const ids = (agents: AgentCard[]) => agents.map((agent) => agent.id);

function press(rounds: AgentCard[][]): string[] {
  return rounds.reduce<{ visited: string[]; went: string[] }>(
    ({ visited, went }, agents) => {
      const next = nextFinished(finishedSessions(agents), visited);
      return next ? { visited: next.visited, went: [...went, next.agent.id] } : { visited, went };
    },
    { visited: [], went: [] },
  ).went;
}

describe("finishedSessions", () => {
  it("lists the sessions that finished, the latest first", () => {
    expect(ids(finishedSessions([done("a", 10), done("c", 30), done("b", 20)]))).toEqual(["c", "b", "a"]);
  });

  it("leaves out what did not finish: working, blocked, never prompted, stopped by a person, never answered, terminals and conductors", () => {
    const conductor = { conductor: { scope: { kind: "app" }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: "sia" }, parentId: null, links: [] } as unknown as AgentCard["orchestration"];
    expect(
      ids(
        finishedSessions([
          done("ok", 1),
          done("working", 2, { state: "working" }),
          done("blocked", 3, { state: "blocked" }),
          done("idle", 4, { state: "idle" }),
          done("stopped", 5, { interrupted: true }),
          done("silent", 8, { finishedAt: null }),
          done("shell", 6, { agentType: "shell" }),
          done("sia", 7, { orchestration: conductor }),
        ]),
      ),
    ).toEqual(["ok"]);
  });

  it("keeps a session left alone for hours, and drops one a person set to rest", () => {
    const agents = [done("old", 1, { dormant: true }), done("rested", 2)];
    expect(ids(finishedSessions(agents, (agent) => (agent.id === "rested" ? "idle" : null)))).toEqual(["old"]);
  });

  it("goes by when the last reply ended, not by when a restarted daemon brought the session back", () => {
    expect(ids(finishedSessions([done("a", 100, { finishedAt: 10 }), done("b", 100, { finishedAt: 20 })]))).toEqual(["b", "a"]);
  });
});

describe("nextFinished", () => {
  const three = [done("a", 10), done("b", 20), done("c", 30)];

  it("goes from the latest to the oldest, then starts over", () => {
    expect(press([three, three, three, three])).toEqual(["c", "b", "a", "c"]);
  });

  it("goes to a session that finished meanwhile first, then on to the ones not visited yet", () => {
    const four = [...three, done("d", 40)];
    expect(press([three, three, four, four, four])).toEqual(["c", "b", "d", "a", "d"]);
  });

  it("visits a session again once it finished another turn, and passes one that went back to work", () => {
    const again = [done("a", 10), done("b", 20), done("c", 50)];
    expect(press([three, again, again])).toEqual(["c", "c", "b"]);
    expect(press([three, [three[0]!, three[2]!]])).toEqual(["c", "a"]);
  });

  it("has nowhere to go without a finished session", () => {
    expect(nextFinished([], ["x"])).toBeNull();
  });
});
