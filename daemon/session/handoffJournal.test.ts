import { describe, expect, it } from "vitest";
import { lineageOf, parseLineage } from "../../src/common/handoff/lineage.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import { Orchestration } from "../orchestration/Orchestration.ts";
import { parseHandoffJournal } from "./handoffJournal.ts";
import { WorkerHandoff } from "./WorkerHandoff.ts";

function session(id: string): RunnerSession {
  return {
    id,
    cwd: "/repo/wt",
    kind: "claude",
    status: "idle",
    interrupted: false,
    prompted: true,
    startedAt: 1,
    updatedAt: 1,
    exitCode: null,
    model: null,
    context: null,
    effort: null,
    permissionMode: null,
    conversationId: id,
    permission: null,
    orchestration: null,
  };
}

/** The daemon just restored these sessions and the saved lines between them. */
function restored(ids: string[]) {
  const sessions = new Map(ids.map((id) => [id, session(id)]));
  const closed: string[] = [];
  const lineage: Array<{ from: string; to: string }> = [];
  const orchestration = new Orchestration({ get: (id) => sessions.get(id) ?? null, send: () => {}, onChange: () => {} });
  orchestration.connect("old", "sia", "report");
  const handoff = new WorkerHandoff({
    orchestration,
    get: (id) => sessions.get(id) ?? null,
    launch: (_request: RunnerLaunchRequest) => session("unused"),
    close: (id) => {
      closed.push(id);
      return sessions.delete(id);
    },
    screen: async () => [],
    readFile: async () => null,
    recordLineage: (from, to) => lineage.push({ from, to }),
  });
  return { handoff, orchestration, closed, lineage };
}

describe("finishing or undoing a handoff after a daemon restart", () => {
  it("keeps the old session when the restart came before the fresh one opened", () => {
    const context = restored(["sia", "old"]);
    context.handoff.recover([]);
    expect(context.closed).toEqual([]);
    expect(context.handoff.stateOf("old")).toBeNull();
  });

  it("finishes the handoff when the fresh session was already open", () => {
    const context = restored(["sia", "old", "fresh"]);
    context.handoff.recover([{ old: "old", fresh: "fresh", phase: "launched" }]);
    expect(context.closed).toEqual(["old"]);
    expect(context.orchestration.links().map(({ from, to }) => `${from}>${to}`)).toEqual(["fresh>sia"]);
    expect(context.lineage).toEqual([{ from: "old", to: "fresh" }]);
  });

  it("undoes the handoff when the fresh session did not come back", () => {
    const context = restored(["sia", "old"]);
    context.handoff.recover([{ old: "old", fresh: "fresh", phase: "launched" }]);
    expect(context.closed).toEqual([]);
    expect(context.orchestration.links().map(({ from, to }) => `${from}>${to}`)).toEqual(["old>sia"]);
  });

  it("closes the old session when the lines had already moved", () => {
    const context = restored(["sia", "old", "fresh"]);
    context.handoff.recover([{ old: "old", fresh: "fresh", phase: "moved" }]);
    expect(context.closed).toEqual(["old"]);
  });

  it("reads only well-formed entries from the saved file", () => {
    expect(parseHandoffJournal({ entries: [{ old: "a", fresh: "b", phase: "launched" }, { old: "a" }, null] })).toEqual([{ old: "a", fresh: "b", phase: "launched" }]);
    expect(parseHandoffJournal("broken")).toEqual([]);
  });
});

describe("the link between an old conversation and the one it continued in", () => {
  it("names the previous and the next conversation of a session", () => {
    const links = parseLineage({ links: [{ from: "a", to: "b", at: 1 }, { from: "b", to: "c", at: 2 }, { from: 1 }] });
    expect(lineageOf(links, "b")).toEqual({ previous: "a", next: "c" });
    expect(lineageOf(links, "a")).toEqual({ previous: null, next: "b" });
    expect(lineageOf(links, "z")).toEqual({ previous: null, next: null });
  });
});
