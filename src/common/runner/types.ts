import type { WorkerHandoffState } from "../handoff/worker";
import type { ConductorLaunch, SessionOrchestration } from "../orchestration/types";
import type { TemplateRun } from "../templates/types";

export const RUNNER_PORT = 3198;

export const DICTATION_HANDLE = "dictation";

export type RunnerStatus = "idle" | "working" | "waiting" | "exited";

export type RunnerSessionKind = "claude" | "shell";

/**
 * Claude Code's `used_percentage` is measured against the window it compacts at, which is smaller than the
 * model's window; `windowSize` is the model's window, the one a terminal status line divides by.
 */
export interface SessionContext {
  percent: number;
  /** Input tokens of the last answer, cache included; null when Claude Code sent only the share. */
  tokens: number | null;
  windowSize: number | null;
}

export interface RunnerSession {
  id: string;
  cwd: string;
  kind: RunnerSessionKind;
  status: RunnerStatus;
  /** The last turn was stopped with Esc; cleared by the next prompt. */
  interrupted: boolean;
  prompted: boolean;
  startedAt: number;
  updatedAt: number;
  exitCode: number | null;
  model: string | null;
  /** The model id Claude Code reports (`claude-opus-5-5`), the one `--model` takes; absent before the first report. */
  modelId?: string | null;
  /** How full the conversation is, from Claude Code's status line input; null before the first answer and after /clear. */
  context: SessionContext | null;
  /** Effort level from Claude Code's status line input; null before the first report or on a model without effort. */
  effort: string | null;
  /**
   * Claude Code's permission mode (`default`, `acceptEdits`, `plan`, `auto`, `bypassPermissions`, …),
   * from the launch flag, hook payloads and the mode line under the prompt box; null for shells.
   */
  permissionMode: string | null;
  /**
   * The Claude Code session the terminal is on now, from hook payloads. It moves away from `id`
   * when `/resume` or `/clear` is run inside the terminal; null until the first hook arrives.
   */
  conversationId: string | null;
  permission: RunnerPermission | null;
  /** Filled by the daemon's orchestration store; null from older daemons. */
  orchestration: SessionOrchestration | null;
  /** What a shell session is doing; null for Claude sessions and from older daemons. */
  shell?: ShellState | null;
  /** How a canvas agent was started, kept so a daemon restart brings it back the same way. */
  agent?: AgentLaunch;
  /** The work a shell was opened for, given when it was opened; null for Claude sessions and from older daemons. */
  title?: string | null;
  /** Filled by the daemon's worker handoff: a handoff under way or failed. */
  handoff?: WorkerHandoffState | null;
  /** Filled by the daemon's worker handoff: the session this one replaces. */
  handedOverFrom?: string | null;
}

export interface ShellState {
  /** False when the shell has no command marks (not zsh, or started before the daemon added them). */
  integrated: boolean;
  /** The command line running now; null at the prompt. */
  running: { command: string; since: number } | null;
  /** The last command that finished. */
  lastExit: { command: string; code: number; at: number } | null;
  /** Ports the running command's processes listen on. */
  ports: number[];
  /** The folder the shell is in now, reported at each prompt; absent before the first prompt and from older daemons. */
  cwd?: string;
}

export type RunnerPermissionSuggestion = Record<string, unknown>;

export interface RunnerPermission {
  id: string;
  receivedAt: number;
  toolName: string;
  toolInput: Record<string, unknown>;
  suggestions: RunnerPermissionSuggestion[];
}

export type RunnerPermissionAnswer =
  | { behavior: "allow"; suggestionIndex: number | null }
  | { behavior: "answer"; answers: Record<string, string> }
  | { behavior: "deny"; message: string };

export interface RunnerUsageWindow {
  percent: number;
  resetsAt: string | null;
}

export interface RunnerUsage {
  session: RunnerUsageWindow | null;
  weekly: RunnerUsageWindow | null;
  receivedAt: number;
}

export const RUNNER_USAGE_FILE = "usage.json";

/** A keychain entry: the canvas secret note `item` holds the environment variable `key`. */
export interface SecretRef {
  item: string;
  key: string;
}

export interface AgentLaunch {
  harness: string;
  secrets: SecretRef[];
  model: string | null;
  effort: string | null;
}

export interface RunnerLaunchRequest {
  cwd: string;
  prompt?: string;
  resumeSessionId?: string;
  kind?: RunnerSessionKind;
  /** A shell's title: the work it is opened for. Claude sessions ignore it. */
  title?: string;
  /** Launches the session as a conductor: it gets the daemon's orchestration tools. */
  conductor?: ConductorLaunch;
  model?: string;
  effort?: string;
  judge?: boolean;
  /** Daemon-only: text appended after the conductor's role, such as a bot's rules and files. */
  extraRole?: string;
  /** Daemon-only: tools the session is never given, such as a bot's connector write tools. */
  disallowedTools?: string[];
  /** A canvas agent's role rules and linked notes, appended to its system prompt. */
  harness?: string;
  /** Read from the keychain into the process environment at every start; never on the command line. */
  secrets?: SecretRef[];
  /** Daemon-only: a session handed off from another starts in that one's mode instead of `bypassPermissions`. */
  permissionMode?: string;
}

export interface RunnerInputRequest {
  text: string;
  submit?: boolean;
  raw?: boolean;
}

export const RUNNER_HOOK_EVENTS = ["SessionStart", "UserPromptSubmit", "PostToolUse", "Notification", "Stop", "PreCompact"] as const;

export type RunnerHookEvent = (typeof RUNNER_HOOK_EVENTS)[number];

export type TerminalServerMessage =
  | { type: "output"; data: string }
  | { type: "exit"; exitCode: number };

export type TerminalClientMessage =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number };

export interface SessionsMessage {
  type: "sessions";
  sessions: RunnerSession[];
  runs?: TemplateRun[];
}
