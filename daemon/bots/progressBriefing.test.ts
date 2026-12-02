import { describe, expect, it } from "vitest";
import { defaultBoard } from "../../src/common/todos/board";
import { applyTodoOp, type TodoOp } from "../../src/common/todos/ops";
import type { TodoBoard } from "../../src/common/todos/types";
import type { RunnerSession } from "../../src/common/runner/types.ts";
import { gatherProgress, progressMarkdown, type CardProgress, type ProgressPorts } from "./progressBriefing.ts";

const S1 = "0b8c1a7e-1234-4abc-8def-000000000001";
const S2 = "0b8c1a7e-1234-4abc-8def-000000000002";
const S3 = "0b8c1a7e-1234-4abc-8def-000000000003";

function board(): TodoBoard {
  const ops: Array<[TodoOp, string]> = [
    [{ type: "card-create", title: "결제 화면", sessionIds: [S1], worktreePath: "/wt/pay" }, "c-pay"],
    [{ type: "card-create", title: "손으로 할 일" }, "c-hand"],
    [{ type: "card-create", title: "쿠폰 문서", sessionIds: [S2, S3], statusId: "st-done" }, "c-coupon"],
  ];
  return ops.reduce((current, [op, id]) => applyTodoOp(current, op, { now: 1, newId: () => id, actor: "user" }).board, defaultBoard());
}

const live = (id: string, cwd: string, status: RunnerSession["status"]): RunnerSession => ({
  id,
  cwd,
  kind: "claude",
  status,
  interrupted: false,
  prompted: true,
  startedAt: 1,
  updatedAt: 1,
  exitCode: null,
  model: null,
  contextPercent: null,
  effort: null,
  permissionMode: null,
  conversationId: null,
  permission: null,
  orchestration: null,
});

const card = (overrides: Partial<CardProgress>): CardProgress => ({ title: "카드", sessions: [], git: null, pr: { kind: "none" }, ...overrides });

describe("progress briefing", () => {
  it("reads every card with sessions or a worktree through its sessions' last answers, the worktree's git and its pull request", async () => {
    const asked: string[] = [];
    const ports: ProgressPorts = {
      session: (id) => (id === S1 ? live(S1, "/wt/pay", "working") : id === S2 ? live(S2, "/wt/coupon", "idle") : null),
      answer: async (id, cwd) => {
        asked.push(`${id.slice(-1)}@${cwd}`);
        return id === S1 ? "## 결제 버튼 연결까지 끝냈어요\n다음은 테스트" : null;
      },
      git: async (dir) => (dir === "/wt/pay" ? { branch: "feat/pay", changed: 2, ahead: 3, lastCommit: "feat: 결제 버튼" } : null),
      pr: async (_dir, branch) => (branch === "feat/pay" ? { kind: "found", number: 12, state: "OPEN", isDraft: false, url: "https://x/12" } : { kind: "none" }),
    };
    const cards = await gatherProgress(board(), ports);
    expect(cards.map((each) => each.title)).toEqual(["결제 화면", "쿠폰 문서"]);
    expect(cards[0]).toEqual({
      title: "결제 화면",
      sessions: [{ id: S1, state: "working", lastAnswer: "## 결제 버튼 연결까지 끝냈어요\n다음은 테스트" }],
      git: { branch: "feat/pay", changed: 2, ahead: 3, lastCommit: "feat: 결제 버튼" },
      pr: { kind: "found", number: 12, state: "OPEN", isDraft: false, url: "https://x/12" },
    });
    expect(cards[1]?.sessions.map((each) => each.state)).toEqual(["idle", "exited"]);
    expect(asked).toContain(`2@/wt/coupon`);
  });

  it("sorts cards by how far their sessions got, not by the column they sit in", () => {
    const markdown = progressMarkdown([
      card({ title: "머지된 일", pr: { kind: "found", number: 3, state: "MERGED", isDraft: false, url: "u" } }),
      card({ title: "답을 기다리는 일", sessions: [{ id: S1, state: "waiting", lastAnswer: "어느 쪽으로 할까요?" }] }),
      card({ title: "리뷰 중인 일", git: { branch: "b", changed: 0, ahead: 2, lastCommit: "c" }, pr: { kind: "found", number: 9, state: "OPEN", isDraft: false, url: "u" } }),
      card({ title: "커밋만 한 일", git: { branch: "b", changed: 0, ahead: 4, lastCommit: "feat: 끝" } }),
      card({ title: "고치는 중인 일", git: { branch: "b", changed: 5, ahead: 0, lastCommit: null } }),
      card({ title: "도는 일", sessions: [{ id: S2, state: "working", lastAnswer: null }] }),
      card({ title: "흔적 없는 일" }),
    ]);
    expect(markdown).toBe(
      [
        "### 내 차례",
        "- 답을 기다리는 일",
        "  - 마지막 답: 어느 쪽으로 할까요?",
        "",
        "### 세션이 일하는 중",
        "- 도는 일",
        "",
        "### PR 리뷰 중",
        "- 리뷰 중인 일 — PR #9 열림 · 커밋 2개",
        "",
        "### 커밋까지, PR 없음",
        "- 커밋만 한 일 — 커밋 4개 · 마지막 커밋 feat: 끝",
        "",
        "### 고치는 중, 커밋 전",
        "- 고치는 중인 일 — 안 올린 변경 5개",
        "",
        "### 머지됨",
        "- 머지된 일 — PR #3 머지됨",
        "",
        "### 구현 흔적 없음",
        "- 흔적 없는 일",
      ].join("\n"),
    );
  });

  it("says so when no card has a session or a worktree", () => {
    expect(progressMarkdown([])).toBe("- 세션이나 워크트리가 붙은 카드가 없어요.");
  });

  it("notes a pull request it could not look up instead of hiding the card", () => {
    expect(progressMarkdown([card({ title: "모르는 일", git: { branch: "b", changed: 1, ahead: 0, lastCommit: null }, pr: { kind: "unknown" } })])).toBe(
      ["### 고치는 중, 커밋 전", "- 모르는 일 — 안 올린 변경 1개 · PR 확인 못 함"].join("\n"),
    );
  });
});
