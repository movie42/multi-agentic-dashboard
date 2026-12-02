import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { defaultBoard, NEW_CARD_FIELDS } from "@/common/todos/board";
import type { TodoCard } from "@/common/todos/types";
import { cardLabel, cardsOfAgent } from "./cardsBySession";

function card(overrides: Partial<TodoCard>): TodoCard {
  return {
    id: "c1",
    title: "c1",
    memo: "",
    statusId: "st-todo",
    jira: [],
    links: [],
    sessionIds: [],
    ignoredSessionIds: [],
    repo: null,
    worktreePath: null,
    hidden: false,
    agentMovedAt: null,
    doneSuggestedAt: null,
    pendingLaunch: null,
    doneAt: null,
    archivedAt: null,
    origin: null,
    dueDate: null,
    startDate: null,
    jiraParent: null,
    jiraParentChecked: false,
    ...NEW_CARD_FIELDS,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const scope = { kind: "worktree" as const, root: "/w", paths: ["/w"], projects: [] };

describe("cardsOfAgent", () => {
  it("finds a session's cards by its runner id or its conversation id, and a conductor's by the card it was opened for", () => {
    const refund = card({ id: "refund", sessionIds: ["runner-1"] });
    const login = card({ id: "login", sessionIds: ["talk-2"] });
    const coupon = card({ id: "coupon" });
    const cardsOf = cardsOfAgent([refund, login, coupon]);
    expect(cardsOf(agentCard({ id: "runner-1" })).map((each) => each.id)).toEqual(["refund"]);
    expect(cardsOf(agentCard({ id: "runner-2", session: { id: "talk-2", title: null, titleSource: "none", bookmark: null } })).map((each) => each.id)).toEqual(["login"]);
    const conductor = agentCard({
      id: "c",
      orchestration: { conductor: { scope, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null, cardId: "coupon" }, parentId: null, links: [] },
    });
    expect(cardsOf(conductor).map((each) => each.id)).toEqual(["coupon"]);
    expect(cardsOf(agentCard({ id: "nobody" }))).toEqual([]);
  });

  it("leaves out archived and hidden cards", () => {
    const cardsOf = cardsOfAgent([card({ id: "old", sessionIds: ["s"], archivedAt: 1 }), card({ id: "away", sessionIds: ["s"], hidden: true })]);
    expect(cardsOf(agentCard({ id: "s" }))).toEqual([]);
  });

  it("names a card by its first Jira key, or its title, with its status name", () => {
    const statuses = defaultBoard().statuses;
    const status = statuses[0]!;
    expect(cardLabel(card({ jira: [{ key: "APP-512", url: "u" }], statusId: status.id }), statuses)).toEqual({ key: "APP-512", status: status.name });
    expect(cardLabel(card({ title: "시아 캔버스 개편", statusId: "gone" }), statuses)).toEqual({ key: "시아 캔버스 개편", status: null });
  });
});
