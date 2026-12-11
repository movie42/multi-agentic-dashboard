import { describe, expect, it } from "vitest";
import { siaTemplate } from "../../src/common/bots/types.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import { Orchestration } from "../orchestration/Orchestration.ts";
import { CONTEXT_LIMIT_PERCENT } from "../../src/common/bots/thread.ts";
import { BotWaker, ROTATE_DELAY_MS, type BotWakerDeps } from "./BotWaker.ts";

const sia = siaTemplate(0);
const user = (text: string) => JSON.stringify({ type: "user", message: { content: text } });
const assistant = (text: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } });

function session(id: string, overrides: Partial<RunnerSession> = {}): RunnerSession {
  return {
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
    context: null,
    effort: null,
    permissionMode: null,
    conversationId: null,
    permission: null,
    orchestration: null,
    ...overrides,
  };
}

function setup(transcripts: Record<string, string> = {}, extra: Partial<BotWakerDeps> = {}) {
  const sessions = new Map<string, RunnerSession>();
  const sent: Array<{ id: string; text: string }> = [];
  const launched: RunnerLaunchRequest[] = [];
  const closed: string[] = [];
  const timers: Array<{ work: () => Promise<void>; ms: number }> = [];
  const copied: string[] = [];
  const orchestration = new Orchestration({ get: (id) => sessions.get(id) ?? null, send: (id, text) => sent.push({ id, text }), onChange: () => {} });
  let next = 0;
  const waker = new BotWaker({
    orchestration,
    list: () => [...sessions.values()],
    launch: (request) => {
      launched.push(request);
      const created = session(`s${(next += 1)}`, { status: request.prompt ? "working" : "idle" });
      sessions.set(created.id, created);
      return created;
    },
    close: (id) => {
      closed.push(id);
      return sessions.delete(id);
    },
    botsFolder: "/data/bots",
    bot: async (id) => (id === sia.id ? sia : null),
    role: async () => "sia rules",
    transcripts: {
      of: async (each) => transcripts[each.conversationId ?? each.id] ?? null,
      latest: async () => transcripts.latest ?? null,
    },
    setTimer: (work, ms) => timers.push({ work, ms }),
    copyThread: (botId) => copied.push(botId),
    ...extra,
  });
  const set = (id: string, patch: Partial<RunnerSession>) => {
    const current = sessions.get(id);
    if (current) sessions.set(id, { ...current, ...patch });
  };
  return { waker, orchestration, sessions, sent, launched, closed, timers, copied, set };
}

async function awakeSia(context: ReturnType<typeof setup>): Promise<RunnerSession> {
  const first = await context.waker.wake(sia, { prompt: null, projects: ["/repo"], knownProjects: ["/repo"] });
  context.set(first.id, { status: "idle" });
  return first;
}

describe("BotWaker", () => {
  it("records the bots folder as trusted before a sia's session starts, so Claude Code shows no trust dialog", async () => {
    const trusted: Array<{ folder: string; launchedBefore: number }> = [];
    const context = setup({}, { trustFolder: async (folder) => void trusted.push({ folder, launchedBefore: context.launched.length }) });
    await context.waker.wake(sia, { prompt: "안녕", projects: [], knownProjects: [] });
    expect(trusted).toEqual([{ folder: "/data/bots", launchedBefore: 0 }]);
    expect(context.launched).toHaveLength(1);
  });

  it("still wakes the sia when the trust cannot be recorded", async () => {
    const context = setup({}, { trustFolder: async () => Promise.reject(new Error("EACCES")) });
    await context.waker.wake(sia, { prompt: "안녕", projects: [], knownProjects: [] });
    expect(context.launched).toHaveLength(1);
  });

  it("moves an idle bot into a fresh conversation that starts with the end of the last one", async () => {
    const context = setup({ s1: [user("어제 PR 정리해 줘"), assistant("세 건이에요")].join("\n") });
    const old = await awakeSia(context);
    context.orchestration.addScopePath(old.id, "/repo/wt");

    const fresh = await context.waker.rotate(sia, "check", { prompt: "[Agent Control] Time for your hourly check (x)." });
    expect(fresh?.id).toBe("s2");
    expect(context.closed).toEqual(["s1"]);
    expect(context.waker.awake(sia.id)?.id).toBe("s2");
    const prompt = context.launched[1]?.prompt ?? "";
    expect(prompt).toContain("(reason: check)");
    expect(prompt).toContain("- 사람: 어제 PR 정리해 줘\n  sia: 세 건이에요");
    expect(prompt).toContain("<message>\n[Agent Control] Time for your hourly check (x).\n</message>");
    expect(context.launched[1]?.extraRole).toBe("sia rules");
    expect(context.orchestration.conductor("s2")?.scope.paths).toEqual(["/repo/wt"]);
    expect(context.orchestration.conductor("s2")?.bot).toBe("sia");
  });

  it("leaves a busy bot alone", async () => {
    const context = setup();
    const old = await awakeSia(context);
    context.set(old.id, { status: "working" });
    expect(await context.waker.rotate(sia, "check", {})).toBeNull();
    expect(context.closed).toEqual([]);
    expect(context.launched).toHaveLength(1);
  });

  it("wakes a sleeping bot with the end of its last conversation and the new message", async () => {
    const context = setup({ latest: [user("내일 회의 기억해 줘"), assistant("기억할게요")].join("\n") });
    await context.waker.wake(sia, { prompt: "회의 뭐였지?", projects: ["/repo"], knownProjects: [] });
    const prompt = context.launched[0]?.prompt ?? "";
    expect(prompt).toContain("(reason: wake)");
    expect(prompt).toContain("- 사람: 내일 회의 기억해 줘");
    expect(prompt).toContain("<message>\n회의 뭐였지?\n</message>");
  });

  it("wakes a bot that never talked with just the message", async () => {
    const context = setup();
    await context.waker.wake(sia, { prompt: "안녕", projects: [], knownProjects: [] });
    expect(context.launched[0]?.prompt).toBe("안녕");
  });

  it("after a turn, moves the bot on when it asked to, carrying its own note", async () => {
    const context = setup({ s1: [user("x"), assistant("y")].join("\n") });
    const old = await awakeSia(context);
    context.waker.requestRotation(old.id, "PR 정리를 끝냈어요");
    context.waker.turnEnded(old.id);
    expect(context.timers.map((timer) => timer.ms)).toEqual([ROTATE_DELAY_MS]);
    await context.timers[0]?.work();
    const prompt = context.launched[1]?.prompt ?? "";
    expect(prompt).toContain("(reason: bot)");
    expect(prompt).toContain("<your-handoff-note>\nPR 정리를 끝냈어요\n</your-handoff-note>");
    expect(prompt).not.toContain("<previous-conversation>");
  });

  it("after a turn, moves the bot on once its context is past the limit, but not while it is busy again", async () => {
    const context = setup();
    const old = await awakeSia(context);
    context.waker.turnEnded(old.id);
    expect(context.timers).toHaveLength(0);

    context.set(old.id, { context: { percent: CONTEXT_LIMIT_PERCENT, tokens: null, windowSize: null } });
    context.waker.turnEnded(old.id);
    context.set(old.id, { status: "working" });
    await context.timers[0]?.work();
    expect(context.closed).toEqual([]);

    context.set(old.id, { status: "idle" });
    context.waker.turnEnded(old.id);
    await context.timers[1]?.work();
    expect(context.closed).toEqual(["s1"]);
    expect(context.launched[1]?.prompt).toContain("(reason: context)");
  });

  it("ignores turns of sessions that are not a bot", () => {
    const context = setup();
    context.sessions.set("w", session("w", { context: { percent: 99, tokens: null, windowSize: null } }));
    context.waker.turnEnded("w");
    expect(context.timers).toHaveLength(0);
    expect(context.copied).toEqual([]);
  });

  it("asks for the bot's conversation to be copied into storage after each of its turns", async () => {
    const context = setup();
    const old = await awakeSia(context);
    context.waker.turnEnded(old.id);
    expect(context.copied).toEqual(["sia"]);
  });

  it("opens one session when two wakes arrive together for a sleeping bot", async () => {
    const context = setup({ latest: [user("x"), assistant("y")].join("\n") });
    const [first, second] = await Promise.all([
      context.waker.wake(sia, { prompt: "예약 확인", projects: [], knownProjects: [] }),
      context.waker.wake(sia, { prompt: "사람의 말", projects: [], knownProjects: [] }),
    ]);
    expect(context.launched).toHaveLength(1);
    expect(second.id).toBe(first.id);
  });
});

