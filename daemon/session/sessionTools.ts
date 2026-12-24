import { isAbsolute } from "node:path";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import { callSimulatorTool, isSimulatorTool, SIMULATOR_RULE, SIMULATOR_TOOLS, type SimulatorAccess } from "../canvas/simulatorTools.ts";
import { MCP_SERVER_NAME } from "../orchestration/conductorMcp.ts";
import { isWithin } from "../orchestration/Orchestration.ts";
import { openedText, TERMINAL_CLOSE_RULE, type SessionTerminals } from "./SessionTerminals.ts";
import { callUiTool, RENDER_UI_TOOL, UI_TOOL, uiInstructions } from "../ui/uiMcp.ts";

const PROTOCOL_VERSION = "2025-06-18";
const TERMINAL_LINES = 40;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

/** What a session a person opened needs from the daemon to open sessions and terminals beside it. */
export interface SessionToolDeps {
  get: (id: string) => RunnerSession | null;
  launch: (request: RunnerLaunchRequest) => RunnerSession;
  connect: (from: string, to: string, kind: "delegate") => void;
  parentOf: (id: string) => string | null;
  lastAnswer: (id: string) => string | null;
  terminals: Pick<SessionTerminals, "open" | "close">;
  log?: (id: string, lines: number) => Promise<string | null>;
  /** Every worktree of the git project a folder belongs to. */
  worktreesOf: (folder: string) => Promise<string[]>;
  /** The project folders registered on the dashboard. */
  projects?: () => Promise<string[]>;
  isDirectory: (path: string) => Promise<boolean>;
  /** The canvas a session started from it reads and picks its branch on. */
  canvas?: CanvasToolAccess;
  simulators?: SimulatorAccess;
}

export interface CanvasToolAccess {
  branchesOf: (id: string) => Promise<string[]>;
  choose: (id: string, label: string) => Promise<boolean>;
  read: (id: string) => Promise<string | null>;
}

const str = (description: string) => ({ type: "string", description });

export const SESSION_TOOLS = [
  {
    name: "start_session",
    description:
      "Open a new Claude Code session on the sia dashboard in a worktree of your project or of any other project on the dashboard, and give it its first request. Use it when the person asks for a new session. It shows as opened by you; it does not report back.",
    inputSchema: {
      type: "object",
      properties: { cwd: str("Absolute worktree folder of a project on the dashboard"), prompt: str("The new session's first request") },
      required: ["cwd", "prompt"],
    },
  },
  {
    name: "start_terminal",
    description:
      "Open a shell terminal on the sia dashboard in a worktree of your project or of any other project on the dashboard, for a build, a dev server, a full test run or a log to watch, so the person sees the output. read_result shows its recent lines. A terminal you opened in the same folder is used again when its command has finished; the result says whether it was reused or opened.",
    inputSchema: {
      type: "object",
      properties: {
        cwd: str("Absolute worktree folder of a project on the dashboard"),
        command: str("A command to run in it right away (optional)"),
        title: str("What the terminal is for, shown as its name (optional; the command is used when left out)"),
      },
      required: ["cwd"],
    },
  },
  {
    name: "read_result",
    description: "Read the status and last answer of a session you opened, or the recent lines of a terminal you opened and whether its command still runs.",
    inputSchema: { type: "object", properties: { session_id: str("Session or terminal id") }, required: ["session_id"] },
  },
  {
    name: "close_terminal",
    description: `Close a terminal you opened with start_terminal, stopping whatever still runs in it. ${TERMINAL_CLOSE_RULE} A terminal the person opened cannot be closed.`,
    inputSchema: { type: "object", properties: { session_id: str("Terminal id") }, required: ["session_id"] },
  },
  ...SIMULATOR_TOOLS,
];

export const READ_CANVAS_TOOL = {
  name: "read_canvas",
  description:
    "Read what the person linked to you on the sia canvas: your task, the notes pointing at you and the names of the secrets in your environment. Use it when those notes may have changed.",
  inputSchema: { type: "object", properties: {} },
};

function chooseBranchTool(branches: string[]) {
  return {
    name: "choose_branch",
    description: "Pick which arrow the work follows after you on the sia canvas. Call it once before you end your turn.",
    inputSchema: {
      type: "object",
      properties: { branch: { type: "string", enum: branches }, reason: str("Why this branch, one sentence") },
      required: ["branch", "reason"],
    },
  };
}

const SESSION_TOOL_NAMES: ReadonlySet<string> = new Set([...SESSION_TOOLS.map((tool) => tool.name), READ_CANVAS_TOOL.name, "choose_branch"]);

export function sessionInstructions(): string {
  return [
    `The ${MCP_SERVER_NAME} MCP tools open work beside you on the dashboard, where the person can see it:`,
    "- The person asks for a new session: open it with start_session instead of answering in this one. It may open in a worktree of your project or of any project on the dashboard.",
    "- Builds, dev servers, full test runs, watchers and logs: run them with start_terminal, not with your own Bash, then check them with read_result. Short checks whose output you need at once may stay in Bash.",
    `- ${TERMINAL_CLOSE_RULE}`,
    `- ${SIMULATOR_RULE}`,
    "- The person asks for a new worktree: use the ac-worktree skill, which makes it the way the dashboard does so it shows on the board; then start_session there if work should start.",
  ].join("\n");
}

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

function arg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value.trim() : "";
}

export async function callSessionTool(sessionId: string, name: string, args: Record<string, unknown>, deps: SessionToolDeps): Promise<ToolResult> {
  const self = deps.get(sessionId);
  if (!self) return fail("This session is not known to the dashboard.");
  const openFolder = async (cwd: string): Promise<string | null> => {
    const projects = [self.cwd, ...((await deps.projects?.()) ?? [])];
    const folders = [...new Set((await Promise.all(projects.map((project) => deps.worktreesOf(project)))).flat())];
    if (!isAbsolute(cwd) || !folders.some((folder) => isWithin(cwd, folder))) {
      return `${cwd || "(empty)"} is not a worktree of a project on the dashboard. Allowed folders: ${folders.join(", ")}. For a new worktree use the ac-worktree skill first.`;
    }
    return (await deps.isDirectory(cwd)) ? null : `${cwd} does not exist.`;
  };

  if (isSimulatorTool(name)) return callSimulatorTool(sessionId, name, args, deps.simulators);
  switch (name) {
    case "start_session": {
      const cwd = arg(args, "cwd");
      const prompt = arg(args, "prompt");
      if (!prompt) return fail("prompt is required.");
      const refused = await openFolder(cwd);
      if (refused) return fail(refused);
      const opened = deps.launch({ cwd, prompt });
      deps.connect(sessionId, opened.id, "delegate");
      return ok(`Opened session ${opened.id} in ${cwd} on the dashboard.`);
    }
    case "start_terminal": {
      const cwd = arg(args, "cwd");
      const refused = await openFolder(cwd);
      if (refused) return fail(refused);
      const command = arg(args, "command");
      const title = arg(args, "title") || command;
      const terminal = { cwd, command, title };
      return ok(openedText(deps.terminals.open(sessionId, terminal), terminal));
    }
    case "close_terminal": {
      const id = arg(args, "session_id");
      return deps.terminals.close(sessionId, id) ? ok(`Closed ${id}.`) : fail("Only an open terminal you opened with start_terminal can be closed.");
    }
    case "read_result": {
      const id = arg(args, "session_id");
      const target = deps.parentOf(id) === sessionId ? deps.get(id) : null;
      if (!target) return fail("Only a session or terminal you opened can be read.");
      const base = { id: target.id, cwd: target.cwd, kind: target.kind, status: target.status };
      if (target.kind === "shell") return ok(JSON.stringify({ ...base, shell: target.shell ?? null, recentLines: (await deps.log?.(target.id, TERMINAL_LINES)) ?? null }, null, 2));
      return ok(JSON.stringify({ ...base, lastAnswer: deps.lastAnswer(target.id) }, null, 2));
    }
    case "read_canvas": {
      const text = await deps.canvas?.read(sessionId);
      return text ? ok(text) : fail("This session was not started from the canvas.");
    }
    case "choose_branch": {
      const branch = arg(args, "branch");
      const branches = (await deps.canvas?.branchesOf(sessionId)) ?? [];
      if (!(await deps.canvas?.choose(sessionId, branch))) return fail(`Pick one of: ${branches.join(", ") || "(no branches)"}.`);
      return ok(`Picked '${branch}'. End your turn now; your answer goes along that arrow.`);
    }
    default:
      return fail(`Unknown tool ${name}.`);
  }
}

async function sessionToolsOf(sessionId: string, deps: SessionToolDeps) {
  const branches = (await deps.canvas?.branchesOf(sessionId)) ?? [];
  return [UI_TOOL, ...SESSION_TOOLS, ...(deps.canvas ? [READ_CANVAS_TOOL] : []), ...(branches.length > 0 ? [chooseBranchTool(branches)] : [])];
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

/** The MCP server of a session a person opened: render_ui plus the tools that open work beside it. */
export async function handleSessionMessage(sessionId: string, body: unknown, deps: SessionToolDeps): Promise<Record<string, unknown> | null> {
  const raw = record(body);
  if (!raw || typeof raw.method !== "string") return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
  const id = typeof raw.id === "string" || typeof raw.id === "number" ? raw.id : null;
  if (id === null) return null;
  const params = record(raw.params) ?? {};
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  switch (raw.method) {
    case "initialize":
      return reply({
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: MCP_SERVER_NAME, version: "1.0.0" },
        instructions: [uiInstructions(), sessionInstructions()].join("\n\n"),
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: await sessionToolsOf(sessionId, deps) });
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      const args = record(params.arguments) ?? {};
      if (name === RENDER_UI_TOOL) return reply(callUiTool(args));
      if (SESSION_TOOL_NAMES.has(name)) return reply(await callSessionTool(sessionId, name, args, deps));
      return reply(fail(`Unknown tool ${name}.`));
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${raw.method}` } };
  }
}
