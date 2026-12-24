import { execFile } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { APP_CONDUCTOR_FOLDER } from "../src/common/orchestration/types.ts";
import { RUNNER_PORT, RUNNER_USAGE_FILE, type RunnerSession, type RunnerUsage } from "../src/common/runner/types.ts";
import { DEFAULT_ALLOWED_ORIGINS } from "./guard.ts";
import { writeZshIntegration } from "./session/shellIntegration.ts";
import { Orchestration, ORCHESTRATION_FILE, parseSavedOrchestration } from "./orchestration/Orchestration.ts";
import { projectFoldersOf, projectWorktreeLister } from "./orchestration/projectWorktrees.ts";
import { createRunnerServer } from "./server.ts";
import { pasteOf } from "./session/paste.ts";
import { runsOf } from "../src/common/templates/types.ts";
import { RUNS_FILE, TemplateRuns } from "./templates/TemplateRuns.ts";
import { TEMPLATES_FILE, TemplateStore } from "./templates/TemplateStore.ts";
import { BOT_HOME_FOLDER, BOTS_FILE, type BotDefinition } from "../src/common/bots/types.ts";
import { BotDb } from "./bots/BotDb.ts";
import { BotStore } from "./bots/BotStore.ts";
import { BotThreads } from "./bots/BotThreads.ts";
import { claudeAskRun } from "./bots/askRun.ts";
import { botHomeOf, botRole } from "./bots/botHome.ts";
import { APP_ORIGINS, TodoClient } from "./bots/todoClient.ts";
import { BotScheduler } from "./bots/Schedule.ts";
import { commandFor } from "./session/command.ts";
import { Dictation } from "./session/Dictation.ts";
import { SessionRegistry } from "./session/SessionRegistry.ts";
import { WorkerHandoff } from "./session/WorkerHandoff.ts";
import { HANDOFF_JOURNAL_FILE, parseHandoffJournal } from "./session/handoffJournal.ts";
import { handoffPercentOf } from "../src/common/handoff/worker.ts";
import { parseLineage, SESSION_LINEAGE_FILE } from "../src/common/handoff/lineage.ts";
import { parseSavedSessions, restoreRequestsOf, savedSessionsOf, SESSIONS_FILE } from "./session/restore.ts";
import { bunPtySpawner } from "./session/bunPty.ts";
import { readShellEnv } from "./session/shellEnv.ts";
import { claudeConfigFile, trustFolder } from "./session/workspaceTrust.ts";
import { appEnv } from "../src/common/app/env.ts";
import { Keychain } from "../src/server/secrets/Keychain.ts";
import { SKETCH_FILE } from "../src/server/sketches/paths.ts";
import { SketchStore } from "../src/server/sketches/SketchStore.ts";
import { canvasText, writeAnswer } from "./canvas/canvasBoard.ts";
import { SimulatorClient } from "./canvas/simulatorClient.ts";
import { showOnCanvas, type Shown } from "./canvas/simulatorTools.ts";
import { CanvasFlow } from "./canvas/canvasFlow.ts";
import { RoleStore, ROLES_FILE } from "../src/server/roles/RoleStore.ts";

const port = Number(process.env.RUNNER_PORT ?? RUNNER_PORT);
const baseUrl = `http://127.0.0.1:${port}`;
const command = process.env.RUNNER_CLAUDE_BIN ?? "claude";
const allowedOrigins = process.env.RUNNER_ALLOWED_ORIGINS?.split(",").map((origin) => origin.trim()) ?? DEFAULT_ALLOWED_ORIGINS;

const DROPPED_ENV =
  /^(ORCA_|NODE_ENV$|CLAUDECODE$|CLAUDE_PID$|CLAUDE_CODE_(ENTRYPOINT|CHILD_SESSION|SESSION_ID|SESSION_ATTENDED|EXECPATH|MESSAGING_SOCKET|MESSAGING_TOKEN)$)/;

const shell = process.env.SHELL ?? "/bin/zsh";
const dataDir = appEnv("DATA_DIR") ?? path.join(homedir(), ".local", "share", "agent-control");
const usageFile = process.env.RUNNER_USAGE_FILE ?? path.join(dataDir, RUNNER_USAGE_FILE);
const statusLine = { node: process.execPath, script: path.join(import.meta.dirname, "statusline.mjs") };
// Must match ATTACHMENT_DIR in src/server/attachments/files.ts; both run as the same user, so tmpdir() agrees.
const attachmentDir = path.join(tmpdir(), "agent-control", "attachments");
mkdir(attachmentDir, { recursive: true }).catch((error: unknown) => console.warn("[daemon] attachment folder", error));
// macOS tmpdir() is /var/folders/..., a symlink into /private/var; Claude may report either spelling.
const attachmentDirs = [...new Set([attachmentDir, path.join(realpathSync(tmpdir()), "agent-control", "attachments"), path.join(dataDir, "attachments")])];

const sessionsFile = process.env.RUNNER_SESSIONS_FILE ?? path.join(dataDir, SESSIONS_FILE);
const orchestrationFile = process.env.RUNNER_ORCHESTRATION_FILE ?? path.join(dataDir, ORCHESTRATION_FILE);
const runsFile = process.env.RUNNER_RUNS_FILE ?? path.join(dataDir, RUNS_FILE);
const templatesFile = process.env.RUNNER_TEMPLATES_FILE ?? path.join(dataDir, TEMPLATES_FILE);
const projectsFile = process.env.PROJECTS_FILE ?? path.join(dataDir, "projects.json");
const botsFile = process.env.RUNNER_BOTS_FILE ?? path.join(dataDir, BOTS_FILE);
const botsFolder = path.join(dataDir, BOT_HOME_FOLDER);
const handoffJournalFile = path.join(dataDir, HANDOFF_JOURNAL_FILE);
const lineageFile = process.env.SESSION_LINEAGE_FILE ?? path.join(dataDir, SESSION_LINEAGE_FILE);
const botsDbFile = process.env.RUNNER_BOTS_DB ?? path.join(dataDir, "bots.db");
const SUBMIT_DELAY_MS = 300;
const CHECK_TIMEOUT_MS = 120_000;

async function writeAtomic(file: string, body: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await writeFile(temporary, body);
  await rename(temporary, file);
}

async function saveUsage(usage: RunnerUsage): Promise<void> {
  await writeAtomic(usageFile, JSON.stringify(usage));
}

async function readSaved(file: string, label: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) console.error(`[runner] saved ${label} unreadable`, error);
    return null;
  }
}

interface Saver {
  file: string;
  label: string;
  last: string;
  queue: Promise<void>;
}

const savers = {
  stopped: false,
  sessions: { file: sessionsFile, label: "sessions", last: "", queue: Promise.resolve() } satisfies Saver,
  orchestration: { file: orchestrationFile, label: "orchestration", last: "", queue: Promise.resolve() } satisfies Saver,
  runs: { file: runsFile, label: "runs", last: "", queue: Promise.resolve() } satisfies Saver,
  handoffs: { file: handoffJournalFile, label: "worker handoffs", last: "", queue: Promise.resolve() } satisfies Saver,
  lineage: { file: lineageFile, label: "session lineage", last: "", queue: Promise.resolve() } satisfies Saver,
};

function save(saver: Saver, body: string): void {
  if (savers.stopped || body === saver.last) return;
  saver.last = body;
  saver.queue = saver.queue
    .then(() => writeAtomic(saver.file, body))
    .catch((error: unknown) => {
      if (saver.last === body) saver.last = "";
      console.error(`[runner] ${saver.label} save failed`, error);
    });
}

const SAVE_FLUSH_MS = 2000;

function flushSaves(): Promise<void> {
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, SAVE_FLUSH_MS).unref());
  return Promise.race([Promise.all([savers.sessions.queue, savers.orchestration.queue, savers.runs.queue, savers.handoffs.queue, savers.lineage.queue]).then(() => {}), timeout]);
}

const shellEnv = await readShellEnv(shell);

function sessionEnv(): Record<string, string> {
  const entries = Object.entries({ ...process.env, ...shellEnv }).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string" && !DROPPED_ENV.test(entry[0]),
  );
  return { ...Object.fromEntries(entries), TERM: "xterm-256color", COLORTERM: "truecolor", FLOW_NO_OPEN: "1" };
}

const relay: { onChange: () => void } = { onChange: () => {} };

const zshIntegrationDir = path.join(dataDir, "shell-integration", "zsh");
const zshIntegration = await writeZshIntegration(zshIntegrationDir).then(
  () => {
    const own = sessionEnv().ZDOTDIR;
    return { dir: zshIntegrationDir, user: own && own !== zshIntegrationDir ? own : homedir() };
  },
  (error: unknown) => {
    console.warn("[runner] zsh integration not written; shells will not report commands", error);
    return undefined;
  },
);

const spawnPty = bunPtySpawner();

/** Sessions get `sessionEnv()`, so its CLAUDE_CONFIG_DIR decides which config Claude Code reads trust from. */
async function trustForSessions(folder: string): Promise<void> {
  const result = await trustFolder(claudeConfigFile(sessionEnv(), homedir()), folder);
  if (result !== "already") console.log("[runner] workspace trust", folder, result);
}

const keychain = new Keychain();
const roles = new RoleStore(ROLES_FILE, (scope, error) => console.warn(`[${scope}]`, error));
const sketches = new SketchStore(SKETCH_FILE, (scope, error) => console.warn(`[${scope}]`, error));
const registry = new SessionRegistry({
  secretOf: (ref) => keychain.get(ref),
  spawn: spawnPty,
  commandFor: (request) => commandFor(request, { claude: command, shell, baseUrl, statusLine, attachmentDirs, zshIntegration }),
  env: sessionEnv(),
  onChange: () => relay.onChange(),
  onUsage: (usage) => {
    saveUsage(usage).catch((error: unknown) => console.error("[runner] usage save failed", error));
  },
});

const SHELL_PORTS_MS = 4000;
setInterval(() => void registry.refreshShellPorts(), SHELL_PORTS_MS).unref();

const orchestration = new Orchestration({
  get: (id) => registry.get(id),
  send: (id, text) => {
    registry.write(id, pasteOf(text));
    setTimeout(() => registry.write(id, "\r"), SUBMIT_DELAY_MS).unref();
  },
  onChange: () => relay.onChange(),
  worktreesOf: projectWorktreeLister(),
  logUrl: (id) => `http://127.0.0.1:${port}/sessions/${encodeURIComponent(id)}/log`,
});
orchestration.load(parseSavedOrchestration(await readSaved(orchestrationFile, "orchestration")));

const savedHandoffs = parseHandoffJournal(await readSaved(handoffJournalFile, "worker handoffs"));
const lineage = parseLineage(await readSaved(lineageFile, "session lineage"));
const workerHandoff = new WorkerHandoff({
  orchestration,
  get: (id) => registry.get(id),
  launch: (request) => registry.launch(request),
  close: (id) => registry.close(id),
  screen: (id) => registry.screen(id),
  readFile: (file) => readFile(file, "utf8").catch(() => null),
  percent: handoffPercentOf(process.env.SIA_WORKER_HANDOFF_PERCENT),
  onChange: () => relay.onChange(),
  saveJournal: (entries) => save(savers.handoffs, JSON.stringify({ entries })),
  recordLineage: (from, to) => {
    lineage.push({ from, to, at: Date.now() });
    save(savers.lineage, JSON.stringify({ links: lineage }));
  },
});

function runCheck(cwd: string, command: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(shell, ["-lc", command], { cwd, env: { ...process.env, ...sessionEnv() }, timeout: CHECK_TIMEOUT_MS }, (error) => {
      if (error) console.log("[templates] check did not pass", cwd, command, error.code ?? error.message);
      resolve(!error);
    });
  });
}

const canvasFlow = new CanvasFlow({
  boards: () => sketches.all(),
  update: (edit) => sketches.update(edit),
  roles: () => roles.read(),
  launch: async (request) => {
    const session = registry.launch(request);
    if (request.conductor) orchestration.addConductor(session.id, request.conductor);
    return session;
  },
  alive: (id) => {
    const session = registry.get(id);
    return session !== null && session.status !== "exited";
  },
  deliver: (id, text) => orchestration.deliver(id, text, null),
  trust: trustForSessions,
});

const runs = new TemplateRuns({
  get: (id) => registry.get(id),
  launch: (request) => registry.launch(request),
  deliver: (id, text) => orchestration.deliver(id, text, null),
  lastAnswer: (id) => orchestration.lastAnswer(id),
  check: runCheck,
  onChange: () => relay.onChange(),
});
runs.load(runsOf(await readSaved(runsFile, "runs")));
const templates = new TemplateStore({ file: templatesFile, write: writeAtomic });
const bots = new BotStore({ file: botsFile, write: writeAtomic });

async function roleOf(bot: BotDefinition, _index: number, all: readonly BotDefinition[]): Promise<[string, string] | null> {
  try {
    return [bot.id, await botRole(bot, botHomeOf(botsFolder, bot.id), all)];
  } catch (error) {
    console.error("[bots] could not read the bot folder", bot.id, error);
    return null;
  }
}

// A bot resumed after a restart needs its rules and files again; Claude Code does not keep an appended prompt.
const botRoles: ReadonlyMap<string, string> = new Map((await Promise.all((await bots.list()).map(roleOf))).filter((entry) => entry !== null));

const dictationDir = path.join(dataDir, "dictation");
mkdir(dictationDir, { recursive: true }).catch((error: unknown) => console.warn("[daemon] dictation folder", error));
const dictation = new Dictation({
  spawn: spawnPty,
  claude: command,
  cwd: dictationDir,
  env: sessionEnv(),
});
const startedAt = Date.now();
const daemonCommit = await new Promise<string | null>((resolve) => {
  execFile("git", ["rev-parse", "HEAD"], { cwd: path.dirname(import.meta.dirname) }, (error, stdout) => {
    if (error) console.warn("[runner] could not read the daemon's commit", error.message);
    resolve(error ? null : stdout.trim() || null);
  });
});
const origins = appEnv("APP_ORIGINS")?.split(",").map((origin) => origin.trim()) ?? APP_ORIGINS;
const simulators = new SimulatorClient({ origins, fetch: (input, init) => fetch(input, init) });
const runner = createRunnerServer({
  registry,
  projects: async () => projectFoldersOf(await readSaved(projectsFile, "projects")),
  orchestration,
  runs,
  templates,
  dictation,
  port,
  allowedOrigins,
  appConductorFolder: path.join(dataDir, APP_CONDUCTOR_FOLDER),
  bots,
  botsFolder,
  threads: new BotThreads({ openDb: () => BotDb.open(botsDbFile), botsFolder }),
  askRun: claudeAskRun(command, sessionEnv()),
  trustFolder: trustForSessions,
  todos: new TodoClient({ origins, fetch: (input, init) => fetch(input, init) }),
  info: () => ({ commit: daemonCommit, pid: process.pid, startedAt }),
  workerHandoff,
  simulators: {
    list: () => simulators.list(),
    boot: (udid) => simulators.boot(udid),
    show: async (sessionId, device) => {
      const alive = (id: string) => {
        const session = registry.get(id);
        return session !== null && session.status !== "exited";
      };
      const { promise, resolve } = Promise.withResolvers<Shown>();
      await sketches.update((boards) => {
        const result = showOnCanvas(boards, sessionId, device, alive, () => crypto.randomUUID());
        resolve(result.shown);
        return result.boards;
      });
      return promise;
    },
  },
  canvas: {
    afterTurn: async (id, answer, picked) => {
      await sketches.update((boards) => writeAnswer(boards, id, answer, Date.now()));
      await canvasFlow.afterTurn(id, answer, picked);
    },
    read: async (id) => canvasText(await sketches.all(), id),
    branchesOf: (id) => canvasFlow.branchesOf(id),
    personPrompted: (id) => canvasFlow.personPrompted(id),
  },
});
const scheduler = new BotScheduler({ list: () => bots.list(), run: async (bot) => void (await runner.checkNow(bot)) });
const lifecycle = { restored: false };

/** A restored session of a sia that no longer exists (the old central sia) is closed instead of left running. */
async function closeRemovedSias(): Promise<void> {
  const known = new Set((await bots.list()).map((bot) => bot.id));
  registry
    .list()
    .filter((session) => session.status !== "exited")
    .forEach((session) => {
      const botId = orchestration.conductor(session.id)?.bot;
      if (!botId || known.has(botId)) return;
      console.log("[bots] closing the session of a removed sia", botId, session.id);
      registry.close(session.id);
    });
}

function persist(sessions: RunnerSession[]): void {
  save(savers.sessions, JSON.stringify({ sessions: savedSessionsOf(sessions) }));
  save(savers.orchestration, JSON.stringify(orchestration.snapshot(sessions)));
  save(savers.runs, JSON.stringify(runs.snapshot(sessions)));
}

relay.onChange = () => {
  const sessions = registry.list();
  // Before restore the registry is empty, and pruning then would drop every saved line.
  if (lifecycle.restored) {
    const liveIds = new Set(sessions.filter((session) => session.status !== "exited").map((session) => session.id));
    orchestration.prune(new Set(sessions.map((session) => session.id)));
    runs.prune(liveIds);
    workerHandoff.sessionsChanged(liveIds);
  }
  runner.broadcast({ type: "sessions", sessions: workerHandoff.decorate(orchestration.decorate(sessions)), runs: runs.list() });
  void runner.dispatcher?.follow(runs.list()).catch((error: unknown) => console.warn("[bots] following template runs failed", error));
  persist(sessions);
};

runner.server.on("error", (error) => {
  console.error("[runner] server error", error);
  process.exit(1);
});

const saved = parseSavedSessions(await readSaved(sessionsFile, "sessions"));
// Restored sias resume in their homes before any wake runs.
await trustForSessions(botsFolder).catch((error: unknown) => console.warn("[runner] could not record the bots folder as trusted", error));

runner.server.listen(port, "127.0.0.1", () => {
  console.log(`[runner] listening on ${baseUrl} (claude: ${command})`);
  if (saved.length === 0) {
    lifecycle.restored = true;
    workerHandoff.recover(savedHandoffs);
    relay.onChange();
    void scheduler.tick();
    return;
  }
  savers.stopped = true;
  const requests = restoreRequestsOf(saved).map((request) => {
    const id = request.launch.resumeSessionId;
    const conductor = id ? orchestration.conductor(id) : null;
    return {
      ...request,
      launch: {
        ...request.launch,
        ...(conductor
          ? {
              conductor: { scope: conductor.scope, knownProjects: conductor.knownProjects, ...(conductor.bot ? { bot: conductor.bot } : {}) },
              ...(conductor.bot && botRoles.has(conductor.bot) ? { extraRole: botRoles.get(conductor.bot) } : {}),
            }
          : {}),
        ...(id ? runs.launchOptionsOf(id) : {}),
      },
    };
  });
  const restored = registry.restore(requests);
  savers.stopped = false;
  lifecycle.restored = true;
  workerHandoff.recover(savedHandoffs);
  relay.onChange();
  void scheduler.tick();
  void closeRemovedSias();
  console.log(`[runner] restored ${restored.length}/${saved.length} sessions from ${sessionsFile}`);
});

async function shutdown(signal: string) {
  console.log(`[runner] ${signal} — closing sessions`);
  savers.stopped = true;
  await flushSaves();
  registry.closeAll();
  dictation.close();
  runner.server.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
