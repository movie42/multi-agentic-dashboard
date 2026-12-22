import { describe, expect, it } from "vitest";
import { runnerSessionSchema } from "./schema";

const session = {
  id: "c1",
  cwd: "/repo",
  kind: "claude",
  status: "idle",
  prompted: true,
  startedAt: 1,
  updatedAt: 1,
  exitCode: null,
  orchestration: {
    conductor: {
      scope: { kind: "worktree", root: "/repo", paths: ["/repo"], projects: [] },
      worktreeRequest: null,
      knownProjects: [],
      projectRequest: null,
      bot: null,
      cardId: "card-7",
    },
    parentId: "sia",
    links: [],
  },
};

describe("runnerSessionSchema", () => {
  it("keeps the to-do card a bot opened a conductor for", () => {
    expect(runnerSessionSchema.parse(session).orchestration?.conductor?.cardId).toBe("card-7");
  });

  it("reads a conductor from an older daemon that sends no card", () => {
    const conductor = Object.fromEntries(Object.entries(session.orchestration.conductor).filter(([key]) => key !== "cardId"));
    const parsed = runnerSessionSchema.parse({ ...session, orchestration: { ...session.orchestration, conductor } });
    expect(parsed.orchestration?.conductor?.cardId).toBeUndefined();
  });

  it("keeps a worker handoff's state and the session a fresh one took over from", () => {
    const parsed = runnerSessionSchema.parse({ ...session, modelId: "claude-haiku-5-5", handoff: { phase: "failed", reason: "no-path-line" }, handedOverFrom: "old" });
    expect(parsed).toMatchObject({ modelId: "claude-haiku-5-5", handoff: { phase: "failed", reason: "no-path-line" }, handedOverFrom: "old" });
    expect(runnerSessionSchema.parse({ ...session, handoff: { phase: "handing-off" } }).handoff).toEqual({ phase: "handing-off" });
  });

  it("reads a session from an older daemon without handoff fields, and drops a handoff state it does not know", () => {
    expect(runnerSessionSchema.parse(session)).toMatchObject({ handoff: null, handedOverFrom: null });
    expect(runnerSessionSchema.parse({ ...session, handoff: { phase: "flying" } }).handoff).toBeNull();
  });
});
