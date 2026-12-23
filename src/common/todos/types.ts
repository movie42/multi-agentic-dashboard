export const TODO_STATUS_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "violet", "gray"] as const;

export type TodoStatusColor = (typeof TODO_STATUS_COLORS)[number];

export interface TodoStatus {
  id: string;
  name: string;
  /** When a card belongs here, in one line; agents read it to decide moves. */
  description: string;
  /** Statuses an agent may move a card to from here. People may move anywhere. */
  next: string[];
  /** The swatch cards in this status are tinted with; boards saved before it read gray · blue · green by position. */
  color: TodoStatusColor;
}

export interface TodoColumn {
  id: string;
  name: string;
  statusIds: string[];
  hidden: boolean;
}

export interface TodoJira {
  key: string;
  url: string;
}

export type TodoLinkKind = "slack" | "notion" | "figma" | "github-pr" | "other";

export interface TodoLink {
  kind: TodoLinkKind;
  url: string;
}

export const TODO_PROPOSAL_ORIGINS = ["slack", "notion", "figma", "jira"] as const;

/** Where a card came from: a Jira import, or a proposal 시아 brought in from one of these. */
export type TodoCardOrigin = (typeof TODO_PROPOSAL_ORIGINS)[number] | null;

/** The status 시아's proposals land in; created after the first status the first time one comes in. */
export const INBOX_STATUS_ID = "st-inbox";
export const INBOX_STATUS_NAME = "들어온 것";

/** The Jira story a sub-issue belongs to; the schedule view shows the sub-issue under it. */
export interface TodoJiraParent {
  key: string;
  summary: string;
}

export interface TodoPendingLaunch {
  worktreePath: string;
  at: number;
}

export const TODO_CARD_KINDS = ["implement", "bug", "review", "research", "docs", "human"] as const;

export type TodoCardKind = (typeof TODO_CARD_KINDS)[number];

export const TODO_CARD_KIND_LABEL: Record<TodoCardKind, string> = {
  implement: "구현",
  bug: "버그",
  review: "리뷰 반영",
  research: "조사",
  docs: "문서",
  human: "사람이 할 일",
};

/** Actors a caller other than the screen may name in the `X-Todo-Actor` header of `/api/todos`. */
export const TODO_HEADER_ACTORS = ["sia", "system"] as const;

export const TODO_ACTOR_HEADER = "x-todo-actor";

/** The person, or a sia by her id. */
export type TodoAssignee = "me" | (string & {});

/** Who changed the board: me on screen, the to-do agent, 시아, or the app on its own (auto-linking, imports, session facts). */
export type TodoActor = "user" | "agent" | "sia" | "system";

export interface TodoActivity {
  at: number;
  actor: TodoActor;
  text: string;
  sessionId: string | null;
  url: string | null;
}

export interface TodoNowLine {
  text: string;
  at: number;
}

export interface TodoCard {
  id: string;
  title: string;
  memo: string;
  statusId: string;
  jira: TodoJira[];
  links: TodoLink[];
  sessionIds: string[];
  /** Sessions the user detached; auto-linking never attaches them to this card again. */
  ignoredSessionIds: string[];
  repo: string | null;
  worktreePath: string | null;
  hidden: boolean;
  agentMovedAt: number | null;
  doneSuggestedAt: number | null;
  pendingLaunch: TodoPendingLaunch | null;
  /** When the card entered the last status; cleared when it leaves. */
  doneAt: number | null;
  /** Set a day after `doneAt`; archived cards leave the board and show in the archive list. */
  archivedAt: number | null;
  origin: TodoCardOrigin;
  /** Local calendar day "YYYY-MM-DD"; the sprint is the week holding it. Null means backlog. */
  dueDate: string | null;
  /** Local calendar day the work starts, never after `dueDate`; null shows the card as a single deadline mark. */
  startDate: string | null;
  jiraParent: TodoJiraParent | null;
  /** Whether the first Jira key's parent has been read; Jira is asked once per card. */
  jiraParentChecked: boolean;
  assignee: TodoAssignee | null;
  kind: TodoCardKind | null;
  /** What is happening on the card right now, in one line; written by 시아 or the app. */
  nowLine: TodoNowLine | null;
  /** Oldest first, the latest `TODO_ACTIVITY_LIMIT` lines. */
  activity: TodoActivity[];
  createdAt: number;
  updatedAt: number;
}

export interface TodoSync {
  jiraImportedAt: number | null;
  /** Sources of proposals I deleted from the inbox, so the same post is not proposed again. */
  dismissedSources: string[];
  /** The Jira status each issue on the board had at the last check, to notice a change. */
  jiraStatusSeen: Record<string, string>;
}

export interface TodoSettings {
  /** Weekday a sprint starts on, 0 = Sunday … 6 = Saturday. */
  weekStartsOn: number;
}

/** What sia says about the whole 할 일 document, a few lines on top of it. */
export interface TodoBrief {
  text: string;
  at: number;
}

export interface TodoBoard {
  version: 1;
  statuses: TodoStatus[];
  columns: TodoColumn[];
  cards: TodoCard[];
  sync: TodoSync;
  settings: TodoSettings;
  brief: TodoBrief | null;
}

/** Anyone but me follows the status transitions and never reaches the last status, except 시아 on a move I asked for. */
export type TodoMoveSource = Exclude<TodoActor, "system">;

/** Jira status names by issue key, read through acli; a key still loading is absent. */
export type TodoJiraStatuses = Record<string, string>;

export type TodoResponse =
  | { ok: true; board: TodoBoard; createdId?: string }
  | { ok: false; error: string };

export type TodoJiraImportResponse =
  | { ok: true; added: number; total: number; board: TodoBoard }
  | { ok: false; error: string };

export type TodoJiraStatusResponse = { ok: true; statuses: TodoJiraStatuses } | { ok: false; error: string };
