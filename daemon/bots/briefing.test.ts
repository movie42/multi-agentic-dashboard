import { describe, expect, it } from "vitest";
import { defaultBoard } from "../../src/common/todos/board";
import { applyTodoOp, type TodoOp } from "../../src/common/todos/ops";
import type { TodoBoard } from "../../src/common/todos/types";
import { addDigest, wrapupMarkdown } from "./briefing.ts";
import { emptyDay } from "../../src/common/bots/types.ts";

const NOW = new Date(2026, 11, 1, 17).getTime();
const SESSION = "0b8c1a7e-1234-4abc-8def-0123456789ab";

function board(): TodoBoard {
  const ops: Array<[TodoOp, string, "user" | "sia"]> = [
    [{ type: "card-create", title: "끝낸 일", sessionIds: [SESSION] }, "c1", "user"],
    [{ type: "card-move", cardId: "c1", statusId: "st-done" }, "x", "user"],
    [{ type: "card-create", title: "손으로 끝낸 일", statusId: "st-done" }, "c2", "user"],
    [{ type: "card-create", title: "하는 중", statusId: "st-progress" }, "c3", "user"],
    [{ type: "card-now", cardId: "c3", text: "테스트 돌리는 중" }, "x", "sia"],
    [{ type: "card-activity", cardId: "c3", text: "버그로 분류" }, "x", "sia"],
    [{ type: "card-suggest-done", cardId: "c3" }, "x", "user"],
  ];
  return ops.reduce((current, [op, id, actor]) => applyTodoOp(current, op, { now: NOW - 1000, newId: () => id, actor }).board, defaultBoard());
}

describe("wrap-up", () => {
  it("lists today's finished and ongoing cards and my carried turns, leaving hand-done work out", () => {
    const markdown = wrapupMarkdown(board(), NOW, () => false);
    expect(markdown).toBe(
      ["### 오늘 끝난 것", "- 끝낸 일", "", "### 진행 중", "- 하는 중 — 테스트 돌리는 중", "", "### 내일로 넘어간 내 차례", "- 하는 중 — 끝으로 옮기기"].join("\n"),
    );
  });

  it("gathers a project's digest lines through the day", () => {
    const day = addDigest(addDigest(emptyDay("2026-12-01"), "/p/shop", "- 첫 글", 1), "/p/shop", "- 둘째 글", 2);
    expect(day.digests).toEqual([{ project: "/p/shop", markdown: "- 첫 글\n- 둘째 글", at: 2 }]);
  });
});
