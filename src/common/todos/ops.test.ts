import { describe, expect, it } from "vitest";
import { defaultBoard } from "./board";
import { siaTemplate } from "../bots/types";
import { botForCard } from "../bots/pick";
import { applyTodoOp, todoOpSchema, type TodoOp } from "./ops";
import type { TodoBoard } from "./types";

const SESSION = "0b8c1a7e-1234-4abc-8def-0123456789ab";

function run(board: TodoBoard, ...ops: TodoOp[]) {
  let n = 0;
  return ops.reduce((acc, op) => applyTodoOp(acc, op, { now: 10, newId: () => `id-${++n}` }).board, board);
}

describe("todoOpSchema", () => {
  it.each([
    [{ type: "card-create", title: "할 일" }, true],
    [{ type: "card-create", title: "  " }, false],
    [{ type: "card-update", cardId: "c", worktreePath: "relative" }, false],
    [{ type: "session-attach", cardId: "c", sessionId: "nope" }, false],
    [{ type: "status-create", name: "막힘", description: "다른 일을 기다릴 때" }, true],
    [{ type: "status-create", name: "막힘", description: "두\n줄" }, false],
    [{ type: "card-move", cardId: "c", statusId: "s", source: "agent" }, true],
    [{ type: "card-move", cardId: "c", statusId: "s", source: "auto" }, false],
    [{ type: "card-update", cardId: "c", dueDate: "2026-11-25" }, true],
    [{ type: "card-update", cardId: "c", dueDate: null }, true],
    [{ type: "card-update", cardId: "c", dueDate: "11/25" }, false],
    [{ type: "card-update", cardId: "c", dueDate: "2026-02-31" }, false],
    [{ type: "card-update", cardId: "c", dueDate: "2026-13-01" }, false],
    [{ type: "card-update", cardId: "c", startDate: "2026-11-23" }, true],
    [{ type: "card-update", cardId: "c", startDate: "2026-02-31" }, false],
    [{ type: "card-create", title: "a", startDate: "2026-11-23", dueDate: "2026-11-25" }, true],
    [{ type: "cards-carry-over", cardIds: ["a"] }, true],
    [{ type: "settings-update", weekStartsOn: 3 }, true],
    [{ type: "settings-update", weekStartsOn: 7 }, false],
    [{ type: "status-update", statusId: "s", color: "teal" }, true],
    [{ type: "status-update", statusId: "s", color: "pink" }, false],
    [{ type: "card-update", cardId: "c", assignee: "sia" }, true],
    [{ type: "card-update", cardId: "c", assignee: "compose-front" }, true],
    [{ type: "card-update", cardId: "c", assignee: "Not An Id" }, false],
  ])("%j → %s", (value, ok) => {
    expect(todoOpSchema.safeParse(value).success).toBe(ok);
  });
});

describe("applyTodoOp", () => {
  it("keeps the brief sia writes, with when she wrote it, and clears it", () => {
    const written = run(defaultBoard(), { type: "brief-set", text: "내 차례 2개예요.\n진행 중 3개는 알아서 할게요." });
    expect(written.brief).toEqual({ text: "내 차례 2개예요.\n진행 중 3개는 알아서 할게요.", at: 10 });
    expect(run(written, { type: "brief-set", text: null }).brief).toBeNull();
  });

  it("recolours a status and gives a new status blue", () => {
    const board = run(defaultBoard(), { type: "status-update", statusId: "st-todo", color: "yellow" }, { type: "status-create", name: "막힘" });
    expect(board.statuses.find((status) => status.id === "st-todo")?.color).toBe("yellow");
    expect(board.statuses.find((status) => status.id === "id-1")?.color).toBe("blue");
  });

  it("creates a card on the first status and returns its id", () => {
    const result = applyTodoOp(defaultBoard(), { type: "card-create", title: " 로그인 " }, { now: 1, newId: () => "c1" });
    expect(result.createdId).toBe("c1");
    expect(result.board.cards[0]).toMatchObject({ id: "c1", title: "로그인", statusId: "st-todo" });
  });

  it("parses jira urls into key chips and refuses anything else", () => {
    const board = run(defaultBoard(), { type: "card-create", title: "a" });
    const next = run(board, { type: "card-update", cardId: "id-1", jiraUrls: ["https://x.atlassian.net/browse/APP-1", ""] });
    expect(next.cards[0]?.jira).toEqual([{ key: "APP-1", url: "https://x.atlassian.net/browse/APP-1" }]);
    expect(() => run(board, { type: "card-update", cardId: "id-1", jiraUrls: ["https://example.com"] })).toThrow("지라");
  });

  it("keeps a session on one card only", () => {
    const board = run(
      defaultBoard(),
      { type: "card-create", title: "a" },
      { type: "card-create", title: "b" },
    );
    const attached = run(board, { type: "session-attach", cardId: "id-1", sessionId: SESSION });
    const moved = run(attached, { type: "session-attach", cardId: "id-2", sessionId: SESSION });
    expect(moved.cards.map((card) => card.sessionIds)).toEqual([[], [SESSION]]);
  });

  it("records a pending launch only for a card with a worktree", () => {
    const board = run(defaultBoard(), { type: "card-create", title: "a" });
    expect(() => run(board, { type: "card-launch", cardId: "id-1" })).toThrow("워크트리");
    const next = run(board, { type: "card-update", cardId: "id-1", worktreePath: "/w" }, { type: "card-launch", cardId: "id-1" });
    expect(next.cards[0]?.pendingLaunch).toEqual({ worktreePath: "/w", at: 10 });
  });

  it("sets and clears a card's deadline", () => {
    const board = run(defaultBoard(), { type: "card-create", title: "a", dueDate: "2026-11-27" });
    expect(board.cards[0]?.dueDate).toBe("2026-11-27");
    expect(run(board, { type: "card-update", cardId: "id-1", dueDate: null }).cards[0]?.dueDate).toBeNull();
  });

  it("sets a start day and refuses one later than the deadline", () => {
    const board = run(defaultBoard(), { type: "card-create", title: "a", startDate: "2026-11-23", dueDate: "2026-11-27" });
    expect(board.cards[0]).toMatchObject({ startDate: "2026-11-23", dueDate: "2026-11-27" });
    expect(() => run(board, { type: "card-update", cardId: "id-1", dueDate: "2026-11-22" })).toThrow("시작일");
    expect(() => run(board, { type: "card-update", cardId: "id-1", startDate: "2026-11-28" })).toThrow("시작일");
    const moved = run(board, { type: "card-update", cardId: "id-1", startDate: "2026-11-30", dueDate: "2026-12-04" });
    expect(moved.cards[0]).toMatchObject({ startDate: "2026-11-30", dueDate: "2026-12-04" });
    expect(run(board, { type: "card-update", cardId: "id-1", startDate: null, dueDate: null }).cards[0]).toMatchObject({ startDate: null, dueDate: null });
  });

  it("changes the weekday sprints start on", () => {
    expect(run(defaultBoard(), { type: "settings-update", weekStartsOn: 3 }).settings.weekStartsOn).toBe(3);
  });

  it("carries open cards from earlier sprints into this one and leaves the rest", () => {
    // now = 2026-11-25 (Wed) local; sprints start on Monday 11/23.
    const now = new Date(2026, 10, 25, 12).getTime();
    let n = 0;
    const ops: TodoOp[] = [
      { type: "card-create", title: "지난 주 금요일", dueDate: "2026-11-20" },
      { type: "card-create", title: "지난 주 끝난 일", dueDate: "2026-11-20", statusId: "st-done" },
      { type: "card-create", title: "이번 주 월요일", dueDate: "2026-11-23" },
      { type: "card-create", title: "백로그" },
      { type: "cards-carry-over" },
    ];
    const board = ops.reduce((acc, op) => applyTodoOp(acc, op, { now, newId: () => `id-${++n}` }).board, defaultBoard());
    expect(board.cards.map((card) => card.dueDate)).toEqual(["2026-11-27", "2026-11-20", "2026-11-23", null]);
  });

  it("carries over only the cards it names when a list is given", () => {
    const now = new Date(2026, 10, 25, 12).getTime();
    let n = 0;
    const ops: TodoOp[] = [
      { type: "card-create", title: "A 프로젝트", dueDate: "2026-11-20" },
      { type: "card-create", title: "B 프로젝트", dueDate: "2026-11-20" },
      { type: "cards-carry-over", cardIds: ["id-1"] },
    ];
    const board = ops.reduce((acc, op) => applyTodoOp(acc, op, { now, newId: () => `id-${++n}` }).board, defaultBoard());
    expect(board.cards.map((card) => card.dueDate)).toEqual(["2026-11-27", "2026-11-20"]);
  });

  it("moves the start day along with the deadline when carrying a card over", () => {
    const now = new Date(2026, 10, 25, 12).getTime();
    let n = 0;
    const ops: TodoOp[] = [
      { type: "card-create", title: "기간 있는 일", startDate: "2026-11-18", dueDate: "2026-11-20" },
      { type: "cards-carry-over" },
    ];
    const board = ops.reduce((acc, op) => applyTodoOp(acc, op, { now, newId: () => `id-${++n}` }).board, defaultBoard());
    expect(board.cards[0]).toMatchObject({ startDate: "2026-11-25", dueDate: "2026-11-27" });
  });
});

describe("card-propose", () => {
  it("creates the inbox right after the first status and column, once", () => {
    const board = run(
      defaultBoard(),
      { type: "card-propose", title: "a", reason: "Slack 글", url: "https://x.slack.com/archives/C/p1" },
      { type: "card-propose", title: "b", reason: "Notion 글", url: "https://www.notion.so/page-1" },
    );
    expect(board.statuses.map((status) => status.id)).toEqual(["st-todo", "st-inbox", "st-progress", "st-review", "st-done"]);
    expect(board.columns[1]?.statusIds).toEqual(["st-inbox"]);
    expect(board.cards.map((card) => [card.statusId, card.origin])).toEqual([
      ["st-inbox", "slack"],
      ["st-inbox", "notion"],
    ]);
  });
});

describe("noteStatusChanges", () => {
  it("writes a line when a card's issue changed status, and only remembers a first sighting", async () => {
    const { noteStatusChanges } = await import("./jiraImport");
    const board = run(defaultBoard(), { type: "card-create", title: "a" }, { type: "card-update", cardId: "id-1", jiraUrls: ["https://x.atlassian.net/browse/AB-1"] });
    const first = noteStatusChanges(board, [{ key: "AB-1", status: "진행 중" }], 5);
    expect(first.cards[0]?.activity).toEqual([]);
    const second = noteStatusChanges(first, [{ key: "AB-1", status: "In Review" }], 6);
    expect(second.cards[0]?.activity).toEqual([{ at: 6, actor: "system", text: "AB-1 Jira 상태가 In Review로 바뀜", sessionId: null, url: "https://x.atlassian.net/browse/AB-1" }]);
    expect(second.sync.jiraStatusSeen).toEqual({ "AB-1": "In Review" });
  });
});

describe("botForCard", () => {
  const sia = siaTemplate(0);
  const compose = { ...siaTemplate(0), id: "compose", name: "컴포즈", scopeProjects: ["/code/compose"] };
  const bots = [sia, compose];

  it("gives a card to the sia named as its assignee", () => {
    expect(botForCard(bots, { assignee: "compose" })).toEqual({ ok: true, bot: compose });
  });

  it("refuses an assignee sia that does not exist", () => {
    expect(botForCard(bots, { assignee: "ghost" })).toEqual({ ok: false, error: "담당 시아 ghost를 찾지 못했어요" });
  });

  it("asks the person to pick a sia when the card names none, even when a sia's scope holds it", () => {
    expect(botForCard(bots, { assignee: null })).toEqual({ ok: false, error: "맡을 시아를 골라 주세요" });
    expect(botForCard(bots, { assignee: "me" })).toEqual({ ok: false, error: "맡을 시아를 골라 주세요" });
  });
});
