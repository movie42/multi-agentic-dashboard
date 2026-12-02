import { describe, expect, it } from "vitest";
import { defaultSia } from "../../src/common/bots/types.ts";
import type { RunnerSession } from "../../src/common/runner/types.ts";
import { BotBriefings } from "./briefing.ts";
import { BotChecks } from "./BotChecks.ts";
import type { BotWaker } from "./BotWaker.ts";

const sia = defaultSia(0);
const session = (id: string): RunnerSession => ({
  id,
  cwd: "/data/bots/sia",
  kind: "claude",
  status: "idle",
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
const fresh = session("fresh");
const same = session("same");

function checksWith(rotated: RunnerSession | null) {
  const calls: string[] = [];
  const waker: Pick<BotWaker, "rotate" | "wake"> = {
    rotate: async (_bot, reason, extra) => {
      calls.push(`rotate:${reason}:${extra.prompt?.startsWith("[Agent Control] Time for your hourly check") ? "check prompt" : "?"}`);
      return rotated;
    },
    wake: async (_bot, request) => {
      calls.push(`wake:${request.prompt ? "with prompt" : "empty"}`);
      return same;
    },
  };
  const checks = new BotChecks({ waker, briefings: new BotBriefings({ bot: async () => sia, botsFolder: "/nowhere" }), sessions: () => [], now: () => 0 });
  return { checks, calls };
}

describe("BotChecks", () => {
  it("starts a check in a fresh conversation when the bot is idle", async () => {
    const { checks, calls } = checksWith(fresh);
    expect(await checks.run(sia, "check")).toBe(fresh);
    expect(calls).toEqual(["rotate:check:check prompt"]);
  });

  it("hands the check to the bot as it is when it is busy or asleep", async () => {
    const { checks, calls } = checksWith(null);
    expect(await checks.run(sia, "check")).toBe(same);
    expect(calls).toEqual(["rotate:check:check prompt", "wake:with prompt"]);
  });
});

describe("BotChecks briefing sync", () => {
  it("writes today's briefing from the cards' sessions, git and pull requests, whatever the time", async () => {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const { FakeTodos } = await import("./fakeTodos.ts");
    const folder = await mkdtemp(path.join(tmpdir(), "sync-"));
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "결제 화면", worktreePath: "/wt/pay" }, "user");
    const briefings = new BotBriefings({ bot: async () => sia, botsFolder: folder });
    const waker: Pick<BotWaker, "rotate" | "wake"> = { rotate: async () => null, wake: async () => same };
    const checks = new BotChecks({
      waker,
      briefings,
      todos,
      sessions: () => [],
      now: () => new Date(2026, 11, 2, 15).getTime(),
      progress: {
        session: () => null,
        answer: async () => null,
        git: async () => ({ branch: "feat/pay", changed: 0, ahead: 1, lastCommit: "feat: 결제" }),
        pr: async () => ({ kind: "found", number: 7, state: "OPEN", isDraft: true, url: "u" }),
      },
    });
    const day = await checks.syncBriefing(sia);
    expect(day.briefing?.markdown).toBe(["### PR 리뷰 중", "- 결제 화면 — PR #7 초안 · 커밋 1개"].join("\n"));
    expect((await briefings.day(sia.id, "2026-12-02")).briefing?.markdown).toBe(day.briefing?.markdown);
  });

  it("refuses when the to-do board is not connected", async () => {
    const { checks } = checksWith(null);
    await expect(checks.syncBriefing(sia)).rejects.toThrow("할일 보드");
  });
});
