import { describe, expect, it } from "vitest";
import { HANDOFF_COMMAND, HANDOFF_COOLDOWN_MS, HANDOFF_DELAY_MS } from "../../src/common/handoff/worker.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import { Orchestration } from "../orchestration/Orchestration.ts";
import { WorkerHandoff, type HandoffEntry, type WorkerHandoffDeps } from "./WorkerHandoff.ts";

const DOC = "/repo/docs/agent-control/task/handoff.md";
const HANDED = `문서를 남겼어요.\nHANDOFF: ${DOC}`;
const FOOTER = "  ⏵⏵ bypass permissions on (shift+tab to cycle)";

function session(id: string, overrides: Partial<RunnerSession> = {}): RunnerSession {
  return {
    id,
    cwd: "/repo/wt",
    kind: "claude",
    status: "idle",
    interrupted: false,
    prompted: true,
    startedAt: 1,
    updatedAt: 1,
    exitCode: null,
    model: "Opus 5.5",
    modelId: "claude-opus-5-5",
    context: { percent: 90, tokens: null, windowSize: null },
    effort: "high",
    permissionMode: "acceptEdits",
    conversationId: id,
    permission: null,
    orchestration: null,
    ...overrides,
  };
}

function setup(extra: Partial<WorkerHandoffDeps> = {}) {
  const sessions = new Map<string, RunnerSession>([
    ["sia", session("sia", { context: null })],
    ["w", session("w")],
  ]);
  const sent: Array<{ id: string; text: string }> = [];
  const launched: RunnerLaunchRequest[] = [];
  const closed: string[] = [];
  const timers: Array<() => Promise<void>> = [];
  const files = new Map<string, string>([[DOC, "# handoff\n내용"]]);
  const screens = new Map<string, string[]>();
  const journal: HandoffEntry[][] = [];
  const lineage: Array<{ from: string; to: string }> = [];
  const clock = { now: 1_000_000 };
  const orchestration = new Orchestration({
    get: (id) => sessions.get(id) ?? null,
    send: (id, text) => sent.push({ id, text }),
    onChange: () => {},
    now: () => clock.now,
  });
  orchestration.connect("sia", "w", "delegate", "PR 리뷰 고쳐 줘");
  sent.length = 0;
  let next = 0;
  const handoff = new WorkerHandoff({
    orchestration,
    get: (id) => sessions.get(id) ?? null,
    launch: (request) => {
      launched.push(request);
      const created = session(`f${(next += 1)}`, { status: "working", context: null });
      sessions.set(created.id, created);
      return created;
    },
    close: (id) => {
      closed.push(id);
      return sessions.delete(id);
    },
    screen: async (id) => screens.get(id) ?? [FOOTER],
    readFile: async (path) => files.get(path) ?? null,
    setTimer: (work, ms) => {
      expect(ms).toBe(HANDOFF_DELAY_MS);
      timers.push(work);
    },
    now: () => clock.now,
    percent: 85,
    saveJournal: (entries) => journal.push(entries),
    recordLineage: (from, to) => lineage.push({ from, to }),
    ...extra,
  });
  const set = (id: string, patch: Partial<RunnerSession>) => {
    const current = sessions.get(id);
    if (current) sessions.set(id, { ...current, ...patch });
  };
  const runTimers = async () => {
    const due = timers.splice(0);
    for (const work of due) await work();
  };
  /** The Stop hook in the server's order: a fresh session's first answer moves the lines before they fire. */
  const stop = async (id: string, answer: string | null) => {
    set(id, { status: "idle" });
    const fresh = handoff.beforeStop(id);
    orchestration.onStop(id, answer);
    const kind = await handoff.turnEnded(id, answer);
    return fresh ? "fresh" : kind;
  };
  /** A delivered prompt shows up as UserPromptSubmit and the session starts working. */
  const prompt = (id: string) => {
    const byPerson = orchestration.onPrompt(id);
    if (byPerson) handoff.personPrompted(id);
    set(id, { status: "working" });
  };
  /** Runs the whole handoff: the turn that crossed the line, the wait, /handoff, and the fresh session's first answer. */
  const handOff = async () => {
    await stop("w", "작업 중간 보고");
    await runTimers();
    prompt("w");
    await stop("w", HANDED);
    const fresh = launched.length > 0 ? `f${launched.length}` : null;
    return fresh;
  };
  return { handoff, orchestration, sessions, sent, launched, closed, timers, files, screens, journal, lineage, clock, set, runTimers, stop, prompt, handOff };
}

const reportsOf = (sent: Array<{ id: string; text: string }>) => sent.filter((each) => each.id === "sia");

describe("WorkerHandoff — who is handed off", () => {
  it("hands off a session with a report line, whoever drew it", async () => {
    const context = setup();
    await context.stop("w", "중간 보고");
    expect(context.timers).toHaveLength(1);
  });

  it("does not hand off a session without a report line on its own; the button runs the same sequence", async () => {
    const context = setup();
    context.orchestration.links().filter((link) => link.kind === "report").forEach((link) => context.orchestration.disconnect(link.id));
    await context.stop("w", "중간 보고");
    expect(context.timers).toHaveLength(0);

    expect(await context.handoff.request("w")).toBe("started");
    expect(context.sent.at(-1)).toEqual({ id: "w", text: HANDOFF_COMMAND });
  });

  it("waits below the threshold", async () => {
    const context = setup();
    context.set("w", { context: { percent: 84, tokens: null, windowSize: null } });
    await context.stop("w", "중간 보고");
    expect(context.timers).toHaveLength(0);
  });
});

describe("WorkerHandoff — the wait after a turn", () => {
  it("sends /handoff when the session is still idle after the wait", async () => {
    const context = setup();
    await context.stop("w", "중간 보고");
    expect(context.sent.filter((each) => each.id === "w")).toEqual([]);
    await context.runTimers();
    expect(context.sent.at(-1)).toEqual({ id: "w", text: HANDOFF_COMMAND });
    expect(context.handoff.stateOf("w")).toEqual({ phase: "handing-off" });
  });

  it("cancels the wait when a person types, and judges again at the next turn's end", async () => {
    const context = setup();
    await context.stop("w", "중간 보고");
    context.prompt("w");
    await context.runTimers();
    expect(context.sent.some((each) => each.text === HANDOFF_COMMAND)).toBe(false);
    await context.stop("w", "답");
    expect(context.timers).toHaveLength(1);
  });

  it("does not hand off while a permission or a question card waits", async () => {
    const context = setup();
    await context.stop("w", "중간 보고");
    context.set("w", { status: "waiting", permission: { id: "p", receivedAt: 1, toolName: "AskUserQuestion", toolInput: {}, suggestions: [] } });
    await context.runTimers();
    expect(context.sent.some((each) => each.text === HANDOFF_COMMAND)).toBe(false);
  });

  it("does not hand off while a background task runs", async () => {
    const context = setup();
    context.screens.set("w", [`${FOOTER} · 1 background task · ↓ to manage`]);
    await context.stop("w", "중간 보고");
    await context.runTimers();
    expect(context.sent.some((each) => each.text === HANDOFF_COMMAND)).toBe(false);
  });
});

describe("WorkerHandoff — 넘기기 pressed while the session is busy", () => {
  it("reserves it while the session works, reports the turn as usual, then hands off after the wait", async () => {
    const context = setup();
    context.set("w", { status: "working", context: { percent: 10, tokens: null, windowSize: null } });
    expect(await context.handoff.request("w")).toBe("reserved");
    expect(context.handoff.stateOf("w")).toEqual({ phase: "handing-off" });
    expect(context.sent.some((each) => each.text === HANDOFF_COMMAND)).toBe(false);
    await context.stop("w", "고쳤어요");
    expect(reportsOf(context.sent).at(-1)?.text).toContain("고쳤어요");
    await context.runTimers();
    expect(context.sent.at(-1)).toEqual({ id: "w", text: HANDOFF_COMMAND });
  });

  it("reserves it while a question card waits", async () => {
    const context = setup();
    context.set("w", { status: "waiting", permission: { id: "p", receivedAt: 1, toolName: "AskUserQuestion", toolInput: {}, suggestions: [] } });
    expect(await context.handoff.request("w")).toBe("reserved");
    context.set("w", { permission: null });
    await context.stop("w", "답을 받아 마쳤어요");
    await context.runTimers();
    expect(context.sent.at(-1)).toEqual({ id: "w", text: HANDOFF_COMMAND });
  });

  it("keeps the reservation until no background task runs", async () => {
    const context = setup();
    context.screens.set("w", [`${FOOTER} · 1 background task`]);
    expect(await context.handoff.request("w")).toBe("reserved");
    await context.stop("w", "빌드를 돌려 뒀어요");
    await context.runTimers();
    expect(context.sent.some((each) => each.text === HANDOFF_COMMAND)).toBe(false);
    context.screens.set("w", [FOOTER]);
    await context.stop("w", "빌드가 끝났어요");
    await context.runTimers();
    expect(context.sent.at(-1)).toEqual({ id: "w", text: HANDOFF_COMMAND });
  });

  it("drops the reservation when a person types", async () => {
    const context = setup();
    context.prompt("w");
    context.set("w", { context: { percent: 10, tokens: null, windowSize: null } });
    await context.handoff.request("w");
    context.prompt("w");
    expect(context.handoff.stateOf("w")).toBeNull();
    await context.stop("w", "답");
    expect(context.timers).toHaveLength(0);
  });

  it("retries a reservation on an idle session until its background task ends, with no Stop in between", async () => {
    const context = setup();
    context.set("w", { context: { percent: 10, tokens: null, windowSize: null } });
    await context.stop("w", "빌드를 돌려 뒀어요");
    context.screens.set("w", [`${FOOTER} · 1 background task`]);
    expect(await context.handoff.request("w")).toBe("reserved");
    await context.runTimers();
    expect(context.sent.some((each) => each.text === HANDOFF_COMMAND)).toBe(false);
    context.screens.set("w", [FOOTER]);
    await context.runTimers();
    expect(context.sent.at(-1)).toEqual({ id: "w", text: HANDOFF_COMMAND });
  });

  it("drops a reservation on a session that exits meanwhile", async () => {
    const context = setup();
    context.set("w", { context: { percent: 10, tokens: null, windowSize: null } });
    await context.stop("w", "빌드를 돌려 뒀어요");
    context.screens.set("w", [`${FOOTER} · 1 background task`]);
    await context.handoff.request("w");
    context.set("w", { status: "exited" });
    await context.runTimers();
    expect(context.handoff.stateOf("w")).toBeNull();
    expect(context.timers).toHaveLength(0);
  });

  it("refuses a session that has exited", async () => {
    const context = setup();
    context.set("w", { status: "exited" });
    expect(await context.handoff.request("w")).toBe("refused");
  });

  it("refuses only a session that does not exist", async () => {
    const context = setup();
    expect(await context.handoff.request("none")).toBe("refused");
  });
});

describe("WorkerHandoff — the handoff turn", () => {
  it("opens a fresh session in the same folder, model, effort and permission mode, pointed at the document", async () => {
    const context = setup();
    const fresh = await context.handOff();
    expect(fresh).toBe("f1");
    expect(context.launched[0]).toMatchObject({
      cwd: "/repo/wt",
      model: "claude-opus-5-5",
      effort: "high",
      permissionMode: "acceptEdits",
      prompt: `[sia] 지난 세션이 길어져 이어서 진행합니다. ${DOC}를 읽고 이어서 진행하세요.`,
    });
    expect(context.closed).toEqual([]);
  });

  it("does not report the handoff turn's answer to the sia", async () => {
    const context = setup();
    await context.handOff();
    expect(reportsOf(context.sent).some((each) => each.text.includes("HANDOFF:"))).toBe(false);
  });

  it.each([
    ["the turn failed", "", "turn-failed"],
    ["the path line is missing", "문서를 남겼어요.", "no-path-line"],
    ["the file is missing", "HANDOFF: /repo/none.md", "missing-file"],
    ["the file is empty", "HANDOFF: /repo/empty.md", "empty-file"],
  ] as const)("keeps the session and shows the failure when %s", async (_name, answer, reason) => {
    const context = setup();
    context.files.set("/repo/empty.md", "  \n");
    await context.stop("w", "중간 보고");
    await context.runTimers();
    context.prompt("w");
    expect(await context.stop("w", answer)).toBe("handoff");
    expect(context.launched).toEqual([]);
    expect(context.closed).toEqual([]);
    expect(context.handoff.stateOf("w")).toEqual({ phase: "failed", reason });
  });

  it("tries once more at the next turn's end after a failure, then stops trying", async () => {
    const context = setup();
    const fail = async () => {
      await context.runTimers();
      context.prompt("w");
      await context.stop("w", "문서를 남겼어요.");
    };
    await context.stop("w", "중간 보고");
    await fail();
    await context.stop("w", "다음 답");
    expect(context.timers).toHaveLength(1);
    await fail();
    await context.stop("w", "또 다음 답");
    expect(context.timers).toHaveLength(0);
  });

  it("gives the held messages back to the session when the handoff fails", async () => {
    const context = setup();
    await context.stop("w", "중간 보고");
    await context.runTimers();
    context.prompt("w");
    context.orchestration.deliver("w", "추가 지시", null);
    await context.stop("w", "문서를 남겼어요.");
    expect(context.sent.at(-1)).toEqual({ id: "w", text: "추가 지시" });
  });

  it("does not block a person who types during the handoff turn; the handoff is called off", async () => {
    const context = setup();
    await context.stop("w", "중간 보고");
    await context.runTimers();
    context.prompt("w");
    context.prompt("w");
    expect(await context.stop("w", HANDED)).toBeNull();
    expect(context.launched).toEqual([]);
    expect(context.handoff.stateOf("w")).toBeNull();
  });

  it("keeps the old session when the fresh one cannot start", async () => {
    const context = setup({
      launch: () => {
        throw new Error("spawn failed");
      },
    });
    await context.handOff();
    expect(context.closed).toEqual([]);
    expect(context.handoff.stateOf("w")).toEqual({ phase: "failed", reason: "launch-failed" });
  });
});

describe("WorkerHandoff — after the fresh session answers", () => {
  it("moves the lines, then closes the old session", async () => {
    const context = setup();
    const fresh = (await context.handOff()) ?? "";
    expect(await context.stop(fresh, "읽었어요. 이어서 진행할게요.")).toBe("fresh");
    expect(context.closed).toEqual(["w"]);
    expect(context.orchestration.links().map(({ from, to, kind }) => `${from}>${to}:${kind}`)).toEqual(["sia>f1:delegate", "f1>sia:report"]);
    expect(context.lineage).toEqual([{ from: "w", to: "f1" }]);
    expect(context.handoff.handedOverFrom("f1")).toBe("w");
  });

  it("reports the fresh session's results to the same sia", async () => {
    const context = setup();
    const fresh = (await context.handOff()) ?? "";
    context.prompt("sia");
    await context.stop("sia", "중간 보고 받았어요");
    await context.stop(fresh, "이어서 고쳤어요");
    expect(reportsOf(context.sent).at(-1)?.text).toContain("이어서 고쳤어요");
  });

  it("moves the terminal the old session opened to the fresh one", async () => {
    const context = setup();
    context.sessions.set("sh", session("sh", { kind: "shell", context: null }));
    context.orchestration.connect("w", "sh", "delegate");
    const fresh = (await context.handOff()) ?? "";
    await context.stop(fresh, "이어서 진행할게요");
    expect(context.orchestration.parentOf("sh")).toBe("f1");
  });

  it("hands messages that arrived during the handoff to the fresh session", async () => {
    const context = setup();
    await context.stop("w", "중간 보고");
    await context.runTimers();
    context.prompt("w");
    context.orchestration.deliver("w", "추가 지시", null);
    await context.stop("w", HANDED);
    await context.stop("f1", "이어서 진행할게요");
    expect(context.sent).toContainEqual({ id: "f1", text: "추가 지시" });
  });

  it("does not hand off the fresh session again within 10 minutes", async () => {
    const context = setup();
    const fresh = (await context.handOff()) ?? "";
    context.set(fresh, { context: { percent: 95, tokens: null, windowSize: null } });
    await context.stop(fresh, "이어서 진행할게요");
    await context.stop(fresh, "다음 답");
    expect(context.timers).toHaveLength(0);
    context.clock.now += HANDOFF_COOLDOWN_MS;
    await context.stop(fresh, "10분 뒤 답");
    expect(context.timers).toHaveLength(1);
  });

  it("hands off an auto-compacted session the same way the next time it crosses the line", async () => {
    const context = setup();
    context.set("w", { context: null });
    await context.stop("w", "compact 직후 답");
    expect(context.timers).toHaveLength(0);
    context.set("w", { context: { percent: 86, tokens: null, windowSize: null } });
    await context.stop("w", "다시 길어진 답");
    expect(context.timers).toHaveLength(1);
  });
});

describe("WorkerHandoff — a fresh session that never answers", () => {
  it("lets the old session go on when the fresh one exits before its first answer", async () => {
    const context = setup();
    const fresh = await context.handOff();
    context.sessions.delete(fresh!);
    context.handoff.sessionsChanged(new Set(["sia", "w"]));
    expect(context.handoff.stateOf("w")).toEqual({ phase: "failed", reason: "launch-failed" });
    expect(context.handoff.handedOverFrom(fresh!)).toBeNull();
    expect(context.journal.at(-1)).toEqual([]);
    expect(context.orchestration.isFree("w")).toBe(true);
  });
});

describe("WorkerHandoff — the journal", () => {
  it("clears the entry once handed over, though the fresh session's conversation id came only after launch", async () => {
    const context = setup({
      launch: (request) => {
        context.launched.push(request);
        const created = session("f1", { status: "working", context: null, conversationId: null });
        context.sessions.set(created.id, created);
        return created;
      },
    });
    await context.handOff();
    expect(context.journal.at(-1)).toEqual([{ old: "w", fresh: "f1", phase: "launched" }]);
    context.set("f1", { conversationId: "conv-f1" });
    await context.stop("f1", "이어서 했어요");
    expect(context.journal.at(-1)).toEqual([]);
    expect(context.lineage.at(-1)).toEqual({ from: "w", to: "conv-f1" });
  });
});

