import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { chipOf, countChips, matchesChips } from "./stateChips";

describe("chipOf", () => {
  it.each([
    [{ state: "done" }, "myTurn"],
    [{ state: "blocked" }, "myTurn"],
    [{ state: "waiting" }, "myTurn"],
    [{ state: "working" }, "working"],
    [{ state: "idle", interrupted: true }, "paused"],
    [{ state: "idle" }, "waiting"],
    [{ state: "done", dormant: true }, "waiting"],
    [{ state: "working", agentType: "shell" }, "terminal"],
  ] as const)("%o → %s", (fields, expected) => {
    expect(chipOf(agentCard(fields))).toBe(expected);
  });

  it("puts a session marked 쉬는 중 by hand under waiting", () => {
    expect(chipOf(agentCard({ state: "done" }), () => "idle")).toBe("waiting");
  });
});

describe("countChips", () => {
  it("counts every session under its chip", () => {
    const counts = countChips([
      agentCard({ id: "a", state: "done" }),
      agentCard({ id: "b", state: "working" }),
      agentCard({ id: "c", state: "working" }),
      agentCard({ id: "d", state: "idle", agentType: "shell" }),
    ]);
    expect(counts).toEqual({ myTurn: 1, working: 2, paused: 0, waiting: 0, terminal: 1 });
  });
});

describe("matchesChips", () => {
  it("keeps every session when no chip is on", () => {
    expect(matchesChips(agentCard({ state: "idle" }), [])).toBe(true);
  });

  it("keeps only the sessions of the chips that are on", () => {
    expect(matchesChips(agentCard({ state: "working" }), ["myTurn", "working"])).toBe(true);
    expect(matchesChips(agentCard({ state: "idle" }), ["myTurn", "working"])).toBe(false);
  });
});
