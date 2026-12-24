import { mkdtempSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { BotDb } from "../bots/BotDb.ts";
import { siaTemplate } from "../../src/common/bots/types.ts";
import { BotStore } from "../bots/BotStore.ts";
import { BotThreads } from "../bots/BotThreads.ts";
import type { AskRun } from "../bots/BotAsks.ts";
import { projectDirOf } from "../bots/transcripts.ts";
import { FakeTodos } from "../bots/fakeTodos.ts";
import { TemplateRuns } from "../templates/TemplateRuns.ts";
import { TemplateStore } from "../templates/TemplateStore.ts";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import type { RunnerSession } from "../../src/common/runner/types.ts";
import { createRunnerServer, type RunnerServer } from "../server.ts";
import { SessionRegistry, type PtyProcess } from "../session/SessionRegistry.ts";
import { Orchestration } from "./Orchestration.ts";
import { Dictation } from "../session/Dictation.ts";

let PORT = 39_930;

/** One plain sia named sia, as if the person had made her; no sia is made by the store itself. */
function memoryBots(): BotStore {
  const files = new Map<string, string>([["/bots.json", JSON.stringify({ bots: [siaTemplate(0)] })]]);
  return new BotStore({
    file: "/bots.json",
    read: async (file) => {
      const body = files.get(file);
      if (body === undefined) throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return body;
    },
    write: async (file, body) => void files.set(file, body),
  });
}
let current: RunnerServer | null = null;
const folder = tmpdir();

const botsRoot = mkdtempSync(`${tmpdir()}/agent-control-test-bots-`);

function setup(todos?: FakeTodos, threadsFor?: (botsFolder: string) => BotThreads, askRun?: AskRun) {
  PORT += 1;
  const botsFolder = `${botsRoot}/${PORT}`;
  const base = `http://127.0.0.1:${PORT}`;
  const writes: string[] = [];
  const outputs: Array<(data: string) => void> = [];
  const pty = (): PtyProcess => ({ onData: (listener) => void outputs.push(listener), onExit: () => {}, write: (data) => void writes.push(data), resize: () => {}, kill: () => {} });
  const clock = { ahead: 0 };
  const commands: Array<{ args: string[]; extraRole?: string; disallowedTools?: string[]; prompt?: string }> = [];
  let next = 0;
  const registry = new SessionRegistry({
    spawn: pty,
    now: () => Date.now() + clock.ahead,
    commandFor: (request) => {
      commands.push({
        args: request.conductor ? ["conductor"] : [],
        ...(request.extraRole ? { extraRole: request.extraRole } : {}),
        ...(request.disallowedTools ? { disallowedTools: request.disallowedTools } : {}),
        ...(request.prompt ? { prompt: request.prompt } : {}),
      });
      return { file: "claude", args: [] };
    },
    env: {},
    newId: () => `id${(next += 1)}`,
  });
  const sent: Array<{ id: string; text: string }> = [];
  const orchestration = new Orchestration({ get: (id) => registry.get(id), send: (id, text) => sent.push({ id, text }), onChange: () => {} });
  const runner = createRunnerServer({ registry, orchestration, runs: new TemplateRuns({ get: (id) => registry.get(id), launch: (request) => registry.launch(request), deliver: () => true, lastAnswer: () => null, check: async () => true, onChange: () => {} }), templates: new TemplateStore({ file: "/nonexistent/templates.json", write: async () => {} }), dictation: new Dictation({ spawn: () => { throw new Error("no dictation in tests"); }, claude: "claude", cwd: "/", env: {} }), port: PORT, allowedOrigins: [], appConductorFolder: "/tmp/agent-control-test-conductor", bots: memoryBots(), botsFolder, ...(todos ? { todos } : {}), ...(threadsFor ? { threads: threadsFor(botsFolder) } : {}), ...(askRun ? { askRun } : {}) });
  current = runner;
  const post = async (path: string, body: unknown) =>
    fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let rpcId = 0;
  const call = async (conductor: string, name: string, args: Record<string, unknown>) => {
    const response = await post(`/mcp/${conductor}`, { jsonrpc: "2.0", id: (rpcId += 1), method: "tools/call", params: { name, arguments: args } });
    const body = await response.json();
    return { isError: body.result?.isError === true, text: String(body.result?.content?.[0]?.text ?? "") };
  };
  const sessions = async (): Promise<RunnerSession[]> => (await (await fetch(`${base}/sessions`)).json()).sessions;
  /** The newest session is a shell whose command has run and finished a while ago. */
  const finishNewestShell = () => {
    outputs.at(-1)?.(`\x1b]633;C;x\x07\x1b]633;D;0\x07\x1b]633;P;Jobs=0\x07\x1b]633;P;Cwd=${folder}\x07$ `);
    clock.ahead += 1_000;
  };
  return { runner, registry, orchestration, sent, commands, writes, post, call, sessions, botsFolder, finishNewestShell };
}

async function listen(runner: RunnerServer): Promise<void> {
  await new Promise<void>((resolve) => runner.server.listen(PORT, "127.0.0.1", resolve));
}

afterEach(async () => {
  current?.server.closeAllConnections();
  await new Promise((resolve) => current?.server.close(resolve) ?? resolve(null));
  current = null;
});

/** Turns sia's own limit on, as the person does in her settings. */
async function limitSia(post: (path: string, body: unknown) => Promise<Response>, workerLimit: number): Promise<void> {
  const sia = (await (await fetch(`http://127.0.0.1:${PORT}/bots`)).json()).bots[0];
  expect((await post("/bots", { ...sia, workerLimit })).status).toBe(200);
}

const until = async (check: () => boolean) => {
  for (let attempt = 0; attempt < 50 && !check(); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10));
};

describe("bots over the runner server", () => {
  it("wakes 시아 in her own folder with her rules and files, then sends later words to the same session", async () => {
    const { runner, commands, post, sent, registry } = setup();
    await listen(runner);
    const woke = await (await post("/bots/sia/wake", { prompt: "오늘 뭐 있어?", projects: [folder], knownProjects: [folder] })).json();
    expect(woke.session.cwd).toBe(`${botsRoot}/${PORT}/sia`);
    expect(woke.session.orchestration.conductor).toMatchObject({ bot: "sia", scope: { kind: "app", projects: [folder] } });
    expect(commands[0]?.extraRole).toContain("결론과 근거를 먼저");
    expect(commands[0]?.extraRole).toContain("<MEMORY.md>");

    registry.signal(woke.session.id, { event: "Stop" });
    const again = await (await post("/bots/sia/wake", { prompt: "그럼 그거 먼저" })).json();
    expect(again.session.id).toBe(woke.session.id);
    expect(commands).toHaveLength(1);
    await until(() => sent.length > 0);
    expect(sent.at(-1)).toMatchObject({ id: woke.session.id, text: "그럼 그거 먼저" });
  });

  describe("a card move the person asked for", () => {
    const REPORT = "[sia] 세션 w1 (/repo)이 할 일을 마치고 보고했어요.\n\n카드를 완료로 옮겨 주세요.";
    const ASKED = "그 카드 완료로 옮겨 줘";

    async function siaWithCard(prompt?: string) {
      const todos = new FakeTodos();
      await todos.apply({ type: "card-create", title: "환불 버그" }, "user");
      const { runner, post, call, sent, registry, orchestration } = setup(todos);
      await listen(runner);
      const sia: string = (await (await post("/bots/sia/wake", { ...(prompt ? { prompt } : {}), projects: [folder], knownProjects: [folder] })).json()).session.id;
      const finish = async () => !(await call(sia, "move_card", { card_id: "card-1", status_id: "st-done", person_asked: true })).isError;
      const submit = (text: string) => post(`/hooks/${sia}/UserPromptSubmit`, { prompt: text });
      const type = (text: string) => post(`/sessions/${sia}/input`, { text, submit: true });
      const stop = () => post(`/hooks/${sia}/Stop`, {});
      return { todos, post, sent, registry, orchestration, sia, finish, submit, type, stop };
    }

    it("goes through in the turn the person's chat message started, and not after that turn", async () => {
      const { todos, post, sent, finish, submit, stop } = await siaWithCard();
      await post("/bots/sia/wake", { prompt: ASKED });
      await until(() => sent.length > 0);
      await submit(ASKED);
      await stop();
      expect(await finish()).toBe(false);
      await post("/bots/sia/wake", { prompt: ASKED });
      await until(() => sent.length > 1);
      await submit(ASKED);
      expect(await finish()).toBe(true);
      expect(todos.board.cards[0]?.statusId).toBe("st-done");
    });

    it("goes through when the person's words woke 시아", async () => {
      const { finish, submit } = await siaWithCard(ASKED);
      await submit(ASKED);
      expect(await finish()).toBe(true);
    });

    it("goes through for words typed in her terminal, a long paste included", async () => {
      const { finish, submit, type } = await siaWithCard();
      await type(ASKED);
      await submit(`\n\n<pasted_content id="a1">\n${ASKED}\n</pasted_content id="a1">`);
      expect(await finish()).toBe(true);
    });

    it("is refused in a turn a daemon message started, even glued to words left in her input box", async () => {
      const { orchestration, sia, finish, submit, sent } = await siaWithCard();
      orchestration.deliver(sia, REPORT, null);
      await until(() => sent.length > 0);
      await submit(`쓰다 만 글${REPORT}`);
      expect(await finish()).toBe(false);
    });

    it("is refused when a daemon message woke 시아", async () => {
      const { finish, submit } = await siaWithCard(REPORT);
      await submit(REPORT);
      expect(await finish()).toBe(false);
    });

    it("is refused for a prompt nobody typed, such as one 시아 scheduled herself or Claude Code's own note", async () => {
      const { finish, submit, type } = await siaWithCard();
      await submit("끝난 카드를 완료로 옮기기");
      expect(await finish()).toBe(false);
      await type("");
      await submit("<task-notification>done</task-notification>");
      expect(await finish()).toBe(false);
    });
  });

  it("shows the card tools to a bot only, opens sessions under her (no conductors), and holds the limit", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "환불 버그" }, "user");
    const { runner, post, call, sessions } = setup(todos);
    await listen(runner);
    await limitSia(post, 3);
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;
    const person: string = (await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "project", root: folder, paths: [], projects: [folder] }, grants: [] } })).json()).session.id;
    const toolsOf = async (id: string) =>
      (await (await post(`/mcp/${id}`, { jsonrpc: "2.0", id: 1, method: "tools/list" })).json()).result.tools.map((tool: { name: string }) => tool.name);
    expect(await toolsOf(sia)).toEqual(expect.arrayContaining(["list_cards", "classify_card", "propose_card", "close_session", "start_session", "start_terminal", "request_worktree"]));
    expect(await toolsOf(sia)).not.toContain("start_conductor");
    expect((await call(sia, "start_conductor", { cwd: folder, prompt: "x" })).isError).toBe(true);
    expect(await toolsOf(person)).toEqual(expect.arrayContaining(["start_session", "start_terminal"]));
    expect(await toolsOf(person)).not.toContain("list_cards");
    expect((await call(person, "list_cards", {})).isError).toBe(true);

    const started = await call(sia, "start_session", { cwd: folder, prompt: "재현 테스트부터", card_id: "card-1" });
    expect(started.text).toContain("Attached to card card-1.");
    const workerId = todos.board.cards[0]?.sessionIds[0] ?? "";
    const worker = (await sessions()).find((session) => session.id === workerId);
    expect(worker?.orchestration?.conductor).toBeNull();
    expect(worker?.orchestration?.parentId).toBe(sia);

    await call(sia, "start_session", { cwd: folder, prompt: "둘" });
    await call(sia, "start_session", { cwd: folder, prompt: "셋" });
    const fourth = await call(sia, "start_session", { cwd: folder, prompt: "넷" });
    expect(fourth.isError).toBe(true);
    expect(fourth.text).toContain("limit 3");
    expect((await call(sia, "close_session", { session_id: workerId })).text).toContain("Closed");
    expect((await call(sia, "start_session", { cwd: folder, prompt: "넷" })).isError).toBe(false);
  });

  it("lets 시아 open a session and a terminal herself, links both to her, and counts only the session toward her limit", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "환불 버그" }, "user");
    const { runner, post, call, sessions, writes, orchestration } = setup(todos);
    await listen(runner);
    await limitSia(post, 3);
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;

    const started = await call(sia, "start_session", { cwd: folder, prompt: "로그만 봐 줘", card_id: "card-1" });
    expect(started.isError).toBe(false);
    expect(started.text).toContain("Attached to card card-1.");
    const workerId = todos.board.cards[0]?.sessionIds[0] ?? "";
    const worker = (await sessions()).find((session) => session.id === workerId);
    expect(worker?.kind).toBe("claude");
    expect(worker?.orchestration?.parentId).toBe(sia);
    expect(worker?.orchestration?.conductor).toBeNull();
    expect(orchestration.links().some((link) => link.from === workerId && link.to === sia && link.kind === "report")).toBe(true);

    const terminal = await call(sia, "start_terminal", { cwd: folder, command: "bun run dev" });
    expect(terminal.isError).toBe(false);
    const shell = (await sessions()).find((session) => session.kind === "shell");
    expect(shell?.orchestration?.parentId).toBe(sia);
    expect(terminal.text).toContain(shell?.id ?? "missing");
    expect(writes).toContain("bun run dev\r");
    expect(shell?.title).toBe("bun run dev");
    expect((await call(sia, "start_terminal", { cwd: "/somewhere/else" })).isError).toBe(true);

    const result = JSON.parse((await call(sia, "read_result", { session_id: shell?.id ?? "" })).text);
    expect(result).toMatchObject({ id: shell?.id, kind: "shell" });
    expect(result).toHaveProperty("recentLines");
    expect(result).not.toHaveProperty("lastAnswer");

    await call(sia, "start_session", { cwd: folder, prompt: "둘" });
    const titled = await call(sia, "start_terminal", { cwd: folder, title: "결제 로그 보기", command: "tail -f log" });
    const titledId = /Opened terminal (\S+)/.exec(titled.text)?.[1];
    expect((await sessions()).find((session) => session.id === titledId)?.title).toBe("결제 로그 보기");
    await call(sia, "start_terminal", { cwd: folder });
    const full = await call(sia, "start_session", { cwd: folder, prompt: "넷" });
    expect(full.isError).toBe(false);
    const over = await call(sia, "start_session", { cwd: folder, prompt: "다섯" });
    expect(over.isError).toBe(true);
    expect(over.text).toContain("limit 3");
    expect((await call(sia, "start_terminal", { cwd: folder })).isError).toBe(false);

    expect((await call(sia, "close_session", { session_id: shell?.id ?? "" })).text).toContain("Closed");
  });

  it("lets a conductor open a terminal linked to it, but not one whose workers only read", async () => {
    const { runner, post, call, sessions, registry, orchestration } = setup();
    await listen(runner);
    const conductorId: string = (await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "project", root: folder, paths: [], projects: [folder] } } })).json()).session.id;
    expect((await call(conductorId, "start_terminal", { cwd: folder })).isError).toBe(false);
    const shell = (await sessions()).find((session) => session.kind === "shell");
    expect(shell?.orchestration?.parentId).toBe(conductorId);
    const reader = registry.launch({ cwd: folder }).id;
    orchestration.addConductor(reader, { scope: { kind: "worktree", root: folder, paths: [folder], projects: [] }, knownProjects: [], workersReadOnly: true });
    expect((await call(reader, "start_terminal", { cwd: folder })).isError).toBe(true);
  });

  it("opens a terminal with the title it was asked for over the sessions endpoint", async () => {
    const { runner, post } = setup();
    await listen(runner);
    const opened = (await (await post("/sessions", { cwd: folder, kind: "shell", title: "COMP-763 매장 관리" })).json()).session;
    expect(opened).toMatchObject({ kind: "shell", title: "COMP-763 매장 관리" });
  });

  it("lets a bot name the topic of its turn, and only a bot", async () => {
    const { runner, post, call } = setup(new FakeTodos());
    await listen(runner);
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;
    const person: string = (await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "project", root: folder, paths: [], projects: [folder] }, grants: [] } })).json()).session.id;
    const named = await call(sia, "set_topic", { keyword: "기록", title: "새 컴퓨터로 기록 옮기기" });
    expect(named.isError).toBe(false);
    expect((await call(sia, "set_topic", { keyword: "기록", title: "  " })).isError).toBe(true);
    expect((await call(sia, "set_topic", { title: "새 컴퓨터로 기록 옮기기" })).isError).toBe(true);
    expect((await call(person, "set_topic", { keyword: "주제", title: "주제" })).isError).toBe(true);
  });

  it("shows 시아's conversations from the database it fills from her transcripts", async () => {
    const projectsDir = await mkdtemp(path.join(tmpdir(), "thread-api-"));
    const { runner, botsFolder } = setup(undefined, (folder) => new BotThreads({ openDb: () => BotDb.open(path.join(projectsDir, "bots.db")), botsFolder: folder, projectsDir }));
    await listen(runner);
    const dir = projectDirOf(`${botsFolder}/sia`, projectsDir);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "c1.jsonl"), `${JSON.stringify({ type: "user", uuid: "u1", timestamp: "2026-12-01T05:00:00Z", message: { role: "user", content: "보리 기억해 줘" } })}\n`);
    const base = `http://127.0.0.1:${PORT}`;
    const thread = await (await fetch(`${base}/bots/sia/thread`)).json();
    expect(thread).toMatchObject({ ok: true, segments: [{ id: "c1", cause: "person", firstPrompt: "보리 기억해 줘" }] });
    expect((await fetch(`${base}/bots/nobody/thread`)).status).toBe(404);
    const found = await (await fetch(`${base}/bots/sia/thread/search?q=${encodeURIComponent("보리")}`)).json();
    expect(found).toMatchObject({ ok: true, hits: [{ messageId: "u1:prompt", segmentId: "c1", role: "person" }] });
    expect(await (await fetch(`${base}/bots/sia/thread/search?q=`)).json()).toEqual({ ok: true, hits: [] });
    await rm(projectsDir, { recursive: true, force: true });
  });

  it("answers a side question about a passage of 시아's chat and sends its conclusion into her conversation", async () => {
    const projectsDir = await mkdtemp(path.join(tmpdir(), "asks-api-"));
    const answers = ["결제일부터 세요.", "부분 환불 7일은 결제일부터예요."];
    const askedIn: string[] = [];
    const askRun: AskRun = async (_args, cwd) => {
      askedIn.push(cwd);
      return { ok: true, text: answers.shift() ?? "" };
    };
    const { runner, botsFolder, commands } = setup(undefined, (folder) => new BotThreads({ openDb: () => BotDb.open(path.join(projectsDir, "bots.db")), botsFolder: folder, projectsDir }), askRun);
    await listen(runner);
    const dir = projectDirOf(`${botsFolder}/sia`, projectsDir);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "c1.jsonl"), `${JSON.stringify({ type: "user", uuid: "u1", timestamp: "2026-12-01T05:00:00Z", message: { role: "user", content: "부분 환불은 7일 안에만 돼요" } })}\n`);
    const base = `http://127.0.0.1:${PORT}`;
    const send = (route: string, body: unknown) => fetch(`${base}${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

    const created = await (await send("/bots/sia/asks", { segmentId: "c1", messageId: "u1:prompt", quote: "7일 안에만", question: "언제부터?" })).json();
    expect(created).toMatchObject({ ok: true, thread: { messageId: "u1:prompt", quote: "7일 안에만" } });
    const askId: string = created.thread.id;
    const answered = async () => (await (await fetch(`${base}/bots/sia/asks`)).json()).threads?.[0]?.turns?.[0]?.answer;
    for (let attempt = 0; attempt < 50 && (await answered()) !== "결제일부터 세요."; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await answered()).toBe("결제일부터 세요.");
    const drafted = await (await send(`/bots/sia/asks/${askId}/draft`, {})).json();
    expect(drafted.thread.conclusion).toBe("부분 환불 7일은 결제일부터예요.");
    expect(askedIn.every((cwd) => cwd === path.join(botsFolder, "sia", "asks"))).toBe(true);
    const sent = await (await send(`/bots/sia/asks/${askId}/send`, { text: "7일은 결제일부터." })).json();
    expect(sent.thread.sentAt).toEqual(expect.any(Number));
    expect(commands.at(-1)?.prompt).toContain("결론: 7일은 결제일부터.");
    expect((await send("/bots/sia/asks", { segmentId: "c1", messageId: "u1:prompt", quote: "", question: "" })).status).toBe(400);
    expect((await send("/bots/sia/asks/nope/turns", { question: "?" })).status).toBe(400);
    await rm(projectsDir, { recursive: true, force: true });
  });

  it("remembers which work 시아 handed to which session, named after its card", async () => {
    const projectsDir = await mkdtemp(path.join(tmpdir(), "workers-api-"));
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "환불 버튼", worktreePath: folder }, "user");
    const { runner, post, call } = setup(todos, (botsFolder) => new BotThreads({ openDb: () => BotDb.open(path.join(projectsDir, "bots.db")), botsFolder, projectsDir }));
    await listen(runner);
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;
    await call(sia, "start_session", { cwd: folder, prompt: "테스트부터", card_id: "card-1" });
    await call(sia, "start_session", { cwd: folder, prompt: "조사만" });
    const workers = await (await fetch(`http://127.0.0.1:${PORT}/bots/sia/workers`)).json();
    expect(workers.ok).toBe(true);
    expect(workers.workers.map((worker: { label: string; cardId: string | null; prompt: string }) => [worker.label, worker.cardId, worker.prompt])).toEqual([
      ["환불 버튼", "card-1", "테스트부터"],
      [path.basename(folder), null, "조사만"],
    ]);
    await rm(projectsDir, { recursive: true, force: true });
  });

  it("lets only 시아 ask to continue in a fresh conversation after her turn", async () => {
    const { runner, post, call } = setup();
    await listen(runner);
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;
    const person: string = (await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "project", root: folder, paths: [], projects: [folder] }, grants: [] } })).json()).session.id;
    const toolsOf = async (id: string) =>
      (await (await post(`/mcp/${id}`, { jsonrpc: "2.0", id: 1, method: "tools/list" })).json()).result.tools.map((tool: { name: string }) => tool.name);
    expect(await toolsOf(sia)).toContain("start_new_session");
    expect(await toolsOf(person)).not.toContain("start_new_session");
    expect((await call(person, "start_new_session", { handoff: "x" })).isError).toBe(true);
    expect((await call(sia, "start_new_session", {})).isError).toBe(true);
    expect((await call(sia, "start_new_session", { handoff: "PR 정리 끝, 리뷰 답은 내일" })).text).toContain("after this turn");
  });

  it("starts an approved card by its kind: a session under sia that only reads, or the flow template", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "결제 로그 조사", worktreePath: folder }, "user");
    await todos.apply({ type: "card-update", cardId: "card-1", kind: "research" }, "user");
    await todos.apply({ type: "card-create", title: "환불 버튼", worktreePath: folder }, "user");
    await todos.apply({ type: "card-update", cardId: "card-2", kind: "implement" }, "user");
    await todos.apply({ type: "card-create", title: "종류 없음", worktreePath: folder }, "user");
    const { runner, post, commands, sessions } = setup(todos);
    await listen(runner);

    const research = await post("/bots/sia/dispatch", { cardId: "card-1" });
    expect(research.status).toBe(200);
    const card = todos.board.cards.find((each) => each.id === "card-1");
    expect(card).toMatchObject({ assignee: "sia" });
    expect(card?.sessionIds).toHaveLength(1);
    const listed = await sessions();
    const sia = listed.find((session) => session.orchestration?.conductor?.bot === "sia");
    const worker = listed.find((session) => session.id === card?.sessionIds[0]);
    expect(worker?.orchestration?.parentId).toBe(sia?.id);
    expect(worker?.orchestration?.conductor).toBeNull();
    expect(commands.find((command) => command.prompt?.includes("결제 로그 조사"))?.disallowedTools).toEqual(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

    expect((await post("/bots/sia/dispatch", { cardId: "card-2" })).status).toBe(200);
    const implement = todos.board.cards.find((each) => each.id === "card-2");
    expect(implement?.sessionIds).toHaveLength(1);
    expect(implement?.activity.some((line) => line.text.includes("flow 흐름"))).toBe(true);

  });

  it("hands a card sia cannot start by itself to sia's session instead of refusing: no kind, no worktree, or a person's task", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "종류 없음", worktreePath: folder }, "user");
    await todos.apply({ type: "card-create", title: "워크트리 없음" }, "user");
    await todos.apply({ type: "card-update", cardId: "card-2", kind: "implement" }, "user");
    await todos.apply({ type: "card-create", title: "회의 준비", worktreePath: folder }, "user");
    await todos.apply({ type: "card-update", cardId: "card-3", kind: "human" }, "user");
    const { runner, post, sent, sessions } = setup(todos);
    await listen(runner);

    for (const [cardId, missing] of [["card-1", "종류"], ["card-2", "워크트리"], ["card-3", "사람이 할 일"]] as const) {
      const handed = await post("/bots/sia/dispatch", { cardId });
      expect(handed.status).toBe(200);
      const sia = (await sessions()).find((session) => session.orchestration?.conductor?.bot === "sia");
      const card = todos.board.cards.find((each) => each.id === cardId);
      expect(card).toMatchObject({ assignee: "sia" });
      expect(card?.sessionIds).toContain(sia?.id);
      await post(`/hooks/${sia?.id}/Stop`, { last_assistant_message: "ok" });
      await until(() => sent.some((message) => message.text.includes(cardId) && message.text.includes(missing)));
      expect(sent.filter((message) => message.text.includes(cardId)).map((message) => message.id)).toContain(sia?.id);
    }
  });

  it("wakes sia to read Slack when the person presses 'check now'", async () => {
    const { runner, post, commands } = setup();
    await listen(runner);
    expect((await post("/bots/sia/check", {})).status).toBe(200);
    expect(commands.some((command) => command.prompt?.includes("'check now'"))).toBe(true);
    expect((await post("/bots/nobody/check", {})).status).toBe(404);
  });

  it("creates and removes any sia over the daemon, closing her open session", async () => {
    const { runner, post, sessions } = setup();
    await listen(runner);
    const base = `http://127.0.0.1:${PORT}`;
    const sia = (await (await fetch(`${base}/bots`)).json()).bots[0];
    const made = await post("/bots/new", { ...sia, id: "compose", name: "컴포즈" });
    expect(made.status).toBe(200);
    expect((await post("/bots/new", { ...sia, id: "compose", name: "컴포즈" })).status).toBe(409);
    const awake: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;
    expect((await fetch(`${base}/bots/sia`, { method: "DELETE" })).status).toBe(200);
    expect((await sessions()).find((session) => session.id === awake)?.status ?? "exited").toBe("exited");
    expect((await fetch(`${base}/bots/ghost`, { method: "DELETE" })).status).toBe(404);
  });

  it("starts a card with the sia named as its assignee, and refuses a sia that does not exist", async () => {
    const todos = new FakeTodos();
    await todos.apply({ type: "card-create", title: "컴포즈 버그", worktreePath: folder }, "user");
    await todos.apply({ type: "card-update", cardId: "card-1", kind: "research", assignee: "compose" }, "user");
    await todos.apply({ type: "card-create", title: "유령", worktreePath: folder }, "user");
    await todos.apply({ type: "card-update", cardId: "card-2", kind: "research", assignee: "ghost" }, "user");
    const { runner, post, sessions } = setup(todos);
    await listen(runner);
    const sia = (await (await fetch(`http://127.0.0.1:${PORT}/bots`)).json()).bots[0];
    await post("/bots/new", { ...sia, id: "compose", name: "컴포즈" });

    expect((await post("/cards/dispatch", { cardId: "card-1" })).status).toBe(200);
    expect(todos.board.cards.find((card) => card.id === "card-1")?.assignee).toBe("compose");
    expect((await sessions()).some((session) => session.orchestration?.conductor?.bot === "compose")).toBe(true);
    const refused = await post("/cards/dispatch", { cardId: "card-2" });
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toBe("담당 시아 ghost를 찾지 못했어요");
  });

  it("lets a sia list the others and hand work to one, waking her, until the same work comes round a third time", async () => {
    const { runner, post, call, commands } = setup();
    await listen(runner);
    const base = (await (await fetch(`http://127.0.0.1:${PORT}/bots`)).json()).bots[0];
    await post("/bots/new", { ...base, id: "compose", name: "컴포즈", role: "컴포즈 구현", scopeProjects: ["/code/compose"] });
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;

    const listed = await call(sia, "list_sias", {});
    expect(listed.text).toContain("compose");
    expect(listed.text).toContain("컴포즈 구현");

    const first = await call(sia, "hand_off", { bot_id: "compose", brief: "환불 버튼 고치기", card_id: "card-9" });
    expect(first.isError).toBe(false);
    expect(commands.some((command) => command.prompt?.includes("환불 버튼 고치기") && command.prompt.includes("sia"))).toBe(true);
    const id = first.text.match(/handoff ([\w-]+)/)?.[1] ?? "";
    expect(id).not.toBe("");
    expect((await call(sia, "hand_off", { bot_id: "compose", brief: "다시", handoff_id: id })).isError).toBe(false);
    const third = await call(sia, "hand_off", { bot_id: "compose", brief: "또", handoff_id: id });
    expect(third.isError).toBe(true);
    expect(third.text).toContain("ask the person");
    expect((await call(sia, "hand_off", { bot_id: "ghost", brief: "x" })).isError).toBe(true);
  });

  it("opens any number of sessions while no limit is on, and holds the whole app's limit once the person turns it on", async () => {
    const { runner, post, call } = setup();
    await listen(runner);
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;
    for (const prompt of ["하나", "둘", "셋", "넷", "다섯"]) expect((await call(sia, "start_session", { cwd: folder, prompt })).isError).toBe(false);
    expect((await post("/bots/limits", { totalLimit: 5 })).status).toBe(200);
    const over = await call(sia, "start_session", { cwd: folder, prompt: "여섯" });
    expect(over.isError).toBe(true);
    expect(over.text).toContain("app-wide limit 5");
    expect((await call(sia, "start_terminal", { cwd: folder })).isError).toBe(false);
    expect((await (await fetch(`http://127.0.0.1:${PORT}/bots/limits`)).json()).totalLimit).toBe(5);
  });

  it("creates a worktree a sia asks for at once, by approving her request on the app", async () => {
    const todos = new FakeTodos();
    const { runner, post, call } = setup(todos);
    await listen(runner);
    const sia: string = (await (await post("/bots/sia/wake", { projects: [folder], knownProjects: [folder] })).json()).session.id;
    const asked = await call(sia, "request_worktree", { project: folder, branch: "feat/x", reason: "새 기능" });
    expect(asked.isError).toBe(false);
    expect(asked.text).toContain("created at once");
    await until(() => todos.actions.length > 0);
    expect(todos.actions[0]).toMatchObject({ type: "answer-worktree-request", terminalHandle: sia, approve: true });
  });

  it("refuses a bot it does not know", async () => {
    const { runner, post } = setup();
    await listen(runner);
    expect((await post("/bots/nobody/wake", {})).status).toBe(404);
  });
});

describe("conductor over the runner server", () => {
  it("launches a conductor, opens a worker without permission prompts through MCP, and routes its reports back", async () => {
    const { runner, sent, commands, post, call, sessions } = setup();
    await listen(runner);

    const launched = await (await post("/sessions", { cwd: folder, prompt: "plan", conductor: { scope: { kind: "project", root: folder, paths: [], projects: [folder] } } })).json();
    const conductorId: string = launched.session.id;
    expect(commands[0]?.args).toEqual(["conductor"]);
    expect(launched.session.orchestration.conductor.scope.projects).toEqual([folder]);

    const init = await (await post(`/mcp/${conductorId}`, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json();
    expect(init.result.serverInfo.name).toBe("sia");
    expect(init.result.instructions).toContain("report");
    expect(init.result.instructions).not.toContain("permission");
    const listed = await (await post(`/mcp/${conductorId}`, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
    const tools = listed.result.tools.map((tool: { name: string }) => tool.name);
    expect(tools).toEqual(expect.arrayContaining(["start_session", "render_ui"]));
    expect(tools).not.toContain("answer_permission");
    expect((await post(`/mcp/${conductorId}`, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);

    expect((await call(conductorId, "start_session", { cwd: "/somewhere/else", prompt: "x" })).isError).toBe(true);
    const started = await call(conductorId, "start_session", { cwd: folder, prompt: "run the tests" });
    expect(started.isError).toBe(false);
    const worker = (await sessions()).find((session) => session.id !== conductorId);
    const workerId = worker?.id ?? "";
    expect(worker?.orchestration?.parentId).toBe(conductorId);
    expect(worker?.permissionMode).toBe("bypassPermissions");

    await post(`/hooks/${conductorId}/Stop`, {});
    const response = await post(`/hooks/${workerId}/PermissionRequest`, { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "어느 브랜치로 할까요?", header: "브랜치", options: [{ label: "main" }, { label: "develop" }] }] } });
    expect(await response.json()).toEqual({});
    await until(() => sent.length > 0);
    expect(sent[0]).toEqual({ id: conductorId, text: expect.stringContaining(`세션 ${workerId}`) });
    expect(sent[0]?.text).toContain("사람의 답을 기다려요");

    await post(`/hooks/${conductorId}/UserPromptSubmit`, {});
    await post(`/hooks/${conductorId}/Stop`, {});
    await post(`/hooks/${workerId}/Stop`, { last_assistant_message: "all 12 tests pass" });
    await until(() => sent.length > 1);
    expect(sent[1]).toEqual({ id: conductorId, text: expect.stringContaining("all 12 tests pass") });
  });

  it("gives a session a person opened render_ui and the tools that open sessions and terminals beside it", async () => {
    const { runner, registry, post, call, sessions } = setup();
    await listen(runner);
    const plain = registry.launch({ cwd: folder });
    const listed = await (await post(`/mcp/${plain.id}`, { jsonrpc: "2.0", id: 1, method: "tools/list" })).json();
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(["render_ui", "start_session", "start_terminal", "read_result", "close_terminal", "list_simulators", "show_simulator"]);
    expect((await call(plain.id, "start_terminal", { cwd: folder, command: "bun run build" })).isError).toBe(false);
    const shell = (await sessions()).find((session) => session.kind === "shell");
    expect(shell?.orchestration?.parentId).toBe(plain.id);
    expect((await call(plain.id, "request_worktree", { branch: "feat/x", reason: "r" })).isError).toBe(true);
  });

  it("reuses and closes the terminals of a plain session and of a conductor, and says which it did", async () => {
    const { runner, registry, orchestration, post, call, writes, finishNewestShell } = setup();
    await listen(runner);
    const plain = registry.launch({ cwd: folder }).id;
    const conductor: string = (await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "project", root: folder, paths: [], projects: [folder] } } })).json()).session.id;
    for (const id of [plain, conductor]) {
      const opened = await call(id, "start_terminal", { cwd: folder, command: "bun test" });
      const terminal = /^Opened terminal (\S+)/.exec(opened.text)?.[1] ?? "";
      expect(registry.get(terminal)?.kind).toBe("shell");
      finishNewestShell();
      const again = await call(id, "start_terminal", { cwd: folder, command: "bun run build", title: "빌드" });
      expect(again.text).toMatch(new RegExp(`^Reused terminal ${terminal} `));
      expect(registry.get(terminal)?.title).toBe("빌드");
      expect(writes.slice(-2)).toEqual(["bun test\r", "bun run build\r"]);

      const persons: string = (await (await post("/sessions", { cwd: folder, kind: "shell" })).json()).session.id;
      orchestration.connect(id, persons, "delegate");
      expect((await call(id, "close_terminal", { session_id: persons })).isError).toBe(true);
      expect((await call(id, "close_terminal", { session_id: terminal })).text).toContain("Closed");
      expect(registry.get(terminal)).toBeNull();
      expect(registry.get(persons)).not.toBeNull();
    }
  });

  it("tells a session whether its terminal's command is done", async () => {
    const { runner, registry, call, finishNewestShell } = setup();
    await listen(runner);
    const plain = registry.launch({ cwd: folder }).id;
    const id = /terminal (\S+)/.exec((await call(plain, "start_terminal", { cwd: folder, command: "bun test" })).text)?.[1] ?? "";
    finishNewestShell();
    expect(JSON.parse((await call(plain, "read_result", { session_id: id })).text).shell).toMatchObject({ running: null, lastExit: { code: 0 } });
  });

  it("closes a session's resting terminal with it, and takes a request to close that terminal too as done", async () => {
    const { runner, registry, call, finishNewestShell } = setup();
    await listen(runner);
    const plain = registry.launch({ cwd: folder }).id;
    await call(plain, "start_terminal", { cwd: folder, command: "bun test" });
    const terminal = registry.list().find((session) => session.kind === "shell")?.id ?? "";
    finishNewestShell();
    const remove = async (id: string) => (await fetch(`http://127.0.0.1:${PORT}/sessions/${id}`, { method: "DELETE" })).status;
    expect(await remove(plain)).toBe(200);
    expect(registry.get(terminal)).toBeNull();
    expect(await remove(terminal)).toBe(200);
    expect(await remove("never-was")).toBe(404);
  });

  it("holds a worktree request until the dashboard settles it", async () => {
    const { runner, sent, post, call, sessions } = setup();
    await listen(runner);
    const launched = await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "worktree", root: folder, paths: [] } } })).json();
    const id: string = launched.session.id;
    expect((await call(id, "request_worktree", { branch: "feat/split", reason: "parallel work" })).isError).toBe(false);
    const request = (await sessions())[0]?.orchestration?.conductor?.worktreeRequest;
    expect(request?.branch).toBe("feat/split");
    expect((await post(`/conductors/${id}/worktree`, { requestId: request?.id, path: "/tmp/feat-split" })).status).toBe(200);
    expect((await sessions())[0]?.orchestration?.conductor?.scope.paths).toContain("/tmp/feat-split");
    expect(sent.at(-1)?.text).toContain("/tmp/feat-split");
  });
  it("runs an app conductor in its own folder and asks the person before reaching another project", async () => {
    const { runner, post, call, sessions } = setup();
    await listen(runner);
    const launched = await (
      await post("/sessions", { cwd: "/", conductor: { scope: { kind: "app", root: "/", paths: [], projects: [] }, knownProjects: [folder] } })
    ).json();
    const id: string = launched.session.id;
    expect(launched.session.cwd).toBe("/tmp/agent-control-test-conductor");
    expect(launched.session.orchestration.conductor.scope.root).toBe("/tmp/agent-control-test-conductor");
    expect((await call(id, "start_session", { cwd: folder, prompt: "x" })).isError).toBe(true);
    expect(JSON.parse((await call(id, "list_projects", {})).text).others).toEqual([folder]);
    expect((await call(id, "request_worktree", { branch: "feat/x", reason: "r" })).isError).toBe(true);

    expect((await call(id, "request_project", { project: folder, reason: "fix the build" })).isError).toBe(false);
    const request = (await sessions())[0]?.orchestration?.conductor?.projectRequest;
    expect(request?.path).toBe(folder);
    expect((await post(`/conductors/${id}/project`, { requestId: request?.id, path: folder })).status).toBe(200);
    expect((await call(id, "start_session", { cwd: folder, prompt: "x" })).isError).toBe(false);
    expect((await call(id, "request_worktree", { branch: "feat/x", reason: "r" })).isError).toBe(false);
    expect((await sessions()).find((session) => session.id === id)?.orchestration?.conductor?.worktreeRequest?.project).toBe(folder);
  });

  it("makes a worktree conductor's request in its own project even when it has another project", async () => {
    const { runner, post, call, sessions } = setup();
    await listen(runner);
    const launched = await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "worktree", root: folder, paths: [], projects: ["/other"] } } })).json();
    const id: string = launched.session.id;
    expect((await call(id, "request_worktree", { branch: "feat/x", reason: "r" })).isError).toBe(false);
    expect((await sessions())[0]?.orchestration?.conductor?.worktreeRequest?.project).toBeNull();
  });

  it("lists its worktrees and opens the first worker in a requested worktree without permission prompts", async () => {
    const { runner, post, call, sessions } = setup();
    await listen(runner);
    const launched = await (await post("/sessions", { cwd: folder, conductor: { scope: { kind: "worktree", root: folder, paths: [] } } })).json();
    const id: string = launched.session.id;
    expect(JSON.parse((await call(id, "list_worktrees", {})).text)).toEqual([{ path: folder, sessions: 0 }]);

    await call(id, "request_worktree", { branch: "feat/split", reason: "parallel work", prompt: "write the parser" });
    const request = (await sessions())[0]?.orchestration?.conductor?.worktreeRequest;
    expect(request?.prompt).toBe("write the parser");
    await post(`/conductors/${id}/worktree`, { requestId: request?.id, path: folder });
    const worker = (await sessions()).find((session) => session.id !== id);
    expect(worker?.orchestration?.parentId).toBe(id);
    expect(worker?.orchestration?.links).toEqual([expect.objectContaining({ kind: "report", to: id })]);
    expect(worker?.permissionMode).toBe("bypassPermissions");
  });
});
