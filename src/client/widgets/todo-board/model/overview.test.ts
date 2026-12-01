import { describe, expect, it } from "vitest";
import { defaultBoard } from "@/common/todos/board";
import { applyTodoOp, type TodoOp } from "@/common/todos/ops";
import type { TodoBoard } from "@/common/todos/types";
import { agentCard } from "../../../../../test/fixtures";
import { STALE_MS } from "./motion";
import { overviewRows } from "./overview";
import { sessionLookup } from "./sessions";

const NOW = 10 * STALE_MS;
const ids = {
  waiting: "0b8c1a7e-0000-4abc-8def-000000000001",
  working: "0b8c1a7e-0000-4abc-8def-000000000002",
  stale: "0b8c1a7e-0000-4abc-8def-000000000003",
};

function build(): TodoBoard {
  const ops: Array<[TodoOp, string]> = [
    [{ type: "card-create", title: "작업 중", statusId: "st-progress", sessionIds: [ids.working] }, "c-working"],
    [{ type: "card-create", title: "오래됨", statusId: "st-review", sessionIds: [ids.stale] }, "c-stale"],
    [{ type: "card-create", title: "나를 기다림", statusId: "st-progress", sessionIds: [ids.waiting] }, "c-waiting"],
    [{ type: "card-create", title: "처음", statusId: "st-todo" }, "c-first"],
    [{ type: "card-create", title: "끝", statusId: "st-done" }, "c-last"],
  ];
  return ops.reduce((board, [op, id]) => applyTodoOp(board, op, { now: NOW, newId: () => id }).board, defaultBoard());
}

describe("overviewRows", () => {
  it("puts cards waiting on me first, then stale ones, and leaves out the first and last status", () => {
    const old = NOW - STALE_MS - 1;
    const agents = [
      agentCard({ id: "a1", state: "waiting", stateSince: NOW, updatedAt: NOW, session: { id: ids.waiting, title: "w", titleSource: "custom", bookmark: null } }),
      agentCard({ id: "a2", state: "working", stateSince: NOW, updatedAt: NOW, session: { id: ids.working, title: "k", titleSource: "custom", bookmark: null } }),
      agentCard({ id: "a3", state: "idle", stateSince: old, updatedAt: old, session: { id: ids.stale, title: "s", titleSource: "custom", bookmark: null } }),
    ];
    const rows = overviewRows(build(), build().cards, sessionLookup(agents, []), NOW);
    expect(rows.map((row) => [row.card.id, row.motion, row.asks])).toEqual([
      ["c-waiting", "mine", ["question"]],
      ["c-stale", "stale", []],
      ["c-working", "working", []],
    ]);
  });

  it("asks me to move a card to the end when an agent suggested it, and shows the latest change", () => {
    const board = applyTodoOp(build(), { type: "card-suggest-done", cardId: "c-working" }, { now: NOW, newId: () => "x" }).board;
    const withNow = applyTodoOp(board, { type: "card-now", cardId: "c-working", text: "PR 열림" }, { now: NOW + 5, newId: () => "x" }).board;
    const row = overviewRows(withNow, withNow.cards, sessionLookup([], []), NOW).find((each) => each.card.id === "c-working");
    expect(row?.asks).toEqual(["done"]);
    expect(row?.lastChange).toEqual({ text: "PR 열림", at: NOW + 5 });
  });
});
