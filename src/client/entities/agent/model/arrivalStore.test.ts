import { beforeEach, describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { ARRIVAL_TTL_MS, expectArrival, settleArrivals, useArrivalStore } from "./arrivalStore";

const shell = (id: string, worktreePath = "/w/a") => agentCard({ id, worktreePath, agentType: "shell" });
const session = (id: string, worktreePath = "/w/a", parentId: string | null = null) => agentCard({ id, worktreePath, parentId });

describe("arrivalStore", () => {
  beforeEach(() => useArrivalStore.setState({ expected: [] }));

  it("hands back the terminal that shows up in that worktree after it was opened", () => {
    expectArrival("/w/a", "shell", [shell("old")], 0);
    expect(settleArrivals([shell("old"), session("s"), shell("elsewhere", "/w/b")], 1)).toEqual([]);
    expect(settleArrivals([shell("old"), shell("new")], 2)).toEqual(["new"]);
    expect(useArrivalStore.getState().expected).toHaveLength(0);
  });

  it("takes only a top-level session for a new session, never a worker or a terminal", () => {
    expectArrival("/w/a", "session", [], 0);
    expect(settleArrivals([shell("t"), session("worker", "/w/a", "lead")], 1)).toEqual([]);
    expect(settleArrivals([session("lead")], 2)).toEqual(["lead"]);
  });

  it("forgets what never showed up", () => {
    expectArrival("/w/a", "shell", [], 0);
    expect(settleArrivals([], ARRIVAL_TTL_MS + 1)).toEqual([]);
    expect(useArrivalStore.getState().expected).toHaveLength(0);
  });
});
