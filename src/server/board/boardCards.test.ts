import { describe, expect, it } from "vitest";
import { buildAgentCard, buildWorktreeSummary, isDormant, stateOf, worktreeName, worktreeOfCwd } from "./boardCards";
import { boardWorktree, runnerSession } from "./boardFixtures";

const flow = { current: [], other: [] };
const info = { pullRequest: { kind: "none" } as const, jira: { kind: "not-applicable" } as const };

describe("stateOf", () => {
  it("maps the daemon's status to the board's states", () => {
    expect(stateOf(runnerSession({ status: "working" }))).toBe("working");
    expect(stateOf(runnerSession({ status: "waiting" }))).toBe("blocked");
  });

  it("calls an idle session done only after it has been given a prompt", () => {
    expect(stateOf(runnerSession({ status: "idle", prompted: true }))).toBe("done");
    expect(stateOf(runnerSession({ status: "idle", prompted: false }))).toBe("idle");
  });
});

describe("worktreeName", () => {
  it("prefers the name the user gave, then the branch, then the folder name", () => {
    expect(worktreeName(boardWorktree({ meta: { displayName: "My work" } }))).toBe("My work");
    expect(worktreeName(boardWorktree())).toBe("feat/x");
    expect(worktreeName(boardWorktree({ branch: null, path: "/a/notes" }))).toBe("notes");
  });
});

describe("worktreeOfCwd", () => {
  const worktrees = [{ path: "/w" }, { path: "/w/nested" }, { path: "/w2" }];

  it("finds the worktree a session's folder is in, the deepest when they nest", () => {
    expect(worktreeOfCwd("/w", worktrees)?.path).toBe("/w");
    expect(worktreeOfCwd("/w/src/app", worktrees)?.path).toBe("/w");
    expect(worktreeOfCwd("/w/nested/src", worktrees)?.path).toBe("/w/nested");
  });

  it("does not match a sibling folder that only shares a prefix", () => {
    expect(worktreeOfCwd("/w3", worktrees)).toBeNull();
    expect(worktreeOfCwd("/w2x/src", worktrees)).toBeNull();
  });
});

describe("buildWorktreeSummary", () => {
  it("uses the path as the id and keeps a parent only while that worktree is still listed", () => {
    const worktree = boardWorktree({ path: "/w-child", meta: { parentPath: "/w" } });
    const base = { worktree, flow, ...info, lastActivityAt: 5 };
    expect(buildWorktreeSummary({ ...base, livePaths: new Set(["/w", "/w-child"]) })).toMatchObject({
      worktreeId: "/w-child",
      repo: "repo",
      name: "feat/x",
      parentWorktreeId: "/w",
      lastActivityAt: 5,
    });
    expect(buildWorktreeSummary({ ...base, livePaths: new Set(["/w-child"]) }).parentWorktreeId).toBeNull();
  });
});

describe("buildAgentCard", () => {
  const finished = (session: Parameters<typeof runnerSession>[0], lastReplyAt?: number | null) =>
    buildAgentCard({ session: runnerSession(session), worktree: boardWorktree(), prompt: null, lastMessage: null, lastReplyAt, sessionRef: null, bookmarks: new Map(), artifacts: [], subagents: [], now: 30 }).finishedAt;

  it("finishes at the last reply, which a daemon restart does not move the way it moves the session's own time", () => {
    expect(finished({ status: "idle", updatedAt: 900 }, 100)).toBe(100);
    expect(finished({ status: "idle", updatedAt: 900 })).toBe(900);
  });

  it("has no finish time while it works, waits for an answer, was never prompted, or its conversation holds no reply", () => {
    expect(finished({ status: "working" }, 100)).toBeNull();
    expect(finished({ status: "waiting" }, 100)).toBeNull();
    expect(finished({ status: "idle", prompted: false })).toBeNull();
    expect(finished({ status: "idle", updatedAt: 900 }, null)).toBeNull();
  });

  it("points the card's terminal at the daemon session and attaches the bookmark", () => {
    const bookmark = { name: "keep", memo: "", createdAt: "", lastOpenedAt: null };
    const card = buildAgentCard({
      session: runnerSession({ id: "abc", status: "idle" }),
      worktree: boardWorktree(),
      prompt: "do it",
      lastMessage: "done",
      sessionRef: { id: "abc", title: "Title", titleSource: "ai", bookmark: null },
      bookmarks: new Map([["abc", bookmark]]),
      artifacts: [],
      subagents: [],
      now: 30,
    });
    expect(card).toMatchObject({
      id: "abc",
      terminalHandle: "abc",
      agentType: "claude",
      state: "done",
      prompt: "do it",
      lastMessage: "done",
      worktreeId: "/w",
      session: { id: "abc", title: "Title", bookmark },
    });
  });
});

describe("buildAgentCard terminal title", () => {
  const base = { worktree: boardWorktree(), prompt: null, lastMessage: null, sessionRef: null, bookmarks: new Map(), artifacts: [], subagents: [], now: 30 };

  it("names a terminal by the name a person gave it, then by the work it was opened for", () => {
    const shell = runnerSession({ id: "t", kind: "shell", title: "COMP-763 매장 관리" });
    expect(buildAgentCard({ ...base, session: shell }).title).toBe("COMP-763 매장 관리");
    expect(buildAgentCard({ ...base, session: shell, alias: "내 로그" }).title).toBe("내 로그");
    expect(buildAgentCard({ ...base, session: runnerSession({ id: "t", kind: "shell" }) }).title).toBeNull();
  });

  it("names a Claude session by the name a person gave it before its first message, until it gets a title of its own", () => {
    const claude = runnerSession({ id: "c", kind: "claude" });
    expect(buildAgentCard({ ...base, session: claude, alias: "결제" }).title).toBe("결제");
    const named = { id: "c", title: "직접 지은 이름", titleSource: "custom" as const, bookmark: null };
    expect(buildAgentCard({ ...base, session: claude, alias: "결제", sessionRef: named }).title).toBeNull();
  });
});

describe("isDormant", () => {
  const hours = (n: number) => n * 60 * 60 * 1000;

  it("puts a finished or interrupted session to sleep after two hours untouched", () => {
    expect(isDormant(runnerSession({ status: "idle", updatedAt: 0 }), hours(2) + 1)).toBe(true);
    expect(isDormant(runnerSession({ status: "idle", interrupted: true, updatedAt: 0 }), hours(2) + 1)).toBe(true);
    expect(isDormant(runnerSession({ status: "idle", updatedAt: 0 }), hours(2))).toBe(false);
  });

  it("never puts a working or blocked session to sleep", () => {
    expect(isDormant(runnerSession({ status: "working", updatedAt: 0 }), hours(9))).toBe(false);
    expect(isDormant(runnerSession({ status: "waiting", updatedAt: 0 }), hours(9))).toBe(false);
  });
});
