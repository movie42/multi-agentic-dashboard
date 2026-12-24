import { mkdir, readFile, stat } from "node:fs/promises";
import http from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type { DaemonInfo } from "../src/common/appStatus/types.ts";
import { CONDUCTOR_SCOPE_KINDS, LINK_KINDS, type ConductorLaunch } from "../src/common/orchestration/types.ts";
import {
  RUNNER_HOOK_EVENTS,
  type RunnerHookEvent,
  type RunnerLaunchRequest,
  type SessionsMessage,
  type TerminalClientMessage,
  type TerminalServerMessage,
} from "../src/common/runner/types.ts";
import { callerOf } from "./guard.ts";
import type { SimulatorAccess } from "./canvas/simulatorTools.ts";
import { handoffText } from "./canvas/canvasFlow.ts";
import { handleMcpMessage, type ConductorToolDeps } from "./orchestration/conductorMcp.ts";
import { lastAnswerOf } from "./orchestration/lastAnswer.ts";
import { WorkerHandoff } from "./session/WorkerHandoff.ts";
import { handoffPercentOf } from "../src/common/handoff/worker.ts";
import { waitingText, type Orchestration } from "./orchestration/Orchestration.ts";
import { handleJudgeMessage } from "./templates/judgeMcp.ts";
import { withUiTool } from "./ui/uiMcp.ts";
import { slackCheckPrompt } from "./bots/slackCheck.ts";
import { botForCard } from "../src/common/bots/pick.ts";
import { totalLimitOf, type BotDefinition } from "../src/common/bots/types.ts";
import type { RunnerSession, SecretRef } from "../src/common/runner/types.ts";
import { SessionTerminals } from "./session/SessionTerminals.ts";
import { handleSessionMessage, type SessionToolDeps } from "./session/sessionTools.ts";
import { projectWorktreeLister } from "./orchestration/projectWorktrees.ts";
import { tooLongMessage } from "../src/common/actions/limits.ts";
import { templateOf, templateTooLong } from "../src/common/templates/types.ts";
import { pasteOf } from "./session/paste.ts";
import type { TemplateRuns } from "./templates/TemplateRuns.ts";
import type { TemplateStore } from "./templates/TemplateStore.ts";
import type { BotStore } from "./bots/BotStore.ts";
import { BotWaker } from "./bots/BotWaker.ts";
import type { BotThreads } from "./bots/BotThreads.ts";
import { AskError, BotAsks, type AskRun } from "./bots/BotAsks.ts";
import type { BotWorker } from "./bots/BotDb.ts";
import { botHomeOf } from "./bots/botHome.ts";
import { CardFacts } from "./bots/cardFacts.ts";
import { DispatchError, Dispatcher } from "./bots/dispatch.ts";
import type { TodoAccess } from "./bots/todoClient.ts";
import { DICTATION_HANDLE, type Dictation } from "./session/Dictation.ts";
import { canSendBack, hookOutput, RESEND_MESSAGE, answerOf, permissionInputOf } from "./session/permissions.ts";
import { parseStatusLine } from "./session/statusLine.ts";
import type { SessionRegistry } from "./session/SessionRegistry.ts";

export interface RunnerServerOptions {
  registry: SessionRegistry;
  orchestration: Orchestration;
  runs: TemplateRuns;
  templates: TemplateStore;
  dictation: Dictation;
  port: number;
  allowedOrigins: readonly string[];
  /** Where a conductor opened outside any project runs; created on first use. */
  appConductorFolder: string;
  bots: BotStore;
  /** Each bot runs in its own folder under this one. */
  botsFolder: string;
  /** The to-do board on the app server; bots read and write cards through it. */
  todos?: TodoAccess;
  /** Bots' conversations in the database, filled from their transcripts; the daemon is its only reader and writer. */
  threads?: BotThreads;
  /** Runs the one-off read-only Claude that answers side questions about a bot's chat. */
  askRun?: AskRun;
  info?: () => DaemonInfo;
  readAnswer?: (body: unknown) => Promise<string | null>;
  /** Every worktree of the git project a folder belongs to; git is asked when left out. */
  worktreesOf?: (folder: string) => Promise<string[]>;
  /** The project folders registered on the dashboard; a session may open sessions and terminals in any of them. */
  projects?: () => Promise<string[]>;
  /** Records a folder as trusted in Claude Code's config; sias' sessions open in folders made for them. */
  trustFolder?: (folder: string) => Promise<unknown>;
  /** The iOS simulators sessions and sias show on the canvas. */
  simulators?: SimulatorAccess;
  /** The canvas file: a canvas agent's answer goes into its notes, and read_canvas reads its links. */
  canvas?: {
    /** `picked` is the branch a judge chose this turn, or null. */
    afterTurn: (id: string, answer: string, picked: string | null) => Promise<void>;
    /** The branch labels a canvas judge picks from. */
    branchesOf: (id: string) => Promise<string[]>;
    read: (id: string) => Promise<string | null>;
    /** A person, not the daemon, wrote the prompt a session just took. */
    personPrompted: (id: string) => void;
  };
  /** Moves worker sessions into fresh ones before auto-compact; one made here, without saving, when left out. */
  workerHandoff?: WorkerHandoff;
}

export interface RunnerServer {
  server: http.Server;
  broadcast(message: SessionsMessage): void;
  dispatcher: Dispatcher | null;
  /** Wakes a sia to read her watch list, or gives the request to her open session. */
  checkNow(bot: BotDefinition): Promise<RunnerSession>;
}

const MAX_BODY = 16 * 1024 * 1024;
const SUBMIT_DELAY_MS = 300;
const SESSION_PATH = /^\/sessions\/([^/]+)$/;
const INPUT_PATH = /^\/sessions\/([^/]+)\/input$/;
const SCREEN_PATH = /^\/sessions\/([^/]+)\/screen$/;
const HANDOFF_PATH = /^\/sessions\/([^/]+)\/handoff$/;
const WORKER_HANDOFF_PATH = /^\/sessions\/([^/]+)\/worker-handoff$/;
const LOG_PATH = /^\/sessions\/([^/]+)\/log$/;
const DEFAULT_LOG_LINES = 200;
const MAX_LOG_LINES = 5000;
const TERMINAL_PATH = /^\/sessions\/([^/]+)\/terminal$/;
const SESSION_ID = /^[A-Za-z0-9-]{1,64}$/;
const HOOK_PATH = /^\/hooks\/([^/]+)\/([A-Za-z]+)$/;
const STATUSLINE_PATH = /^\/statusline\/([^/]+)$/;
const PERMISSION_PATH = /^\/sessions\/([^/]+)\/permission$/;
const MCP_PATH = /^\/mcp\/([^/]+)$/;
const LINK_PATH = /^\/links\/([^/]+)$/;
const LINK_RESUME_PATH = /^\/links\/([^/]+)\/resume$/;
const WORKTREE_REQUEST_PATH = /^\/conductors\/([^/]+)\/worktree$/;
const PROJECT_REQUEST_PATH = /^\/conductors\/([^/]+)\/project$/;
const TEMPLATE_PATH = /^\/templates\/([^/]+)$/;
const RUN_PATH = /^\/runs\/([^/]+)$/;
const RUN_ACTION_PATH = /^\/runs\/([^/]+)\/(start|continue|retry|stop)$/;
const BOT_WAKE_PATH = /^\/bots\/([^/]+)\/wake$/;
const BOT_DISPATCH_PATH = /^\/bots\/([^/]+)\/dispatch$/;
const BOT_CHECK_PATH = /^\/bots\/([^/]+)\/check$/;
const BOT_PATH = /^\/bots\/([a-z][a-z0-9-]{0,31})$/;
const BOT_THREAD_PATH = /^\/bots\/([^/]+)\/thread$/;
const BOT_ASKS_PATH = /^\/bots\/([^/]+)\/asks$/;
const BOT_WORKERS_PATH = /^\/bots\/([^/]+)\/workers$/;
const BOT_ASK_ACTION_PATH = /^\/bots\/([^/]+)\/asks\/([^/]+)\/(turns|draft|send)$/;
const BOT_THREAD_SEARCH_PATH = /^\/bots\/([^/]+)\/thread\/search$/;

function isHookEvent(value: string): value is RunnerHookEvent {
  return RUNNER_HOOK_EVENTS.some((event) => event === value);
}

async function readBody(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    if (chunks.reduce((total, part) => total + part.length, 0) > MAX_BODY) throw new Error("body too large");
  }
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function field(body: unknown, key: string): unknown {
  return typeof body === "object" && body !== null ? Reflect.get(body, key) : undefined;
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

const absoluteFolders = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.startsWith("/")) : [];

export function conductorLaunchOf(value: unknown): ConductorLaunch | null {
  const scope = field(value, "scope");
  const kind = CONDUCTOR_SCOPE_KINDS.find((item) => item === field(scope, "kind"));
  const root = field(scope, "root");
  const paths = field(scope, "paths");
  if (!kind) return null;
  if (typeof root !== "string" || !root.startsWith("/") || !Array.isArray(paths)) return null;
  const folders = absoluteFolders(paths);
  return {
    // A worktree conductor's own folder is always in reach; a project or app conductor reaches folders through its projects.
    scope: { kind, root, paths: kind !== "worktree" || folders.includes(root) ? folders : [root, ...folders], projects: [...new Set(absoluteFolders(field(scope, "projects")))] },
    knownProjects: absoluteFolders(field(value, "knownProjects")),
  };
}

/** A terminal title longer than this is cut, so a pasted paragraph never becomes a box title. */
const MAX_TITLE = 120;
/** A model or effort reaches the command line as one argument, so only a plain name is taken. */
const PLAIN_NAME = /^[a-z0-9][a-z0-9.-]{0,39}$/;
const SECRET_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

/** A canvas agent's secret references; anything that is not a note id and a variable name is dropped. */
function secretRefsOf(value: unknown): SecretRef[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const item = field(entry, "item");
    const key = field(entry, "key");
    return typeof item === "string" && item.length > 0 && item.length <= 100 && typeof key === "string" && SECRET_KEY.test(key) ? [{ item, key }] : [];
  });
}

export function launchRequestOf(body: unknown, homeDir: string): RunnerLaunchRequest | null {
  const asked = field(body, "cwd");
  // A page cannot know the home folder's path, so a terminal opened outside any project asks for "~".
  const cwd = asked === "~" ? homeDir : asked;
  const prompt = field(body, "prompt");
  const resumeSessionId = field(body, "resumeSessionId");
  const kind = field(body, "kind");
  const title = field(body, "title");
  const conductor = conductorLaunchOf(field(body, "conductor"));
  const model = field(body, "model");
  const effort = field(body, "effort");
  const harness = field(body, "harness");
  const secrets = secretRefsOf(field(body, "secrets"));
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return null;
  return {
    cwd,
    kind: kind === "shell" ? "shell" : "claude",
    ...(kind === "shell" && typeof title === "string" && title.trim() ? { title: title.trim().slice(0, MAX_TITLE) } : {}),
    ...(typeof prompt === "string" && prompt.trim() ? { prompt } : {}),
    ...(typeof resumeSessionId === "string" && SESSION_ID.test(resumeSessionId) ? { resumeSessionId } : {}),
    ...(conductor && kind !== "shell" ? { conductor } : {}),
    ...(kind !== "shell" && typeof model === "string" && PLAIN_NAME.test(model) ? { model } : {}),
    ...(kind !== "shell" && typeof effort === "string" && PLAIN_NAME.test(effort) ? { effort } : {}),
    ...(kind !== "shell" && typeof harness === "string" && harness.trim() ? { harness } : {}),
    ...(kind !== "shell" && secrets.length > 0 ? { secrets } : {}),
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseClientMessage(raw: string): TerminalClientMessage | null {
  try {
    const value: unknown = JSON.parse(raw);
    const type = field(value, "type");
    const data = field(value, "data");
    const cols = field(value, "cols");
    const rows = field(value, "rows");
    if (type === "input" && typeof data === "string") return { type, data };
    if (type === "resize" && typeof cols === "number" && typeof rows === "number") return { type, cols, rows };
    return null;
  } catch {
    return null;
  }
}

function send(socket: WebSocket, message: TerminalServerMessage | SessionsMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

export function createRunnerServer({
  registry,
  orchestration,
  runs,
  templates,
  dictation,
  port,
  allowedOrigins,
  appConductorFolder,
  bots,
  botsFolder,
  todos,
  threads,
  askRun,
  info,
  readAnswer = lastAnswerOf,
  trustFolder,
  worktreesOf = projectWorktreeLister(),
  projects,
  canvas,
  simulators,
  workerHandoff = new WorkerHandoff({
    orchestration,
    get: (id) => registry.get(id),
    launch: (request) => registry.launch(request),
    close: (id) => registry.close(id),
    screen: (id) => registry.screen(id),
    readFile: (file) => readFile(file, "utf8").catch(() => null),
    percent: handoffPercentOf(process.env.SIA_WORKER_HANDOFF_PERCENT),
  }),
}: RunnerServerOptions): RunnerServer {
  const sockets = new WebSocketServer({ noServer: true });
  const watchers = new Set<WebSocket>();
  /** Sessions whose command already went back to the agent this turn, so it cannot loop. */
  const sentBack = new Set<string>();
  const view = () => workerHandoff.decorate(orchestration.decorate(registry.list()));
  const terminals = new SessionTerminals({ registry, orchestration });
  const toolDeps: ConductorToolDeps = {
    orchestration,
    list: () => registry.list(),
    get: (id) => registry.get(id),
    launch: (request) => registry.launch(request),
    isDirectory,
    ...(todos ? { todos } : {}),
    ...(simulators ? { simulators } : {}),
    close: (id) => registry.close(id),
    terminals,
    log: (id, lines) => registry.log(id, lines),
    workerLimit: async (botId) => (await bots.get(botId))?.workerLimit ?? null,
    totalLimit: () => bots.totalLimit(),
  };
  /** A judge's branches: labelled lines between sessions, and the labels on its canvas arrows. */
  const branchesOf = async (id: string): Promise<string[]> => [...new Set([...orchestration.branchesOf(id), ...((await canvas?.branchesOf(id)) ?? [])])];
  const sessionDeps: SessionToolDeps = {
    get: (id) => registry.get(id),
    launch: (request) => registry.launch(request),
    connect: (from, to, kind) => void orchestration.connect(from, to, kind),
    parentOf: (id) => orchestration.parentOf(id),
    lastAnswer: (id) => orchestration.lastAnswer(id),
    terminals,
    log: (id, lines) => registry.log(id, lines),
    worktreesOf,
    ...(projects ? { projects } : {}),
    ...(simulators ? { simulators } : {}),
    isDirectory,
    ...(canvas
      ? {
          canvas: {
            branchesOf,
            choose: async (id: string, label: string) => orchestration.choose(id, label, await branchesOf(id)),
            read: canvas.read,
          },
        }
      : {}),
  };
  const waker = new BotWaker({
    orchestration,
    list: () => registry.list(),
    launch: (request) => registry.launch(request),
    close: (id) => registry.close(id),
    botsFolder,
    bot: (id) => bots.get(id),
    allBots: () => bots.list(),
    ...(trustFolder ? { trustFolder } : {}),
    ...(threads ? { copyThread: (botId: string) => void threads.index(botId).catch((error: unknown) => console.warn("[bots] could not copy the thread", botId, error)) } : {}),
  });
  const checkNow = (bot: BotDefinition): Promise<RunnerSession> => {
    const projects = [...new Set([...bot.scopeProjects, ...bot.watch.map((watch) => watch.project)])];
    return waker.wake(bot, { prompt: slackCheckPrompt(bot, Date.now()), projects, knownProjects: projects });
  };
  toolDeps.requestRotation = (id, note) => waker.requestRotation(id, note);
  toolDeps.sias = () => bots.list();
  if (todos) {
    const app = todos;
    toolDeps.approveWorktree = (conductorId, requestId) => app.action({ type: "answer-worktree-request", terminalHandle: conductorId, requestId, approve: true });
  }
  toolDeps.handoffHops = new Map();
  toolDeps.handOff = async (bot, text) => {
    await waker.wake(bot, { prompt: text, projects: bot.scopeProjects, knownProjects: bot.scopeProjects });
  };
  const recordWorker = threads ? (worker: BotWorker) => threads.db.saveWorker(worker) : undefined;
  if (recordWorker) toolDeps.recordWorker = recordWorker;
  const dispatcher = todos
    ? new Dispatcher({ todos, waker, orchestration, launch: (request) => registry.launch(request), template: (id) => templates.get(id), runs, ...(recordWorker ? { recordWorker } : {}) })
    : null;
  toolDeps.autoStart = async (botId, cardId) => {
    const bot = await bots.get(botId);
    const card = dispatcher && todos ? (await todos.read()).cards.find((each) => each.id === cardId) : null;
    if (!bot || !card?.kind || !bot.assignments[card.kind].autoStart || !dispatcher) return null;
    return dispatcher.dispatch(bot, cardId).catch((error: unknown) => `Could not start it: ${error instanceof Error ? error.message : String(error)}`);
  };
  const asks =
    threads && askRun
      ? new BotAsks({
          db: () => threads.db,
          index: (botId) => threads.index(botId),
          // A folder of their own: Claude Code files transcripts by folder, and the bot's thread reads its folder's.
          home: (botId) => path.join(botHomeOf(botsFolder, botId), "asks"),
          run: askRun,
          deliver: async (botId, text) => {
            const bot = await bots.get(botId);
            if (!bot) throw new AskError("봇을 찾을 수 없어요.");
            const projects = bot.watch.map((watch) => watch.project);
            await waker.wake(bot, { prompt: text, projects, knownProjects: projects });
          },
        })
      : null;
  const isBotWorker = (id: string): boolean => orchestration.botAbove(id) !== null;
  const cardFacts = todos ? new CardFacts({ todos, isBotWorker }) : null;

  const respond = (response: http.ServerResponse, origin: string | undefined, status: number, body: unknown) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (origin) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Vary"] = "Origin";
    }
    response.writeHead(status, headers);
    response.end(JSON.stringify(body));
  };

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://runner");
    const origin = request.headers.origin;
    const caller = callerOf({ host: request.headers.host, origin }, port, allowedOrigins);
    if (caller === "rejected") {
      response.writeHead(403).end();
      return;
    }

    try {
      if (request.method === "OPTIONS") {
        response.writeHead(204, {
          "Access-Control-Allow-Origin": origin ?? "",
          "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
          Vary: "Origin",
        });
        response.end();
        return;
      }

      const hook = HOOK_PATH.exec(url.pathname);
      if (hook && request.method === "POST" && hook[2] === "PermissionRequest") {
        const id = decodeURIComponent(hook[1] ?? "");
        const body = await readBody(request);
        const input = permissionInputOf(body);
        if (input && !sentBack.has(id) && canSendBack(input, field(body, "permission_mode"))) {
          sentBack.add(id);
          console.log("[runner] permission sent back", id);
          respond(response, undefined, 200, hookOutput({ behavior: "deny", message: RESEND_MESSAGE }));
          return;
        }
        // Workers run without permission prompts, so a request that still arrives waits on the person; its conductor hears so instead of waiting for a report.
        const parent = orchestration.parentOf(id);
        const worker = registry.get(id);
        if (input && parent && worker && orchestration.isConductor(parent)) orchestration.deliver(parent, waitingText(worker, input.toolName), null);
        if (!input || watchers.size === 0) {
          respond(response, undefined, 200, {});
          return;
        }
        void cardFacts?.permissionAsked(id, input.toolName);
        const pending = registry.holdPermission(id, input);
        const requestId = registry.get(id)?.permission?.id ?? null;
        const onClose = () => {
          if (requestId && !response.writableEnded) registry.cancelPermission(id, requestId);
        };
        response.on("close", onClose);
        const output = await pending;
        response.off("close", onClose);
        console.log("[runner] permission settled", id, output.hookSpecificOutput?.decision.behavior ?? "none");
        void cardFacts?.permissionSettled(id, output.hookSpecificOutput?.decision.behavior ?? null);
        respond(response, undefined, 200, output);
        return;
      }

      const statusLine = STATUSLINE_PATH.exec(url.pathname);
      if (statusLine && request.method === "POST") {
        const report = parseStatusLine(await readBody(request));
        if (report) registry.report(decodeURIComponent(statusLine[1] ?? ""), report);
        respond(response, undefined, 200, {});
        return;
      }

      const permission = PERMISSION_PATH.exec(url.pathname);
      if (permission && request.method === "POST") {
        const parsed = answerOf(await readBody(request));
        const answered = parsed ? registry.answerPermission(decodeURIComponent(permission[1] ?? ""), parsed.requestId, parsed.answer) : false;
        respond(response, origin, answered ? 200 : 409, answered ? { ok: true } : { ok: false, error: "이미 끝난 권한 요청이에요." });
        return;
      }

      if (hook && request.method === "POST") {
        const body = await readBody(request);
        const [, rawId = "", event = ""] = hook;
        const id = decodeURIComponent(rawId);
        if (event === "UserPromptSubmit" || event === "Stop") sentBack.delete(id);
        if (isHookEvent(event)) {
          const notificationType = field(body, "notification_type");
          const conversationId = field(body, "session_id");
          const permissionMode = field(body, "permission_mode");
          const compactTrigger = field(body, "trigger");
          const sessionSource = field(body, "source");
          registry.signal(id, {
            compactTrigger: typeof compactTrigger === "string" ? compactTrigger : null,
            sessionSource: typeof sessionSource === "string" ? sessionSource : null,
            permissionMode: typeof permissionMode === "string" && permissionMode ? permissionMode : null,
            event,
            notificationType: typeof notificationType === "string" ? notificationType : null,
            conversationId: typeof conversationId === "string" && conversationId ? conversationId : null,
          });
          const prompt = field(body, "prompt");
          if (event === "UserPromptSubmit" && orchestration.onPrompt(id, typeof prompt === "string" ? prompt : "")) {
            canvas?.personPrompted(id);
            workerHandoff.personPrompted(id);
          }
        }
        // Lines fire before the hook returns, so a prompt the next turn submits cannot reach onPrompt ahead of onStop.
        if (event === "Stop") {
          try {
            const answer = await readAnswer(body);
            // A fresh session's first answer takes over the old one's lines before they fire, so it is reported.
            workerHandoff.beforeStop(id);
            const picked = orchestration.onStop(id, answer);
            // The /handoff turn's answer is the document path, for no one else.
            if ((await workerHandoff.turnEnded(id, answer)) === "handoff") {
              respond(response, undefined, 200, {});
              return;
            }
            waker.turnEnded(id);
            void cardFacts?.turnEnded(id, answer);
            runs.onStop(id, answer).catch((error: unknown) => console.warn("[runner] template run stop failed", id, error));
            if (answer?.trim()) canvas?.afterTurn(id, answer, picked).catch((error: unknown) => console.warn("[runner] canvas answer not written", id, error));
          } catch (error) {
            console.warn("[runner] stop lines failed", id, error);
          }
        }
        respond(response, undefined, 200, {});
        return;
      }

      const mcp = MCP_PATH.exec(url.pathname);
      if (mcp) {
        const id = decodeURIComponent(mcp[1] ?? "");
        if (request.method !== "POST") {
          response.writeHead(405, { Allow: "POST" }).end();
          return;
        }
        const body = await readBody(request);
        const reply = orchestration.isConductor(id)
          ? await withUiTool(body, (message) => handleMcpMessage(id, message, toolDeps))
          : runs.isJudge(id)
            ? await withUiTool(body, (message) => handleJudgeMessage(id, message, runs))
            : await handleSessionMessage(id, body, sessionDeps);
        if (reply) respond(response, undefined, 200, reply);
        else response.writeHead(202).end();
        return;
      }

      if (url.pathname === "/info" && request.method === "GET") {
        respond(response, origin, 200, { ok: true, info: info?.() ?? { commit: null, pid: process.pid, startedAt: null } });
        return;
      }

      if (url.pathname === "/sessions" && request.method === "GET") {
        respond(response, origin, 200, { ok: true, sessions: view() });
        return;
      }

      if (url.pathname === "/sessions" && request.method === "POST") {
        const parsed = launchRequestOf(await readBody(request), homedir());
        const appConductor = parsed?.conductor?.scope.kind === "app";
        if (appConductor) await mkdir(appConductorFolder, { recursive: true });
        const launch =
          parsed?.conductor && appConductor
            ? { ...parsed, cwd: appConductorFolder, conductor: { ...parsed.conductor, scope: { ...parsed.conductor.scope, root: appConductorFolder } } }
            : parsed;
        if (!launch || !(await isDirectory(launch.cwd))) {
          respond(response, origin, 400, { ok: false, error: "폴더를 찾을 수 없어요. 절대 경로를 입력해 주세요." });
          return;
        }
        const session = registry.launch(launch);
        if (launch.conductor) orchestration.addConductor(session.id, launch.conductor);
        respond(response, origin, 200, { ok: true, session: orchestration.decorate([session])[0] ?? session });
        return;
      }

      if (url.pathname === "/links" && request.method === "POST") {
        const body = await readBody(request);
        const from = field(body, "from");
        const to = field(body, "to");
        const kind = LINK_KINDS.find((item) => item === field(body, "kind"));
        const prompt = field(body, "prompt");
        const label = field(body, "label");
        const link =
          typeof from === "string" && typeof to === "string" && kind
            ? orchestration.connect(from, to, kind, typeof prompt === "string" && prompt.trim() ? prompt : null, typeof label === "string" && label.trim() ? label.trim() : null)
            : null;
        respond(response, origin, link ? 200 : 400, link ? { ok: true } : { ok: false, error: "두 세션을 이을 수 없어요." });
        return;
      }

      const linkResume = LINK_RESUME_PATH.exec(url.pathname);
      if (linkResume && request.method === "POST") {
        const resumed = orchestration.resume(decodeURIComponent(linkResume[1] ?? ""));
        respond(response, origin, resumed ? 200 : 404, resumed ? { ok: true } : { ok: false, error: "선이 없어요." });
        return;
      }

      const workerHandoffPath = WORKER_HANDOFF_PATH.exec(url.pathname);
      if (workerHandoffPath && request.method === "POST") {
        const handoff = await workerHandoff.request(decodeURIComponent(workerHandoffPath[1] ?? ""));
        respond(response, origin, handoff === "refused" ? 404 : 200, handoff === "refused" ? { ok: false, error: "세션이 없어요." } : { ok: true, handoff });
        return;
      }

      const handoff = HANDOFF_PATH.exec(url.pathname);
      if (handoff && request.method === "POST") {
        const from = field(await readBody(request), "from");
        const answer = typeof from === "string" ? orchestration.lastAnswer(from) : null;
        if (!answer) {
          respond(response, origin, 409, { ok: false, error: "넘길 답이 아직 없어요. 에이전트가 한 번 끝난 뒤에 넘겨 주세요." });
          return;
        }
        const delivered = orchestration.deliver(decodeURIComponent(handoff[1] ?? ""), handoffText(answer), null);
        respond(response, origin, delivered ? 200 : 404, delivered ? { ok: true } : { ok: false, error: "받을 세션이 없어요." });
        return;
      }

      const link = LINK_PATH.exec(url.pathname);
      if (link && request.method === "PATCH") {
        const prompt = field(await readBody(request), "prompt");
        const edited = orchestration.edit(decodeURIComponent(link[1] ?? ""), typeof prompt === "string" ? prompt : null);
        respond(response, origin, edited ? 200 : 400, edited ? { ok: true } : { ok: false, error: "선 내용을 고칠 수 없어요." });
        return;
      }
      if (link && request.method === "DELETE") {
        const removed = orchestration.disconnect(decodeURIComponent(link[1] ?? ""));
        respond(response, origin, removed ? 200 : 404, removed ? { ok: true } : { ok: false, error: "선이 없어요." });
        return;
      }

      const worktreeRequest = WORKTREE_REQUEST_PATH.exec(url.pathname);
      if (worktreeRequest && request.method === "POST") {
        const body = await readBody(request);
        const requestId = field(body, "requestId");
        const created = field(body, "path");
        const error = field(body, "error");
        const conductorId = decodeURIComponent(worktreeRequest[1] ?? "");
        const folder = typeof created === "string" && created.startsWith("/") ? created : null;
        const settled =
          typeof requestId === "string" ? orchestration.settleWorktree(conductorId, requestId, folder, typeof error === "string" ? error : undefined) : null;
        if (settled?.prompt && folder) {
          const worker = registry.launch({ cwd: folder, prompt: settled.prompt });
          orchestration.connect(conductorId, worker.id, "delegate");
          orchestration.connect(worker.id, conductorId, "report");
        }
        respond(response, origin, settled ? 200 : 409, settled ? { ok: true } : { ok: false, error: "이미 처리한 워크트리 요청이에요." });
        return;
      }

      const projectRequest = PROJECT_REQUEST_PATH.exec(url.pathname);
      if (projectRequest && request.method === "POST") {
        const body = await readBody(request);
        const requestId = field(body, "requestId");
        const allowed = field(body, "path");
        const error = field(body, "error");
        const conductorId = decodeURIComponent(projectRequest[1] ?? "");
        const folder = typeof allowed === "string" && allowed.startsWith("/") ? allowed : null;
        const settled =
          typeof requestId === "string" ? orchestration.settleProject(conductorId, requestId, folder, typeof error === "string" ? error : undefined) : null;
        respond(response, origin, settled ? 200 : 409, settled ? { ok: true } : { ok: false, error: "이미 처리한 프로젝트 요청이에요." });
        return;
      }

      if (url.pathname === "/bots" && request.method === "GET") {
        respond(response, origin, 200, { ok: true, bots: await bots.list() });
        return;
      }

      if (url.pathname === "/bots" && request.method === "POST") {
        const bot = await bots.save(await readBody(request));
        respond(response, origin, bot ? 200 : 400, bot ? { ok: true, bot } : { ok: false, error: "봇 설정을 저장하지 못했어요. 값을 확인해 주세요." });
        return;
      }

      if (url.pathname === "/bots/limits" && request.method === "GET") {
        respond(response, origin, 200, { ok: true, totalLimit: await bots.totalLimit() });
        return;
      }

      if (url.pathname === "/bots/limits" && request.method === "POST") {
        await bots.setTotalLimit(totalLimitOf(field(await readBody(request), "totalLimit")));
        respond(response, origin, 200, { ok: true, totalLimit: await bots.totalLimit() });
        return;
      }

      if (url.pathname === "/bots/new" && request.method === "POST") {
        const bot = await bots.create(await readBody(request));
        respond(response, origin, bot ? 200 : 409, bot ? { ok: true, bot } : { ok: false, error: "시아를 만들지 못했어요. 이름과 id를 확인해 주세요. 같은 id가 이미 있을 수 있어요." });
        return;
      }

      const botPath = BOT_PATH.exec(url.pathname);
      if (botPath && request.method === "DELETE") {
        const id = decodeURIComponent(botPath[1] ?? "");
        const awake = waker.awake(id);
        const removed = await bots.remove(id);
        if (removed && awake) registry.close(awake.id);
        respond(response, origin, removed ? 200 : 404, removed ? { ok: true } : { ok: false, error: "그런 시아가 없어요." });
        return;
      }

      const botWake = BOT_WAKE_PATH.exec(url.pathname);
      if (botWake && request.method === "POST") {
        const bot = await bots.get(decodeURIComponent(botWake[1] ?? ""));
        if (!bot) {
          respond(response, origin, 404, { ok: false, error: "봇을 찾을 수 없어요." });
          return;
        }
        const body = await readBody(request);
        const text = field(body, "prompt");
        const tooLong = typeof text === "string" ? tooLongMessage(text.length) : null;
        if (tooLong) {
          respond(response, origin, 400, { ok: false, error: tooLong });
          return;
        }
        const session = await waker.wake(bot, {
          prompt: typeof text === "string" && text.trim() ? text : null,
          projects: absoluteFolders(field(body, "projects")),
          knownProjects: absoluteFolders(field(body, "knownProjects")),
        });
        respond(response, origin, 200, { ok: true, session: orchestration.decorate([session])[0] ?? session });
        return;
      }

      const botCheck = BOT_CHECK_PATH.exec(url.pathname);
      if (botCheck && request.method === "POST") {
        const bot = await bots.get(decodeURIComponent(botCheck[1] ?? ""));
        if (!bot) {
          respond(response, origin, 404, { ok: false, error: "봇을 찾을 수 없어요." });
          return;
        }
        const session = await checkNow(bot);
        respond(response, origin, 200, { ok: true, session: orchestration.decorate([session])[0] ?? session });
        return;
      }

      if (url.pathname === "/cards/dispatch" && request.method === "POST") {
        const cardId = field(await readBody(request), "cardId");
        const card = todos && typeof cardId === "string" ? (await todos.read()).cards.find((each) => each.id === cardId) : null;
        if (!dispatcher || !card) {
          respond(response, origin, 404, { ok: false, error: dispatcher ? "카드를 찾을 수 없어요." : "할일 보드에 연결되지 않았어요." });
          return;
        }
        const picked = botForCard(await bots.list(), card);
        if (!picked.ok) {
          respond(response, origin, 409, { ok: false, error: picked.error });
          return;
        }
        try {
          respond(response, origin, 200, { ok: true, botId: picked.bot.id, message: await dispatcher.dispatch(picked.bot, card.id) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          respond(response, origin, error instanceof DispatchError ? 409 : 500, { ok: false, error: message });
        }
        return;
      }

      const botDispatch = BOT_DISPATCH_PATH.exec(url.pathname);
      if (botDispatch && request.method === "POST") {
        const bot = await bots.get(decodeURIComponent(botDispatch[1] ?? ""));
        const cardId = field(await readBody(request), "cardId");
        if (!bot || !dispatcher || typeof cardId !== "string") {
          respond(response, origin, 404, { ok: false, error: dispatcher ? "봇이나 카드를 찾을 수 없어요." : "할일 보드에 연결되지 않았어요." });
          return;
        }
        try {
          respond(response, origin, 200, { ok: true, message: await dispatcher.dispatch(bot, cardId) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          respond(response, origin, error instanceof DispatchError ? 409 : 500, { ok: false, error: message });
        }
        return;
      }

      const botAsks = BOT_ASKS_PATH.exec(url.pathname);
      const botAskAction = BOT_ASK_ACTION_PATH.exec(url.pathname);
      if ((botAsks && (request.method === "GET" || request.method === "POST")) || (botAskAction && request.method === "POST")) {
        const bot = await bots.get(decodeURIComponent((botAsks ?? botAskAction)?.[1] ?? ""));
        if (!bot || !asks) {
          respond(response, origin, 404, { ok: false, error: "봇을 찾을 수 없어요." });
          return;
        }
        if (botAsks && request.method === "GET") {
          respond(response, origin, 200, { ok: true, threads: asks.list(bot.id) });
          return;
        }
        const body = await readBody(request);
        const str = (key: string) => {
          const value = field(body, key);
          return typeof value === "string" ? value : "";
        };
        try {
          const askId = decodeURIComponent(botAskAction?.[2] ?? "");
          const action = botAskAction?.[3];
          const thread = botAsks
            ? await asks.ask(bot.id, { segmentId: str("segmentId"), messageId: str("messageId"), quote: str("quote"), question: str("question") })
            : action === "turns"
              ? await asks.followUp(bot.id, askId, str("question"))
              : action === "draft"
                ? await asks.draft(bot.id, askId)
                : await asks.send(bot.id, askId, str("text"));
          respond(response, origin, 200, { ok: true, thread });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          respond(response, origin, error instanceof AskError ? 400 : 500, { ok: false, error: message });
        }
        return;
      }

      const botWorkers = BOT_WORKERS_PATH.exec(url.pathname);
      if (botWorkers && request.method === "GET") {
        const bot = await bots.get(decodeURIComponent(botWorkers[1] ?? ""));
        if (!bot || !threads) {
          respond(response, origin, 404, { ok: false, error: "봇을 찾을 수 없어요." });
          return;
        }
        respond(response, origin, 200, { ok: true, workers: threads.db.workers(bot.id) });
        return;
      }

      const botThreadSearch = BOT_THREAD_SEARCH_PATH.exec(url.pathname);
      if (botThreadSearch && request.method === "GET") {
        const bot = await bots.get(decodeURIComponent(botThreadSearch[1] ?? ""));
        if (!bot || !threads) {
          respond(response, origin, 404, { ok: false, error: "봇을 찾을 수 없어요." });
          return;
        }
        respond(response, origin, 200, { ok: true, hits: await threads.search(bot.id, url.searchParams.get("q") ?? "") });
        return;
      }

      const botThread = BOT_THREAD_PATH.exec(url.pathname);
      if (botThread && request.method === "GET") {
        const bot = await bots.get(decodeURIComponent(botThread[1] ?? ""));
        if (!bot || !threads) {
          respond(response, origin, 404, { ok: false, error: "봇을 찾을 수 없어요." });
          return;
        }
        respond(response, origin, 200, { ok: true, segments: await threads.segments(bot.id) });
        return;
      }

      if (url.pathname === "/templates" && request.method === "GET") {
        respond(response, origin, 200, { ok: true, templates: await templates.list() });
        return;
      }

      if (url.pathname === "/templates" && request.method === "POST") {
        const body = await readBody(request);
        const asked = templateOf(body);
        const tooLong = asked ? templateTooLong(asked) : [];
        if (tooLong.length > 0) {
          respond(response, origin, 400, { ok: false, error: tooLong.join("\n") });
          return;
        }
        const template = await templates.save(body);
        respond(response, origin, template ? 200 : 400, template ? { ok: true, template } : { ok: false, error: "카드가 하나 이상 있는 템플릿만 저장할 수 있어요." });
        return;
      }

      const template = TEMPLATE_PATH.exec(url.pathname);
      if (template && request.method === "DELETE") {
        const removed = await templates.remove(decodeURIComponent(template[1] ?? ""));
        respond(response, origin, removed ? 200 : 404, removed ? { ok: true } : { ok: false, error: "템플릿이 없어요." });
        return;
      }

      if (url.pathname === "/runs" && request.method === "GET") {
        respond(response, origin, 200, { ok: true, runs: runs.list() });
        return;
      }

      if (url.pathname === "/runs" && request.method === "POST") {
        const body = await readBody(request);
        const templateId = field(body, "templateId");
        const cwd = field(body, "cwd");
        const intent = field(body, "intent");
        const tooLong = typeof intent === "string" ? tooLongMessage(intent.length) : null;
        if (tooLong) {
          respond(response, origin, 400, { ok: false, error: tooLong });
          return;
        }
        const found = typeof templateId === "string" ? await templates.get(templateId) : null;
        if (!found || typeof cwd !== "string" || !cwd.startsWith("/") || !(await isDirectory(cwd))) {
          respond(response, origin, 400, { ok: false, error: "템플릿이나 워크트리 폴더를 찾지 못했어요." });
          return;
        }
        const expanded = runs.expand(found, cwd, typeof intent === "string" ? intent : "");
        const result = expanded.ok && field(body, "start") === true ? runs.start(expanded.run.id) : expanded;
        respond(response, origin, result.ok ? 200 : 409, result.ok ? { ok: true, run: result.run } : { ok: false, error: result.error });
        return;
      }

      const runAction = RUN_ACTION_PATH.exec(url.pathname);
      if (runAction && request.method === "POST") {
        const runId = decodeURIComponent(runAction[1] ?? "");
        const body = await readBody(request);
        const routeId = field(body, "routeId");
        const text = field(body, "text");
        const action = runAction[2];
        const tooLong = typeof text === "string" ? tooLongMessage(text.length) : null;
        if (tooLong) {
          respond(response, origin, 400, { ok: false, error: tooLong });
          return;
        }
        const result =
          action === "start"
            ? runs.start(runId)
            : action === "continue"
              ? runs.continue(runId, typeof routeId === "string" ? routeId : null)
              : action === "retry"
                ? runs.retry(runId, typeof text === "string" ? text : "")
                : runs.stop(runId);
        respond(response, origin, result.ok ? 200 : 409, result.ok ? { ok: true, run: result.run } : { ok: false, error: result.error });
        return;
      }

      const run = RUN_PATH.exec(url.pathname);
      if (run && request.method === "PATCH") {
        const runId = decodeURIComponent(run[1] ?? "");
        const body = await readBody(request);
        const edited = templateOf({ id: runId, name: field(body, "name"), cards: field(body, "cards"), routes: field(body, "routes") });
        const tooLong = edited ? templateTooLong(edited) : [];
        if (tooLong.length > 0) {
          respond(response, origin, 400, { ok: false, error: tooLong.join("\n") });
          return;
        }
        const result = edited ? runs.edit(runId, edited) : { ok: false as const, error: "고친 카드나 선을 읽지 못했어요." };
        respond(response, origin, result.ok ? 200 : 409, result.ok ? { ok: true, run: result.run } : { ok: false, error: result.error });
        return;
      }

      if (run && request.method === "DELETE") {
        const removed = runs.remove(decodeURIComponent(run[1] ?? ""));
        respond(response, origin, removed ? 200 : 404, removed ? { ok: true } : { ok: false, error: "펼친 템플릿이 없어요." });
        return;
      }

      if (url.pathname === "/dictation" && request.method === "POST") {
        try {
          await dictation.ensure();
          respond(response, origin, 200, { ok: true, handle: DICTATION_HANDLE });
        } catch (error) {
          console.error("[dictation] start failed", error);
          respond(response, origin, 503, { ok: false, error: error instanceof Error ? error.message : String(error) });
        }
        return;
      }

      const input = INPUT_PATH.exec(url.pathname);
      if (input && request.method === "POST") {
        const id = decodeURIComponent(input[1] ?? "");
        const body = await readBody(request);
        const text = field(body, "text");
        if (id === DICTATION_HANDLE) {
          const written = typeof text === "string" && dictation.write(text);
          respond(response, origin, written ? 200 : 404, written ? { ok: true } : { ok: false, error: "받아쓰기 세션이 없어요." });
          return;
        }
        const target = registry.get(id);
        if (!target || target.status === "exited") {
          respond(response, origin, 404, { ok: false, error: "세션이 없거나 이미 끝났어요." });
          return;
        }
        if (typeof text !== "string") {
          respond(response, origin, 400, { ok: false, error: "보낼 내용이 없어요." });
          return;
        }
        if (text) registry.write(id, field(body, "raw") === true ? text : pasteOf(text));
        if (field(body, "submit") === true) {
          await wait(SUBMIT_DELAY_MS);
          registry.write(id, "\r");
        }
        if (field(body, "submit") === true || text.includes("\r")) orchestration.personEntered(id);
        respond(response, origin, 200, { ok: true });
        return;
      }

      const screen = SCREEN_PATH.exec(url.pathname);
      if (screen && request.method === "GET") {
        const screenId = decodeURIComponent(screen[1] ?? "");
        const lines = screenId === DICTATION_HANDLE ? await dictation.screen() : await registry.screen(screenId);
        respond(response, origin, lines ? 200 : 404, lines ? { ok: true, lines } : { ok: false, error: "세션이 없어요." });
        return;
      }

      // Plain text so a linked Claude session can read a watched terminal with one curl.
      const log = LOG_PATH.exec(url.pathname);
      if (log && request.method === "GET") {
        const asked = Number(url.searchParams.get("lines"));
        const lines = Number.isInteger(asked) && asked > 0 ? Math.min(asked, MAX_LOG_LINES) : DEFAULT_LOG_LINES;
        const text = await registry.log(decodeURIComponent(log[1] ?? ""), lines);
        response.writeHead(text === null ? 404 : 200, { "Content-Type": "text/plain; charset=utf-8" });
        response.end(text === null ? "세션이 없어요.\n" : `${text}\n`);
        return;
      }

      const session = SESSION_PATH.exec(url.pathname);
      if (session && request.method === "DELETE") {
        const id = decodeURIComponent(session[1] ?? "");
        const closed = registry.close(id) || terminals.closedWithOwner(id);
        respond(response, origin, closed ? 200 : 404, closed ? { ok: true } : { ok: false, error: "세션이 없어요." });
        return;
      }

      respond(response, origin, 404, { ok: false, error: "not found" });
    } catch (error) {
      console.error("[runner] request failed", request.method, url.pathname, error);
      respond(response, origin, 500, { ok: false, error: "요청을 처리하지 못했어요." });
    }
  });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://runner");
    const caller = callerOf({ host: request.headers.host, origin: request.headers.origin }, port, allowedOrigins);
    if (caller === "rejected") {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }

    if (url.pathname === "/events") {
      sockets.handleUpgrade(request, socket, head, (ws) => {
        ws.on("error", (error) => console.error("[runner] events socket error", error));
        watchers.add(ws);
        send(ws, { type: "sessions", sessions: view(), runs: runs.list() });
        ws.on("close", () => watchers.delete(ws));
      });
      return;
    }

    const terminal = TERMINAL_PATH.exec(url.pathname);
    const id = terminal ? decodeURIComponent(terminal[1] ?? "") : "";
    if (!terminal || !registry.get(id)) {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }

    sockets.handleUpgrade(request, socket, head, (ws) => {
      ws.on("error", (error) => console.error("[runner] terminal socket error", id, error));
      const attachment = registry.attach(id, {
        output: (data) => send(ws, { type: "output", data }),
        exit: (exitCode) => send(ws, { type: "exit", exitCode }),
      });
      if (!attachment) {
        ws.close();
        return;
      }
      if (attachment.scrollback) send(ws, { type: "output", data: attachment.scrollback });
      const current = registry.get(id);
      if (current?.status === "exited") send(ws, { type: "exit", exitCode: current.exitCode ?? 0 });
      ws.on("message", (raw) => {
        const message = parseClientMessage(raw.toString());
        if (message?.type === "input") {
          registry.write(id, message.data);
          if (message.data.includes("\r")) orchestration.personEntered(id);
        }
        if (message?.type === "resize") registry.resize(id, message.cols, message.rows);
      });
      ws.on("close", () => attachment.detach());
    });
  });

  return {
    server,
    broadcast: (message) => watchers.forEach((ws) => send(ws, message)),
    dispatcher,
    checkNow,
  };
}
