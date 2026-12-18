import type { A2uiMessage } from "@/common/a2ui/messages";
import type { UiAction } from "@/common/a2ui/actionText";
import type { RunnerQuestion } from "@/common/runner/questions";
import type { SessionLineage } from "@/common/handoff/lineage";

export type TitleSource = "custom" | "ai" | "none";

export type SessionOrigin = "human" | "headless" | "spawned";

export interface SessionBookmark {
  name: string;
  memo: string;
  createdAt: string;
  lastOpenedAt: string | null;
}

export interface SessionSummary {
  sessionId: string;
  title: string;
  titleSource: TitleSource;
  cwd: string | null;
  project: string | null;
  cwdExists: boolean;
  gitBranch: string | null;
  firstPrompt: string | null;
  lastPrompt: string | null;
  lastMessage: string | null;
  startedAt: number | null;
  updatedAt: number;
  sizeBytes: number;
  origin: SessionOrigin;
  bookmark: SessionBookmark | null;
  /** The conversations this one continued from and in after a handoff; filled by the sessions route. */
  lineage?: SessionLineage;
}

export type SessionsResponse =
  | { ok: true; sessions: SessionSummary[]; scannedAt: number }
  | { ok: false; error: string };

export interface SessionRef {
  id: string;
  title: string | null;
  titleSource: TitleSource;
  bookmark: SessionBookmark | null;
}

export type ToolStatus = "running" | "ok" | "error" | "stopped";

export type ActivityStep =
  /** `queued`: typed while Claude was busy and not taken in yet. */
  | { kind: "prompt"; id: string; at: number | null; text: string; queued?: true }
  | { kind: "text"; id: string; at: number | null; text: string }
  /** What Claude thought before answering; the terminal prints it dimmed above the answer. */
  | { kind: "thinking"; id: string; at: number | null; text: string }
  /** Output Claude Code printed itself — a local slash command or a `!` shell command — not the model. */
  | { kind: "output"; id: string; at: number | null; text: string; error: boolean }
  | {
      kind: "tool";
      id: string;
      at: number | null;
      name: string;
      summary: string | null;
      detail: string | null;
      /** A markdown file as it stood after this Write/Edit, so the chat can render it instead of raw JSON. */
      document: ToolDocument | null;
      /** What the call printed, cut short; null until it returns, when it printed nothing, or outside the chat. */
      result: string | null;
      status: ToolStatus;
      /** For a sia tool in the chat: the cards and sessions it points at, and the topic a bot set. */
      refs?: ToolRefs;
    }
  /** An AskUserQuestion call with the answers the user picked, null until they answer. */
  | { kind: "question"; id: string; at: number | null; questions: RunnerQuestion[]; answers: Record<string, string> | null; status: ToolStatus }
  /** An ExitPlanMode call: the plan Claude asked to approve, and the user's reply when they rejected it. */
  | { kind: "plan"; id: string; at: number | null; plan: string; status: ToolStatus; feedback: string | null }
  /** A render_ui call: the A2UI surface the agent drew, and what the person did with it, null until they act. */
  | { kind: "ui"; id: string; at: number | null; surfaceId: string; messages: A2uiMessage[]; status: ToolStatus; action: UiAction | null };

/** The work a sia tool call names, which lets a bot's chat tell its turns apart by topic. */
export interface ToolRefs {
  cardIds: string[];
  sessionIds: string[];
  /** The title the bot gave its turn with set_topic. */
  topic: string | null;
  /** The short keyword the bot gave its turn with set_topic (U+, MIS), which the chat's topic chips group by. */
  keyword: string | null;
}

export interface ToolDocument {
  path: string;
  content: string;
}

export type ActivityResponse =
  | { ok: true; steps: ActivityStep[]; updatedAt: number }
  | { ok: false; error: string };

export interface ConversationTurn {
  id: string;
  at: number | null;
  prompt: string;
  answer: string | null;
}

export type ConversationResponse =
  | { ok: true; turns: ConversationTurn[]; updatedAt: number }
  | { ok: false; error: string };
