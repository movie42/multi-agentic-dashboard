import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { BotStore } from "./bots/BotStore.ts";
import { TemplateRuns } from "./templates/TemplateRuns.ts";
import { TemplateStore } from "./templates/TemplateStore.ts";
import { afterEach, describe, expect, it } from "vitest";
import { Orchestration } from "./orchestration/Orchestration.ts";
import { createRunnerServer, launchRequestOf, type RunnerServer } from "./server.ts";
import { SessionRegistry, type PtyProcess } from "./session/SessionRegistry.ts";
import { Dictation } from "./session/Dictation.ts";

let PORT = 39_870;
let BASE = "";

const botsRoot = mkdtempSync(`${tmpdir()}/agent-control-test-bots-`);

function setup(options: { readAnswer?: () => Promise<string | null> } = {}) {
  PORT += 1;
  const botsFolder = `${botsRoot}/${PORT}`;
  BASE = `http://127.0.0.1:${PORT}`;
  const written: string[] = [];
  let emit: (data: string) => void = () => {};
  const pty: PtyProcess = {
    onData: (listener) => {
      emit = listener;
    },
    onExit: () => {},
    write: (data) => {
      written.push(data);
    },
    resize: () => {},
    kill: () => {},
  };
  const asked: (string | undefined)[] = [];
  const registry = new SessionRegistry({
    spawn: () => pty,
    commandFor: ({ prompt }) => {
      asked.push(prompt);
      return { file: "claude", args: [] };
    },
    env: {},
    newId: () => `s${asked.length + 1}`,
  });
  registry.launch({ cwd: "/repo" });
  const delivered: string[] = [];
  const files = new Map<string, string>();
  const readFile = async (file: string) => files.get(file) ?? "{}";
  const write = async (file: string, body: string) => void files.set(file, body);
  const orchestration = new Orchestration({ get: (id) => registry.get(id), send: (id, text) => registry.write(id, text), onChange: () => {} });
  const runner = createRunnerServer({ registry, orchestration, runs: new TemplateRuns({ get: (id) => registry.get(id), launch: (request) => registry.launch(request), deliver: (_id, text) => delivered.push(text) > 0, lastAnswer: () => null, check: async () => true, onChange: () => {} }), templates: new TemplateStore({ file: "/nonexistent/templates.json", read: readFile, write }), dictation: new Dictation({ spawn: () => { throw new Error("no dictation in tests"); }, claude: "claude", cwd: "/", env: {} }), port: PORT, allowedOrigins: [], appConductorFolder: "/tmp/agent-control-test-conductor", bots: new BotStore({ file: "/nonexistent/bots.json", read: readFile, write }), botsFolder, ...(options.readAnswer ? { readAnswer: options.readAnswer } : {}) });
  return { runner, registry, orchestration, written, asked, delivered, emit: (data: string) => emit(data) };
}

let current: RunnerServer | null = null;

async function listen(runner: RunnerServer): Promise<void> {
  current = runner;
  await new Promise<void>((resolve) => runner.server.listen(PORT, "127.0.0.1", resolve));
}

afterEach(async () => {
  current?.server.closeAllConnections();
  await new Promise((resolve) => current?.server.close(resolve) ?? resolve(null));
  current = null;
});

describe("runner server", () => {
  it("tells which commit and process it runs as", async () => {
    const { runner } = setup();
    await listen(runner);
    const body = await (await fetch(`${BASE}/info`)).json();
    expect(body).toEqual({ ok: true, info: { commit: null, pid: process.pid, startedAt: null } });
  });

  it("returns the visible rows of a session's screen", async () => {
    const { runner, emit } = setup();
    await listen(runner);
    emit("hello\r\n❯ world");
    const body = await (await fetch(`${BASE}/sessions/s1/screen`)).json();
    expect(body.ok).toBe(true);
    expect(body.lines.slice(0, 2)).toEqual(["hello", "❯ world"]);
    expect((await fetch(`${BASE}/sessions/none/screen`)).status).toBe(404);
  });

  it("sends raw keys as they are and wraps multi-line text as a paste", async () => {
    const { runner, written } = setup();
    await listen(runner);
    const post = (body: unknown) =>
      fetch(`${BASE}/sessions/s1/input`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await post({ text: "a\nb", raw: true });
    await post({ text: "a\nb" });
    expect(written).toEqual(["a\nb", "\x1b[200~a\nb\x1b[201~"]);
  });
  it("takes 200,000 Korean characters into a session", async () => {
    const { runner, written } = setup();
    await listen(runner);
    const text = "가".repeat(200_000);
    const response = await fetch(`${BASE}/sessions/s1/input`, { method: "POST", body: JSON.stringify({ text }) });
    expect(response.status).toBe(200);
    expect(written.join("") === text).toBe(true);
  });

  it("saves a template of several 200,000 character cards and refuses a longer one without cutting it", async () => {
    const { runner } = setup();
    await listen(runner);
    const cards = ["a", "b", "c"].map((key) => ({ key, title: key, prompt: "가".repeat(200_000) }));
    const save = (body: unknown) => fetch(`${BASE}/templates`, { method: "POST", body: JSON.stringify(body) });
    const saved = await save({ id: "t", name: "긴 글", cards });
    expect(saved.status).toBe(200);
    expect((await saved.json()).template.cards.map((card: { prompt: string }) => card.prompt.length)).toEqual([200_000, 200_000, 200_000]);
    const refused = await save({ id: "t", name: "긴 글", cards: [{ key: "a", title: "계획", prompt: "가".repeat(200_001) }] });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe("'계획' 카드 · 보낼 내용이 너무 길어요 (200,001자 / 최대 200,000자)");
  });

  describe("the longest text of a template run and a waking sia", () => {
    const longest = "가".repeat(200_000);
    const tooLong = { ok: false, error: "보낼 내용이 너무 길어요 (200,001자 / 최대 200,000자)" };
    const post = (path: string, body: unknown) => fetch(`${BASE}${path}`, { method: "POST", body: JSON.stringify(body) });

    it("takes 200,000 characters as a run's work and refuses one more, opening nothing", async () => {
      const { runner, asked } = setup();
      await listen(runner);
      await post("/templates", { id: "t", name: "긴 글", cards: [{ key: "a", title: "계획", prompt: "계획해" }] });
      const start = (intent: string) => post("/runs", { templateId: "t", cwd: tmpdir(), intent, start: true });
      const refused = await start(`${longest}가`);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual(tooLong);
      expect(asked).toHaveLength(1);
      expect((await (await fetch(`${BASE}/runs`)).json()).runs).toEqual([]);

      const started = await start(longest);
      expect(started.status).toBe(200);
      expect((await started.json()).run.intent === longest).toBe(true);
      expect(asked).toHaveLength(2);
      expect(asked[1]?.includes(longest)).toBe(true);
    });

    it("takes 200,000 characters as a card's redo words and refuses one more, sending nothing", async () => {
      const { runner, delivered } = setup();
      await listen(runner);
      await post("/templates", { id: "t", name: "긴 글", cards: [{ key: "a", title: "계획", prompt: "계획해" }] });
      const { run } = await (await post("/runs", { templateId: "t", cwd: tmpdir(), intent: "", start: true })).json();
      const refused = await post(`/runs/${run.id}/retry`, { text: `${longest}가` });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual(tooLong);
      expect(delivered).toEqual([]);

      expect((await post(`/runs/${run.id}/retry`, { text: longest })).status).toBe(200);
      expect(delivered).toHaveLength(1);
      expect(delivered[0] === `[sia] ${longest}`).toBe(true);
    });

    it("wakes a sia with 200,000 characters and leaves her asleep for one more", async () => {
      const { runner, asked } = setup();
      await listen(runner);
      const { bot } = await (await post("/bots/new", { id: "helper", name: "시아" })).json();
      const refused = await post(`/bots/${bot.id}/wake`, { prompt: `${longest}가`, projects: [] });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual(tooLong);
      expect(asked).toHaveLength(1);

      expect((await post(`/bots/${bot.id}/wake`, { prompt: longest, projects: [] })).status).toBe(200);
      expect(asked).toHaveLength(2);
      expect(asked[1]?.includes(longest)).toBe(true);
    });
  });

  it("answers a prompt hook that carries two 200,000 character texts", async () => {
    const { runner, registry } = setup();
    await listen(runner);
    const response = await fetch(`${BASE}/hooks/s1/UserPromptSubmit`, { method: "POST", body: JSON.stringify({ session_id: "c1", prompt: "가".repeat(400_000) }) });
    expect(response.status).toBe(200);
    expect(registry.get("s1")?.status).toBe("working");
  });

  it("answers a permission hook at once while no dashboard is watching", async () => {
    const { runner } = setup();
    await listen(runner);
    const response = await fetch(`${BASE}/hooks/s1/PermissionRequest`, {
      method: "POST",
      body: JSON.stringify({ tool_name: "Bash", tool_input: { command: "ls" } }),
    });
    expect(await response.json()).toEqual({});
  });

  describe("a bypass session's command Claude Code could not read", () => {
    const zsh = "for x in ${(f)f}; do cat $x; done";
    const hook = (event: string, body: unknown) => fetch(`${BASE}/hooks/s1/${event}`, { method: "POST", body: JSON.stringify(body) });
    const ask = async (command: string, mode = "bypassPermissions") =>
      (await hook("PermissionRequest", { permission_mode: mode, tool_name: "Bash", tool_input: { command } })).json();
    const sentBack = { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: expect.stringContaining("bash and zsh") } } };

    it("goes back to the agent once a turn, and the next one waits for the person", async () => {
      const { runner } = setup();
      await listen(runner);
      expect(await ask(zsh)).toEqual(sentBack);
      expect(await ask(zsh)).toEqual({});
      await hook("UserPromptSubmit", { prompt: "계속해 줘" });
      expect(await ask(zsh)).toEqual(sentBack);
    });

    it("waits for the person when it may delete, when the syntax is plain, or outside bypass", async () => {
      const { runner } = setup();
      await listen(runner);
      expect(await ask(`${zsh}; rm -rf dist`)).toEqual({});
      expect(await ask("ls")).toEqual({});
      expect(await ask(zsh, "default")).toEqual({});
    });
  });

  it("takes the status line report for a session", async () => {
    const { runner, registry } = setup();
    await listen(runner);
    await fetch(`${BASE}/statusline/s1`, {
      method: "POST",
      body: JSON.stringify({ model: { display_name: "Opus 5.5" }, context_window: { used_percentage: 12 } }),
    });
    expect(registry.get("s1")).toMatchObject({ model: "Opus 5.5", context: { percent: 12, tokens: null, windowSize: null } });
  });

  it("refuses an answer to a request that is not held", async () => {
    const { runner } = setup();
    await listen(runner);
    const response = await fetch(`${BASE}/sessions/s1/permission`, {
      method: "POST",
      body: JSON.stringify({ requestId: "x", answer: { behavior: "allow", suggestionIndex: null } }),
    });
    expect(response.status).toBe(409);
  });
});

describe("handoff", () => {
  it("puts a session's last answer into another session once", async () => {
    const { runner, orchestration, written } = setup();
    await listen(runner);
    orchestration.onStop("s1", "기획을 마쳤어요");
    const response = await fetch(`${BASE}/sessions/s1/handoff`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: "s1" }) });
    expect(response.status).toBe(200);
    expect(written.join("")).toContain("기획을 마쳤어요");
  });

  it("refuses a handoff before the session has answered", async () => {
    const { runner } = setup();
    await listen(runner);
    const response = await fetch(`${BASE}/sessions/s1/handoff`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: "s1" }) });
    expect(response.status).toBe(409);
  });
});

describe("worker handoff", () => {
  const hook = (event: string) => fetch(`${BASE}/hooks/s1/${event}`, { method: "POST", body: JSON.stringify({ session_id: "s1" }) });
  const handoffOf = async () => {
    const body = await (await fetch(`${BASE}/sessions`)).json();
    return body.sessions.find((session: { id: string }) => session.id === "s1")?.handoff ?? null;
  };

  it("sends /handoff when 넘기기 is pressed, and the Stop hook reads the handoff turn's answer", async () => {
    const { runner, written } = setup({ readAnswer: async () => "문서를 남겼어요.\nHANDOFF: /nonexistent/handoff.md" });
    await listen(runner);
    const response = await fetch(`${BASE}/sessions/s1/worker-handoff`, { method: "POST" });
    expect(response.status).toBe(200);
    expect(written.join("")).toContain("/handoff 지금 하던 작업을 이어서 진행");
    expect(await handoffOf()).toEqual({ phase: "handing-off" });
    await hook("UserPromptSubmit");
    await hook("Stop");
    expect(await handoffOf()).toEqual({ phase: "failed", reason: "missing-file" });
  });

  it("calls the handoff off when a person types during it", async () => {
    const { runner } = setup();
    await listen(runner);
    await fetch(`${BASE}/sessions/s1/worker-handoff`, { method: "POST" });
    await hook("UserPromptSubmit");
    await hook("UserPromptSubmit");
    expect(await handoffOf()).toBeNull();
  });

  it("refuses 넘기기 on a session that does not exist", async () => {
    const { runner } = setup();
    await listen(runner);
    expect((await fetch(`${BASE}/sessions/none/worker-handoff`, { method: "POST" })).status).toBe(404);
  });

  it("takes 넘기기 on a working session as a reservation", async () => {
    const { runner, written } = setup();
    await listen(runner);
    await hook("UserPromptSubmit");
    const response = await fetch(`${BASE}/sessions/s1/worker-handoff`, { method: "POST" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, handoff: "reserved" });
    expect(written.join("")).not.toContain("/handoff");
    expect(await handoffOf()).toEqual({ phase: "handing-off" });
  });
});

describe("launchRequestOf", () => {
  it("opens a shell asked for at ~ in the home folder", () => {
    expect(launchRequestOf({ cwd: "~", kind: "shell" }, "/Users/me")?.cwd).toBe("/Users/me");
  });

  it("refuses a relative folder", () => {
    expect(launchRequestOf({ cwd: "src", kind: "shell" }, "/Users/me")).toBeNull();
  });

  it("keeps a canvas agent's harness, secrets, model and effort from the request body", () => {
    const request = launchRequestOf(
      { cwd: "/repo", prompt: "go", harness: "너의 역할: 개발.", secrets: [{ item: "k", key: "API_TOKEN" }, { item: "k", key: "bad key" }], model: "haiku", effort: "low" },
      "/Users/me",
    );
    expect(request).toMatchObject({ harness: "너의 역할: 개발.", secrets: [{ item: "k", key: "API_TOKEN" }], model: "haiku", effort: "low" });
  });

  it("drops a model or effort that is not a plain name", () => {
    expect(launchRequestOf({ cwd: "/repo", model: "--dangerously", effort: "a b" }, "/Users/me")).toEqual({ cwd: "/repo", kind: "claude" });
  });
});
