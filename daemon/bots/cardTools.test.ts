import { describe, expect, it } from "vitest";
import { withRo } from "../../src/common/todos/particle.ts";
import { callCardTool, oneLine } from "./cardTools.ts";
import { FakeTodos } from "./fakeTodos.ts";

const text = (result: { content: { text: string }[] }) => result.content[0]?.text ?? "";

describe("card tools", () => {
  it("picks 로 or 으로 by the last syllable", () => {
    expect(["구현", "버그", "리뷰 반영", "조사", "문서", "사람이 할 일"].map(withRo)).toEqual(["구현으로", "버그로", "리뷰 반영으로", "조사로", "문서로", "사람이 할 일로"]);
  });

  it("folds a multi-line text into one board line", () => {
    expect(oneLine("  첫 줄\n\n 둘째 줄 ")).toBe("첫 줄 둘째 줄");
  });

  it("proposes a card with its source link and reason, then classifies it as 시아", async () => {
    const todos = new FakeTodos();
    const proposed = await callCardTool("propose_card", { title: "환불 조건 변경 반영", reason: "#payments에서 환불 조건이 바뀐다는 글", url: "https://acme.slack.com/archives/C1/p1" }, todos);
    expect(text(proposed)).toBe("Proposed card card-1 in 들어온 것.");
    await callCardTool("classify_card", { card_id: "card-1", kind: "bug", worktree_path: "/repo/fix-refund" }, todos);
    const card = todos.board.cards[0];
    expect(card).toMatchObject({ kind: "bug", statusId: "st-inbox", origin: "slack", worktreePath: "/repo/fix-refund", links: [{ kind: "slack", url: "https://acme.slack.com/archives/C1/p1" }] });
    expect(card?.activity.map((line) => [line.actor, line.text, line.url])).toEqual([
      ["sia", "#payments에서 환불 조건이 바뀐다는 글", "https://acme.slack.com/archives/C1/p1"],
      ["sia", "버그로 분류, 워크트리 fix-refund 지정", null],
    ]);
  });

  it("refuses a post already on a card or one I deleted from the inbox", async () => {
    const todos = new FakeTodos();
    const url = "https://www.figma.com/design/abc/File?node-id=1-2";
    await callCardTool("propose_card", { title: "시안 변경", reason: "새 버전", url }, todos);
    expect(text(await callCardTool("propose_card", { title: "또", reason: "같은 글", url }, todos))).toContain("이미 카드에 있는 글");
    await todos.apply({ type: "card-delete", cardId: "card-1" }, "user");
    expect(text(await callCardTool("propose_card", { title: "또", reason: "같은 글", url }, todos))).toContain("이미 버린 제안");
  });

  it("keeps 시아 off the last status and reports the board's refusal", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "a" }, "user");
    expect(text(await callCardTool("move_card", { card_id: "card-1", status_id: "st-progress" }, todos))).toBe("Moved.");
    const refused = await callCardTool("move_card", { card_id: "card-1", status_id: "st-done" }, todos);
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain("끝 상태");
    const listed = JSON.parse(text(await callCardTool("list_cards", {}, todos)));
    expect(listed.statuses.find((status: { id: string }) => status.id === "st-review").next).toEqual(["st-progress"]);
    expect(listed.cards[0]).toMatchObject({ id: "card-1", status: "진행 중" });
  });

  it("moves a card straight to the last status when the person asked in this turn, and says so on its activity", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "a" }, "user");
    const moved = await callCardTool("move_card", { card_id: "card-1", status_id: "st-done", person_asked: true }, todos, true);
    expect(text(moved)).toBe("Moved.");
    const card = todos.board.cards[0];
    expect(card?.statusId).toBe("st-done");
    expect(card?.activity.map((line) => [line.actor, line.text])).toEqual([
      ["sia", "사람이 지시해서 옮김"],
      ["sia", "할일 → 끝"],
    ]);
  });

  it("refuses person_asked in a turn no person started, and keeps the rules in a person's turn without it", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "a" }, "user");
    const claimed = await callCardTool("move_card", { card_id: "card-1", status_id: "st-done", person_asked: true }, todos, false);
    expect(claimed.isError).toBe(true);
    expect(text(claimed)).toContain("person's message");
    const unasked = await callCardTool("move_card", { card_id: "card-1", status_id: "st-done" }, todos, true);
    expect(text(unasked)).toContain("끝 상태");
    expect(todos.board.cards[0]).toMatchObject({ statusId: "st-todo", activity: [] });
  });

  it("sets and clears the now line", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "a" }, "user");
    await callCardTool("set_card_now", { card_id: "card-1", text: "테스트\n돌리는 중" }, todos);
    expect(todos.board.cards[0]?.nowLine?.text).toBe("테스트 돌리는 중");
    await callCardTool("set_card_now", { card_id: "card-1", text: "" }, todos);
    expect(todos.board.cards[0]?.nowLine).toBeNull();
  });

  it("writes the 할 일 document's brief", async () => {
    const todos = new FakeTodos();
    expect(text(await callCardTool("set_brief", { text: "내 차례 1개예요." }, todos))).toBe("Set.");
    expect(todos.board.brief?.text).toBe("내 차례 1개예요.");
  });

  it("attaches a session the linking rules missed to a card", async () => {
    const todos = new FakeTodos();
    await callCardTool("propose_card", { title: "결제 화면", reason: "대화에서 나온 일" }, todos);
    const session = "0b8c1a7e-1234-4abc-8def-0123456789ab";
    expect(text(await callCardTool("attach_session", { card_id: "card-1", session_id: session }, todos))).toBe("Attached.");
    expect(todos.board.cards[0]?.sessionIds).toEqual([session]);
  });
});
