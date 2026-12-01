import { describe, expect, it } from "vitest";
import { defaultBoard } from "../../src/common/todos/board";
import { applyTodoOp } from "../../src/common/todos/ops";
import { answerLead, CardFacts } from "./cardFacts.ts";
import { FakeTodos } from "./fakeTodos.ts";

const WORKER = "0b8c1a7e-1234-4abc-8def-0123456789ab";
const MINE = "0b8c1a7e-1234-4abc-8def-0123456789ac";

function setup() {
  const board = applyTodoOp(defaultBoard(), { type: "card-create", title: "환불", sessionIds: [WORKER, MINE] }, { now: 1, newId: () => "c1" }).board;
  const todos = new FakeTodos(board);
  const clock = { now: 0 };
  const facts = new CardFacts({ todos, isBotWorker: (id) => id === WORKER, now: () => clock.now });
  const lines = () => todos.board.cards[0]?.activity.map((line) => `${line.actor}:${line.text}`);
  return { facts, clock, lines };
}

describe("CardFacts", () => {
  it("takes the first real line of an answer as its lead", () => {
    expect(answerLead("\n## 결과\n재현 테스트를 추가했어요")).toBe("결과");
    expect(answerLead(null)).toBeNull();
  });

  it("writes a bot worker's finished turn and permission wait on its card, as the app", async () => {
    const { facts, clock, lines } = setup();
    await facts.turnEnded(WORKER, "재현 테스트를 추가했어요.\n자세한 내용…");
    await facts.permissionAsked(WORKER, "Bash");
    clock.now = 14 * 60 * 1000;
    await facts.permissionSettled(WORKER, "allow");
    expect(lines()).toEqual(["system:일꾼이 한 차례를 끝냄 — 재현 테스트를 추가했어요.", "system:Bash 권한을 기다림", "system:Bash 권한을 14분 기다림 → 허용"]);
  });

  it("leaves a person's own session off the card", async () => {
    const { facts, lines } = setup();
    await facts.turnEnded(MINE, "끝");
    await facts.permissionAsked(MINE, "Bash");
    await facts.permissionSettled(MINE, "deny");
    expect(lines()).toEqual([]);
  });
});
