import { describe, expect, it } from "vitest";
import type { AgentCard } from "@/common/board/types";
import { agentCard } from "../../../../../test/fixtures";
import { myTurnSessions, nextMyTurn } from "./myTurnTour";
import { countChips } from "./stateChips";

const done = (id: string, at: number, more: Partial<AgentCard> = {}) => agentCard({ id, state: "done", stateSince: at, ...more });
const ids = (agents: AgentCard[]) => agents.map((agent) => agent.id);

function press(rounds: AgentCard[][]): string[] {
  return rounds.reduce<{ visited: string[]; went: string[] }>(
    ({ visited, went }, agents) => {
      const next = nextMyTurn(myTurnSessions(agents), visited);
      return next ? { visited: next.visited, went: [...went, next.agent.id] } : { visited, went };
    },
    { visited: [], went: [] },
  ).went;
}

describe("myTurnSessions", () => {
  it("lists the sessions waiting for an answer, the latest to stop first", () => {
    expect(ids(myTurnSessions([done("a", 10), done("c", 30, { state: "blocked" }), done("b", 20, { state: "waiting" })]))).toEqual(["c", "b", "a"]);
  });

  it("holds just what the 내 차례 chip counts", () => {
    const agents = [
      done("ok", 1),
      done("blocked", 2, { state: "blocked" }),
      done("working", 3, { state: "working" }),
      done("idle", 4, { state: "idle" }),
      done("stopped", 5, { interrupted: true }),
      done("old", 6, { dormant: true }),
      done("rested", 7),
      done("shell", 8, { agentType: "shell" }),
    ];
    const restOf = (agent: AgentCard) => (agent.id === "rested" ? ("idle" as const) : null);
    const turns = myTurnSessions(agents, restOf);
    expect(ids(turns)).toEqual(["blocked", "ok"]);
    expect(turns).toHaveLength(countChips(agents, restOf).myTurn);
  });

  it("goes by when the last reply ended, not by when a restarted daemon brought the session back, and puts one with no reply last", () => {
    expect(ids(myTurnSessions([done("silent", 100, { finishedAt: null }), done("a", 100, { finishedAt: 10 }), done("b", 100, { finishedAt: 20 })]))).toEqual(["b", "a", "silent"]);
  });
});

describe("nextMyTurn", () => {
  const three = [done("a", 10), done("b", 20), done("c", 30)];

  it("goes from the latest to the oldest, then starts over", () => {
    expect(press([three, three, three, three])).toEqual(["c", "b", "a", "c"]);
  });

  it("goes to a session that stopped meanwhile first, then on to the ones not visited yet", () => {
    const four = [...three, done("d", 40)];
    expect(press([three, three, four, four, four])).toEqual(["c", "b", "d", "a", "d"]);
  });

  it("passes a session that was answered, and visits it again once it stops another time", () => {
    const answered = [done("a", 10), done("b", 20, { state: "working" }), done("c", 30)];
    expect(press([three, answered, answered])).toEqual(["c", "a", "c"]);
    expect(press([three, [done("a", 10), done("b", 20), done("c", 50)]])).toEqual(["c", "c"]);
  });

  it("has nowhere to go when no session waits", () => {
    expect(nextMyTurn([], ["x"])).toBeNull();
  });
});
