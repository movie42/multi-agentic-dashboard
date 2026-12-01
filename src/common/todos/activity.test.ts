import { describe, expect, it } from "vitest";
import { recordActivity } from "./activity";
import { defaultBoard } from "./board";
import { applyTodoOp, type TodoOp } from "./ops";
import { TODO_ACTIVITY_LIMIT } from "./schema";
import type { TodoActor, TodoBoard } from "./types";

const SESSION = "0b8c1a7e-1234-4abc-8def-0123456789ab";

function step(board: TodoBoard, op: TodoOp, actor: TodoActor = "user", now = 5): TodoBoard {
  const next = applyTodoOp(board, op, { now, newId: () => "c1", actor }).board;
  return recordActivity(board, next, actor, now);
}

describe("recordActivity", () => {
  it("writes a move with the status names and who made it", () => {
    const board = step(defaultBoard(), { type: "card-create", title: "a" });
    const moved = step(board, { type: "card-move", cardId: "c1", statusId: "st-progress", source: "agent" }, "agent", 9);
    expect(moved.cards[0]?.activity).toEqual([{ at: 9, actor: "agent", text: "할일 → 진행 중", sessionId: null, url: null }]);
  });

  it("writes attached and detached sessions, on both cards when a session changes hands", () => {
    const first = step(defaultBoard(), { type: "card-create", title: "a", sessionIds: [SESSION] });
    const board = applyTodoOp(first, { type: "card-create", title: "b" }, { now: 6, newId: () => "c2" }).board;
    const next = step(board, { type: "session-attach", cardId: "c2", sessionId: SESSION }, "system", 7);
    const textOf = (id: string) => next.cards.find((card) => card.id === id)?.activity.map((line) => `${line.text}:${line.sessionId}`);
    expect(textOf("c1")).toEqual([`세션 붙임:${SESSION}`, `세션 뗌:${SESSION}`]);
    expect(textOf("c2")).toEqual([`세션 붙임:${SESSION}`]);
  });

  it("leaves the board untouched when nothing it records changed", () => {
    const board = step(defaultBoard(), { type: "card-create", title: "a" });
    const renamed = applyTodoOp(board, { type: "card-update", cardId: "c1", title: "b" }, { now: 6, newId: () => "x" }).board;
    expect(recordActivity(board, renamed, "user", 6)).toBe(renamed);
  });
});

describe("card-activity and card-now", () => {
  it("adds a line as the sender and keeps only the latest lines", () => {
    const board = Array.from({ length: TODO_ACTIVITY_LIMIT + 3 }, (_, index) => index).reduce(
      (current, index) => step(current, { type: "card-activity", cardId: "c1", text: `줄 ${index}`, url: "https://slack.com/x" }, "sia", index),
      step(defaultBoard(), { type: "card-create", title: "a" }),
    );
    const activity = board.cards[0]?.activity ?? [];
    expect(activity).toHaveLength(TODO_ACTIVITY_LIMIT);
    expect(activity.at(-1)).toEqual({ at: TODO_ACTIVITY_LIMIT + 2, actor: "sia", text: `줄 ${TODO_ACTIVITY_LIMIT + 2}`, sessionId: null, url: "https://slack.com/x" });
  });

  it("sets and clears what is happening now", () => {
    const board = step(defaultBoard(), { type: "card-create", title: "a" });
    const busy = step(board, { type: "card-now", cardId: "c1", text: " 테스트 돌리는 중 " }, "sia", 8);
    expect(busy.cards[0]?.nowLine).toEqual({ text: "테스트 돌리는 중", at: 8 });
    expect(step(busy, { type: "card-now", cardId: "c1", text: null }).cards[0]?.nowLine).toBeNull();
  });
});
