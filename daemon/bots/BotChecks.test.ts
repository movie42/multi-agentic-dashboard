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
