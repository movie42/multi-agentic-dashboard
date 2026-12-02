import { basename, isAbsolute } from "node:path";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import { CARD_TOOLS, callCardTool, isCardTool } from "../bots/cardTools.ts";
import type { TodoAccess } from "../bots/todoClient.ts";
import type { BotBriefings } from "../bots/briefing.ts";
import type { BotWorker } from "../bots/BotDb.ts";
import { READONLY_TOOLS } from "../bots/readOnly.ts";
import { isWithin, type Orchestration } from "./Orchestration.ts";

export const MCP_SERVER_NAME = "agent-control";
const PROTOCOL_VERSION = "2025-06-18";

export interface ConductorToolDeps {
  orchestration: Orchestration;
  list: () => RunnerSession[];
  get: (id: string) => RunnerSession | null;
  launch: (request: RunnerLaunchRequest) => RunnerSession;
  isDirectory: (path: string) => Promise<boolean>;
  /** The to-do board, for bot conductors' card tools; absent where no app server is wired. */
  todos?: TodoAccess;
  close?: (id: string) => boolean;
  /** Types into a session's terminal, such as the command a new shell runs first. */
  write?: (id: string, data: string) => void;
  /** A session's recent terminal output as plain text, for a shell that has no last answer. */
  log?: (id: string, lines: number) => Promise<string | null>;
  /** How many workers a bot keeps open at once. */
  workerLimit?: (botId: string) => Promise<number>;
  briefings?: BotBriefings;
  now?: () => number;
  /** Starts a card at once when its kind's assignment allows starting without approval; returns what happened, or null. */
  autoStart?: (botId: string, cardId: string) => Promise<string | null>;
  /** Moves the bot into a fresh conversation once its current turn ends, opening with its note. */
  requestRotation?: (sessionId: string, note: string) => void;
  /** Keeps which work a bot handed to which conductor, so its chat can group the reports by that work. */
  recordWorker?: (worker: BotWorker) => void;
}

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const str = (description: string) => ({ type: "string", description });

export const CONDUCTOR_TOOLS: ToolDefinition[] = [
  {
    name: "list_projects",
    description:
      "List the projects you may open sessions in, with their worktree folders, and the other projects on the dashboard you can ask for with request_project.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_worktrees",
    description: "List the worktree folders inside your scope, with how many live sessions each has.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_sessions",
    description: "List the Agent Control sessions inside your scope: id, folder, status (idle/working/waiting/exited) and who delegated it.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "start_session",
    description:
      "Open a new Claude Code worker session in a worktree folder inside your scope and give it its first request. The worker reports back to you automatically each time it finishes a turn.",
    inputSchema: {
      type: "object",
      properties: { cwd: str("Absolute worktree folder, inside your scope"), prompt: str("The worker's first request") },
      required: ["cwd", "prompt"],
    },
  },
  {
    name: "start_terminal",
    description:
      "Open a shell terminal in a folder inside your scope, for a dev server, a test run or a log to watch. It is recorded as opened by you and shows under you on the dashboard; read_result shows its recent lines.",
    inputSchema: {
      type: "object",
      properties: {
        cwd: str("Absolute folder, inside your scope"),
        command: str("A command to run in it right away (optional)"),
        title: str("What the terminal is for, shown as its name on the dashboard (optional; the command is used when left out)"),
      },
      required: ["cwd"],
    },
  },
  {
    name: "send_to_session",
    description: "Send a follow-up message to a session in your scope. If it is busy, the message waits until its current turn ends.",
    inputSchema: {
      type: "object",
      properties: { session_id: str("Target session id"), text: str("Message to send") },
      required: ["session_id", "text"],
    },
  },
  {
    name: "read_result",
    description: "Read a session's status and its last answer.",
    inputSchema: { type: "object", properties: { session_id: str("Session id") }, required: ["session_id"] },
  },
  {
    name: "link_sessions",
    description:
      "Connect two sessions in your scope: kind 'report' sends the source's last answer to the target whenever the source finishes a turn; kind 'next' sends the target `prompt` (plus the source's last answer) when the source finishes.",
    inputSchema: {
      type: "object",
      properties: {
        from: str("Source session id"),
        to: str("Target session id"),
        kind: { type: "string", enum: ["report", "next"] },
        prompt: str("For 'next': what the target should do"),
      },
      required: ["from", "to", "kind"],
    },
  },
  {
    name: "request_worktree",
    description:
      "Ask the person to create a new git worktree for you. Nothing is created until they confirm on the dashboard; you get a message with the new folder (or the refusal) afterwards.",
    inputSchema: {
      type: "object",
      properties: {
        project: str("Project folder to make it in, one of list_projects. Leave it out for your own project"),
        branch: str("New branch name"),
        base: str("Branch to start from (optional)"),
        reason: str("Why it is needed, one sentence"),
        prompt: str("First request for a worker to open there once it exists (optional); that worker reports to you"),
      },
      required: ["branch", "reason"],
    },
  },
  {
    name: "request_project",
    description:
      "Ask the person to let you open sessions in one more project (a folder from list_projects' `others`, or one the person named). Nothing changes until they confirm on the dashboard; you get a message afterwards.",
    inputSchema: {
      type: "object",
      properties: { project: str("Absolute project folder"), reason: str("Why it is needed, one sentence") },
      required: ["project", "reason"],
    },
  },
];

const BOT_TOOLS: ToolDefinition[] = [
  ...CARD_TOOLS,
  {
    name: "save_briefing",
    description:
      "Save what you wrote for today. kind 'briefing': the morning briefing (also copied into today's diary note; give diary_markdown for the diary's version). kind 'digest': good-to-know lines for one project, added to that project's digest for the day.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["briefing", "digest"] },
        markdown: str("Korean markdown"),
        diary_markdown: str("For 'briefing': the diary's version, without the pull request list (optional)"),
        project: str("For 'digest': the project folder"),
      },
      required: ["kind", "markdown"],
    },
  },
  {
    name: "set_topic",
    description:
      "Name the subject this turn is about, before you answer; call it on every such turn, follow-ups included, since a turn without it is filed under 기타. The person's chat groups your turns under the keyword, so they can read one subject alone: keep it to one short word the person would say (U+, MIS, 토스, webp, 대시보드), reuse a keyword you already gave for the same or a close subject (팝업, not a new 팝업비율), and give an unrelated question its own new keyword even with no card behind it. Add a short Korean title, and the card_id or the conductor's session_id when the turn is about one.",
    inputSchema: {
      type: "object",
      properties: {
        keyword: str("One short word the chat groups the turn under, e.g. 'U+', 'MIS', '토스', 'webp', '대시보드'. Reuse it for the same work."),
        title: str("Short Korean name of the work, e.g. 'U+ VIP 쿠폰 문서' or '새 컴퓨터로 기록 옮기기'"),
        card_id: str("The to-do card the turn is about (optional)"),
        session_id: str("The conductor session the turn is about (optional)"),
      },
      required: ["keyword", "title"],
    },
  },
  {
    name: "close_session",
    description: "Close a conductor, session or terminal you opened once its work is done, so it no longer counts toward your limit.",
    inputSchema: { type: "object", properties: { session_id: str("Worker session id") }, required: ["session_id"] },
  },
  {
    name: "start_new_session",
    description:
      "Continue in a fresh conversation once this turn ends, when you finished a topic and the earlier context is no longer needed. The person keeps seeing one continuous chat with you. Put anything worth keeping long term into MEMORY.md first; the handoff note is the first thing your next conversation reads.",
    inputSchema: {
      type: "object",
      properties: { handoff: str("For your next conversation: open threads, what the person asked last, decisions still waiting. Korean, a few lines") },
      required: ["handoff"],
    },
  },
];

const START_CONDUCTOR: ToolDefinition = {
  name: "start_conductor",
  description:
    "Open a conductor session for one piece of work in a worktree folder inside your scope and give it its first request. The conductor opens and directs its own workers there and reports back to you each time it finishes a turn. Name the to-do card it works on so the conductor and every worker it opens are attached to the card.",
  inputSchema: {
    type: "object",
    properties: {
      cwd: str("Absolute worktree folder, inside your scope"),
      prompt: str("The conductor's first request"),
      card_id: str("The to-do card this conductor works on (optional)"),
    },
    required: ["cwd", "prompt"],
  },
};

const BOT_START_SESSION: ToolDefinition = {
  name: "start_session",
  description:
    "Open a Claude Code worker session yourself for a small piece of work that needs no conductor, in a worktree folder inside your scope, and give it its first request. It reports back to you each time it finishes a turn and counts toward your limit with your conductors. Name the to-do card it works on to attach it.",
  inputSchema: {
    type: "object",
    properties: {
      cwd: str("Absolute worktree folder, inside your scope"),
      prompt: str("The worker's first request"),
      card_id: str("The to-do card this session works on (optional)"),
    },
    required: ["cwd", "prompt"],
  },
};

/** A bot sits above conductors: it opens conductors or small sessions itself, and has the card and close tools. */
export function toolsFor(bot: boolean): ToolDefinition[] {
  if (!bot) return CONDUCTOR_TOOLS;
  return [...CONDUCTOR_TOOLS.map((tool) => (tool.name === "start_session" ? BOT_START_SESSION : tool)), START_CONDUCTOR, ...BOT_TOOLS];
}

export interface ConductorUnderBot {
  cwd: string;
  prompt: string;
  knownProjects: string[];
  cardId?: string;
  workersReadOnly?: boolean;
  /** What the work is called in the bot's chat: its card's title; the worktree folder's name when left out. */
  label?: string;
}

/** Opens a conductor confined to one worktree, directed by the bot `parentId` and reporting back to it. */
export function openConductorUnder(
  deps: Pick<ConductorToolDeps, "orchestration" | "launch" | "recordWorker">,
  parentId: string,
  input: ConductorUnderBot,
): RunnerSession {
  const conductor = {
    scope: { kind: "worktree" as const, root: input.cwd, paths: [input.cwd], projects: [] },
    knownProjects: [...input.knownProjects],
    ...(input.cardId ? { cardId: input.cardId } : {}),
    ...(input.workersReadOnly ? { workersReadOnly: true } : {}),
  };
  const session = deps.launch({ cwd: input.cwd, prompt: input.prompt, conductor });
  deps.orchestration.addConductor(session.id, conductor);
  deps.orchestration.connect(parentId, session.id, "delegate");
  deps.orchestration.connect(session.id, parentId, "report");
  const botId = deps.orchestration.conductor(parentId)?.bot;
  if (botId && deps.recordWorker) {
    deps.recordWorker({ sessionId: session.id, botId, label: input.label ?? basename(input.cwd), cardId: input.cardId ?? null, cwd: input.cwd, prompt: input.prompt, startedAt: Date.now() });
  }
  return session;
}

export function conductorInstructions(): string {
  return [
    "You are a conductor session in Agent Control. You plan the work and hand it to worker sessions with the agent-control MCP tools instead of doing it all yourself.",
    "- start_session opens a worker in a worktree inside your scope. Workers run without asking for approval and report their last answer back to you whenever they finish a turn.",
    "- start_terminal opens a shell for a dev server, a test run or a log to watch; it shows under you on the dashboard, and read_result shows its recent lines.",
    "- Messages that start with [Agent Control] come from the dashboard daemon (worker reports, notices that a worker waits on the person's answer, worktree and project results), not from the person.",
    "- After handing out work, end your turn and wait for the reports; decide the next step from each report. read_result shows a worker's status and last answer.",
    "- list_projects and list_worktrees show the projects and folders you may open sessions in. Worktrees a person adds later count too.",
    "- Need another project? Use request_project; the person confirms it first.",
    "- Need a new worktree? Use request_worktree; the person confirms it first. Give it a prompt and a worker opens there once it exists.",
  ].join("\n");
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

function arg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value.trim() : "";
}

const TERMINAL_LINES = 40;

function summary(session: RunnerSession, deps: ConductorToolDeps) {
  return {
    id: session.id,
    cwd: session.cwd,
    kind: session.kind,
    status: session.status,
    delegatedBy: deps.orchestration.parentOf(session.id),
    /** A question or tool approval only the person can answer, by tool name. */
    waitingForPerson: session.permission?.toolName ?? null,
  };
}

export async function callConductorTool(conductorId: string, name: string, args: Record<string, unknown>, deps: ConductorToolDeps): Promise<ToolResult> {
  const { orchestration } = deps;
  const conductor = orchestration.conductor(conductorId);
  if (!conductor) return fail("This session is not a conductor.");
  if (conductor.bot && isCardTool(name)) {
    if (!deps.todos) return fail("The to-do board is not reachable from here.");
    const result = await callCardTool(name, args, deps.todos);
    if (name !== "classify_card" || result.isError || !deps.autoStart) return result;
    const started = await deps.autoStart(conductor.bot, arg(args, "card_id"));
    return started ? ok(`Classified. ${started}`) : result;
  }
  const ownWorkers = () => deps.list().filter((session) => session.status !== "exited" && orchestration.parentOf(session.id) === conductorId);
  // Terminals stay outside the bot's limit: they run commands, not Claude turns.
  const overLimit = async (botId: string): Promise<string | null> => {
    if (!deps.workerLimit) return null;
    const limit = await deps.workerLimit(botId);
    const open = ownWorkers().filter((session) => session.kind !== "shell");
    return open.length >= limit
      ? `You already have ${open.length} conductors and sessions open (limit ${limit}): ${open.map((session) => session.id).join(", ")}. Close a finished one with close_session first.`
      : null;
  };
  const cardTitle = async (cardId: string): Promise<string | undefined> =>
    cardId && deps.todos ? (await deps.todos.read().catch(() => null))?.cards.find((each) => each.id === cardId)?.title : undefined;
  const folders = await orchestration.scopeFolders(conductorId);
  const within = (cwd: string) => folders.some((folder) => isWithin(cwd, folder));
  const inScopeSession = (id: string): RunnerSession | null => {
    const session = deps.get(id);
    return session && id !== conductorId && within(session.cwd) ? session : null;
  };
  const attach = async (cardId: string, sessionId: string): Promise<string> => {
    if (!cardId || !deps.todos) return "";
    return deps.todos
      .apply({ type: "session-attach", cardId, sessionId }, "sia")
      .then(() => ` Attached to card ${cardId}.`)
      .catch((error: unknown) => ` Could not attach it to card ${cardId}: ${error instanceof Error ? error.message : String(error)}.`);
  };
  const openFolder = async (cwd: string): Promise<string | null> => {
    if (!isAbsolute(cwd) || !within(cwd)) {
      return `${cwd || "(empty)"} is outside your scope. Allowed folders: ${folders.join(", ")}. Use request_worktree for a new worktree or request_project for another project.`;
    }
    return (await deps.isDirectory(cwd)) ? null : `${cwd} does not exist.`;
  };

  switch (name) {
    case "list_projects": {
      const projects = await orchestration.scopeProjects(conductorId);
      const others = conductor.knownProjects.filter((project) => !conductor.scope.projects.includes(project));
      return ok(JSON.stringify({ projects, worktreeGrants: conductor.scope.paths, others }, null, 2));
    }
    case "list_worktrees": {
      const live = deps.list().filter((session) => session.status !== "exited" && session.id !== conductorId);
      const worktrees = folders.map((folder) => ({ path: folder, sessions: live.filter((session) => isWithin(session.cwd, folder)).length }));
      return ok(JSON.stringify(worktrees, null, 2));
    }
    case "list_sessions": {
      const sessions = deps.list().filter((session) => session.id !== conductorId && within(session.cwd));
      return ok(JSON.stringify({ scope: conductor.scope, sessions: sessions.map((session) => summary(session, deps)) }, null, 2));
    }
    case "start_session": {
      const cwd = arg(args, "cwd");
      const prompt = arg(args, "prompt");
      if (!prompt) return fail("prompt is required.");
      const refused = await openFolder(cwd);
      if (refused) return fail(refused);
      if (conductor.bot) {
        const full = await overLimit(conductor.bot);
        if (full) return fail(full);
      }
      const worker = deps.launch({ cwd, prompt, ...(conductor.workersReadOnly ? { disallowedTools: [...READONLY_TOOLS] } : {}) });
      orchestration.connect(conductorId, worker.id, "delegate");
      orchestration.connect(worker.id, conductorId, "report");
      const cardId = conductor.bot ? arg(args, "card_id") : (conductor.cardId ?? "");
      if (conductor.bot && deps.recordWorker) {
        const label = (await cardTitle(cardId)) ?? basename(cwd);
        deps.recordWorker({ sessionId: worker.id, botId: conductor.bot, label, cardId: cardId || null, cwd, prompt, startedAt: Date.now() });
      }
      const attached = await attach(cardId, worker.id);
      return ok(`Started worker ${worker.id} in ${cwd}. It will report back when it finishes a turn.${attached}`);
    }
    case "start_terminal": {
      if (conductor.workersReadOnly) return fail("Your work only reads; a terminal could change files, so it is not opened.");
      const cwd = arg(args, "cwd");
      const refused = await openFolder(cwd);
      if (refused) return fail(refused);
      const command = arg(args, "command");
      const title = arg(args, "title").trim() || command.trim();
      const shell = deps.launch({ cwd, kind: "shell", ...(title ? { title } : {}) });
      orchestration.connect(conductorId, shell.id, "delegate");
      if (command) deps.write?.(shell.id, `${command}\r`);
      return ok(`Opened terminal ${shell.id} in ${cwd}${command ? ` running \`${command}\`` : ""}. read_result shows its recent lines.`);
    }
    case "start_conductor": {
      if (!conductor.bot) return fail(`Unknown tool ${name}.`);
      const cwd = arg(args, "cwd");
      const prompt = arg(args, "prompt");
      if (!prompt) return fail("prompt is required.");
      const refused = await openFolder(cwd);
      if (refused) return fail(refused);
      const full = await overLimit(conductor.bot);
      if (full) return fail(full);
      const cardId = arg(args, "card_id");
      const title = await cardTitle(cardId);
      const launched = openConductorUnder(deps, conductorId, { cwd, prompt, knownProjects: conductor.knownProjects, ...(cardId ? { cardId } : {}), ...(title ? { label: title } : {}) });
      const attached = await attach(cardId, launched.id);
      return ok(`Started conductor ${launched.id} in ${cwd}. It opens its own workers and reports back when it finishes a turn.${attached}`);
    }
    case "send_to_session": {
      const target = inScopeSession(arg(args, "session_id"));
      const text = arg(args, "text");
      if (!target) return fail("No such session in your scope.");
      if (!text) return fail("text is required.");
      const queued = target.status !== "idle" || target.permission !== null;
      if (!orchestration.deliver(target.id, text, null)) return fail("The session has exited.");
      return ok(queued ? `Session ${target.id} is busy; the message is queued until its turn ends.` : `Sent to ${target.id}.`);
    }
    case "read_result": {
      const target = inScopeSession(arg(args, "session_id"));
      if (!target) return fail("No such session in your scope.");
      if (target.kind === "shell") {
        const recentLines = (await deps.log?.(target.id, TERMINAL_LINES)) ?? null;
        return ok(JSON.stringify({ ...summary(target, deps), shell: target.shell ?? null, recentLines }, null, 2));
      }
      return ok(JSON.stringify({ ...summary(target, deps), lastAnswer: orchestration.lastAnswer(target.id) }, null, 2));
    }
    case "link_sessions": {
      const kind = arg(args, "kind");
      const from = inScopeSession(arg(args, "from")) ?? (arg(args, "from") === conductorId ? deps.get(conductorId) : null);
      const to = inScopeSession(arg(args, "to")) ?? (arg(args, "to") === conductorId ? deps.get(conductorId) : null);
      if (kind !== "report" && kind !== "next") return fail("kind must be 'report' or 'next'.");
      if (!from || !to) return fail("Both sessions must be in your scope.");
      const link = orchestration.connect(from.id, to.id, kind, arg(args, "prompt") || null);
      return link ? ok(`Linked ${from.id} -> ${to.id} (${kind}).`) : fail("Could not link these sessions.");
    }
    case "request_worktree": {
      const branch = arg(args, "branch");
      const reason = arg(args, "reason");
      if (!/^[\w./-]{1,120}$/.test(branch)) return fail("branch must be a plain branch name.");
      if (!reason) return fail("reason is required.");
      if (conductor.worktreeRequest) return fail("A worktree request is already waiting for the person.");
      const named = arg(args, "project").replace(/\/+$/, "");
      const isApp = conductor.scope.kind === "app";
      // A project or worktree conductor without a named project means its own; only an app conductor has no own project.
      const project = named || (isApp && conductor.scope.projects.length === 1 ? (conductor.scope.projects[0] ?? null) : null);
      if (named && !conductor.scope.projects.includes(named)) return fail(`${named} is not one of your projects: ${conductor.scope.projects.join(", ") || "(none)"}. Use request_project first.`);
      if (!project && isApp) return fail(`Name the project: one of ${conductor.scope.projects.join(", ") || "(none — use request_project first)"}.`);
      orchestration.requestWorktree(conductorId, { project, branch, base: arg(args, "base") || null, reason, prompt: arg(args, "prompt") || null });
      return ok("Asked the person on the dashboard. You will get a message when they confirm or decline.");
    }
    case "request_project": {
      const project = arg(args, "project").replace(/\/+$/, "");
      const reason = arg(args, "reason");
      if (!isAbsolute(project)) return fail("project must be an absolute folder.");
      if (!reason) return fail("reason is required.");
      if (conductor.scope.projects.includes(project)) return ok("That project is already yours.");
      if (conductor.projectRequest) return fail("A project request is already waiting for the person.");
      if (!(await deps.isDirectory(project))) return fail(`${project} does not exist.`);
      orchestration.requestProject(conductorId, { path: project, reason });
      return ok("Asked the person on the dashboard. You will get a message when they confirm or decline.");
    }
    case "save_briefing": {
      if (!conductor.bot || !deps.briefings) return fail(`Unknown tool ${name}.`);
      const markdown = typeof args.markdown === "string" ? args.markdown.trim() : "";
      if (!markdown) return fail("markdown is required.");
      const now = deps.now?.() ?? Date.now();
      if (arg(args, "kind") === "briefing") {
        const diary = typeof args.diary_markdown === "string" && args.diary_markdown.trim() ? args.diary_markdown.trim() : null;
        return ok(await deps.briefings.saveBriefing(conductor.bot, markdown, diary, now));
      }
      if (arg(args, "kind") !== "digest") return fail("kind must be 'briefing' or 'digest'.");
      const project = arg(args, "project");
      if (!project) return fail("project is required for a digest.");
      await deps.briefings.saveDigest(conductor.bot, project, markdown, now);
      return ok("Added to today's digest.");
    }
    case "start_new_session": {
      if (!conductor.bot || !deps.requestRotation) return fail(`Unknown tool ${name}.`);
      const note = typeof args.handoff === "string" ? args.handoff.trim() : "";
      if (!note) return fail("handoff is required.");
      deps.requestRotation(conductorId, note);
      return ok("You continue in a fresh conversation after this turn ends. Finish your reply to the person now.");
    }
    case "set_topic": {
      if (!conductor.bot) return fail(`Unknown tool ${name}.`);
      if (!arg(args, "keyword")) return fail("keyword is required: one short word such as U+ or MIS.");
      return arg(args, "title") ? ok("Topic noted.") : fail("title is required.");
    }
    case "close_session": {
      if (!conductor.bot || !deps.close) return fail(`Unknown tool ${name}.`);
      const id = arg(args, "session_id");
      if (!ownWorkers().some((session) => session.id === id)) return fail("Only an open conductor, session or terminal you started can be closed.");
      return deps.close(id) ? ok(`Closed ${id}.`) : fail("That session is already closed.");
    }
    default:
      return fail(`Unknown tool ${name}.`);
  }
}

interface JsonRpcRequest {
  id: string | number | null;
  method: string;
  params: Record<string, unknown>;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

function rpcOf(body: unknown): JsonRpcRequest | null {
  const raw = record(body);
  if (!raw || typeof raw.method !== "string") return null;
  const id = typeof raw.id === "string" || typeof raw.id === "number" ? raw.id : null;
  return { id, method: raw.method, params: record(raw.params) ?? {} };
}

/**
 * One MCP JSON-RPC message over the Streamable HTTP transport, answered as plain JSON.
 * Returns null for notifications, which get an empty 202.
 */
export async function handleMcpMessage(conductorId: string, body: unknown, deps: ConductorToolDeps): Promise<Record<string, unknown> | null> {
  const rpc = rpcOf(body);
  if (!rpc) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
  if (rpc.id === null) return null;
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: rpc.id, result });
  switch (rpc.method) {
    case "initialize": {
      const requested = rpc.params.protocolVersion;
      return reply({
        protocolVersion: typeof requested === "string" ? requested : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: MCP_SERVER_NAME, version: "1.0.0" },
        instructions: conductorInstructions(),
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: toolsFor(deps.orchestration.conductor(conductorId)?.bot != null) });
    case "tools/call": {
      const name = typeof rpc.params.name === "string" ? rpc.params.name : "";
      return reply(await callConductorTool(conductorId, name, record(rpc.params.arguments) ?? {}, deps));
    }
    default:
      return { jsonrpc: "2.0", id: rpc.id, error: { code: -32601, message: `Method not found: ${rpc.method}` } };
  }
}
