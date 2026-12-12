import { describe, expect, it } from "vitest";
import { defaultBoard } from "@/common/todos/board";
import type { TodoBoard, TodoCard } from "@/common/todos/types";
import { agentCard, flowTask, todoCard, worktreeSummary } from "../../../../../test/fixtures";
import { buildWorkLog, type WorkLogInput } from "./workLog";

const HOUR = 60 * 60 * 1000;
const NOW = 100 * HOUR;

function boardOf(...cards: TodoCard[]): TodoBoard {
  return { ...defaultBoard(), cards };
}

function input(overrides: Partial<WorkLogInput>): WorkLogInput {
  return { todos: boardOf(), agents: [], worktrees: [], now: NOW, restOf: () => null, ...overrides };
}

const session = (id: string, state: "working" | "waiting" | "idle" = "idle") =>
  agentCard({ id: `pane-${id}`, state, session: { id, title: `세션 ${id}`, titleSource: "ai", bookmark: null } });

describe("buildWorkLog", () => {
  it("puts a to-do whose session waits on me in 내 차례, ahead of the others", () => {
    const log = buildWorkLog(
      input({
        todos: boardOf(todoCard({ id: "a", title: "결제 화면", sessionIds: ["s1"] }), todoCard({ id: "b", title: "토큰 버그", sessionIds: ["s2"] })),
        agents: [session("s1", "waiting"), session("s2", "working")],
      }),
    );
    expect(log.map((group) => [group.key, group.entries.map((entry) => entry.title)])).toEqual([
      ["mine", ["결제 화면"]],
      ["working", ["토큰 버그"]],
    ]);
  });

  it("leaves out a group with nothing in it", () => {
    const log = buildWorkLog(input({ todos: boardOf(todoCard({ title: "로그인 문구" })) }));
    expect(log.map((group) => group.key)).toEqual(["open"]);
  });

  it("lists every session a to-do ever had, ended ones included", () => {
    const log = buildWorkLog(input({ todos: boardOf(todoCard({ sessionIds: ["old", "s1"] })), agents: [session("s1", "working")] }));
    const links = log[0]?.entries[0]?.links.filter((link) => link.kind === "session");
    expect(links?.map((link) => (link.kind === "session" ? [link.sessionId, link.state] : null))).toEqual([
      ["old", "ended"],
      ["s1", "working"],
    ]);
  });

  it("gathers Jira, Figma, Notion, the PR and flow pages of a to-do as links, each once", () => {
    const card = todoCard({
      worktreePath: "/tmp/wt",
      sessionIds: ["s1"],
      jira: [{ key: "AB-1", url: "https://jira.example/browse/AB-1" }],
      links: [{ kind: "figma", url: "https://www.figma.com/design/x" }],
    });
    const agent = {
      ...session("s1"),
      artifacts: [
        { target: "https://www.figma.com/design/x", label: "Figma", kind: "figma" as const },
        { target: "https://www.notion.so/prd", label: "Notion", kind: "notion" as const },
        { target: "/tmp/wt/src/a.ts", label: "a.ts", kind: "file" as const },
      ],
    };
    const worktree = worktreeSummary({
      path: "/tmp/wt",
      pullRequest: { kind: "found", number: 41, state: "OPEN", isDraft: false, url: "https://github.com/o/r/pull/41" },
      flowTasks: [flowTask({ title: "결제 실패", pageIndex: "/tmp/wt/docs/pay/fail/index.html" })],
    });
    const log = buildWorkLog(input({ todos: boardOf(card), agents: [agent], worktrees: [worktree] }));
    const links = log[0]?.entries[0]?.links.filter((link) => link.kind !== "session");
    expect(links?.map((link) => link.kind)).toEqual(["jira", "figma", "pr", "flow", "notion"]);
  });

  it("keeps a finished to-do in 오늘 끝남 for a day, then drops it", () => {
    const log = buildWorkLog(
      input({
        todos: boardOf(todoCard({ id: "new", title: "방금 끝남", doneAt: NOW - HOUR }), todoCard({ id: "old", title: "어제 끝남", doneAt: NOW - 25 * HOUR })),
      }),
    );
    expect(log.map((group) => [group.key, group.entries.map((entry) => entry.title)])).toEqual([["doneToday", ["방금 끝남"]]]);
  });

  it("writes an open PR no to-do covers as its own line", () => {
    const worktree = worktreeSummary({
      path: "/tmp/other",
      branch: "feat/side",
      pullRequest: { kind: "found", number: 7, state: "OPEN", isDraft: true, url: "https://github.com/o/r/pull/7" },
    });
    const log = buildWorkLog(input({ worktrees: [worktree] }));
    expect(log).toEqual([{ key: "open", entries: [expect.objectContaining({ kind: "pr", title: "feat/side" })] }]);
  });

  it("writes a session no to-do holds as its own line in the group of its state", () => {
    const log = buildWorkLog(input({ agents: [session("loose", "waiting")] }));
    expect(log).toEqual([{ key: "mine", entries: [expect.objectContaining({ kind: "session", title: "세션 loose" })] }]);
  });

  it("keeps the session of a hidden or long-finished to-do out of the loose lines", () => {
    const log = buildWorkLog(
      input({
        todos: boardOf(
          todoCard({ id: "hidden", title: "숨김", hidden: true, sessionIds: ["a"] }),
          todoCard({ id: "old", title: "어제 끝남", doneAt: NOW - 25 * HOUR, sessionIds: ["b"] }),
        ),
        agents: [session("a", "waiting"), session("b", "working")],
      }),
    );
    expect(log).toEqual([]);
  });
});
