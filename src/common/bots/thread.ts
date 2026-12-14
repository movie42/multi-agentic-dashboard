/** Every message the daemon types into a session starts with this, so it can be told apart from a person's words. */
export const NOTICE_PREFIX = "[sia]";
/** What the prefix was before the app was renamed to sia; saved threads still carry it. */
const LEGACY_NOTICE_PREFIX = "[Agent Control]";

/** Why the daemon moved a bot into a fresh conversation, or woke it from sleep with the last one's end. */
export const ROTATE_REASONS = ["check", "context", "bot", "wake"] as const;

export type RotateReason = (typeof ROTATE_REASONS)[number];

/** A turn that ends with the context this full moves the bot into a fresh conversation. */
export const CONTEXT_LIMIT_PERCENT = 60;

/** The fence language that marks a Slack draft in an answer: the chat draws it as a box with its own copy button. */
export const SLACK_DRAFT_FENCE = "slack";

/**
 * How a Claude session writes something the person pastes into Slack, so the chat can draw it with a copy
 * button. Every session gets it — sessions, canvas agents, conductors, judges and sias — because the chat
 * only knows a draft by this fence.
 */
export const SLACK_DRAFT_RULE = [
  `Whenever the person asks for something to post or send in Slack, put only that message inside a \`\`\`${SLACK_DRAFT_FENCE} fence, even a one-line one, and keep your own lines (what it is for, which channel, checks you ran) outside it.`,
  `The chat draws that fence as a box with a "Slack용 복사" button that copies just the inside; any other fence is shown as code and cannot be pasted well.`,
  "Never put the draft itself in a plain code block (```text, ``` or ~~~); inside the slack fence write plain markdown, paragraphs and tables. A diagram inside the draft may still be a code block.",
].join(" ");

export const SEGMENT_CAUSES = ["person", "check", "report", "card", "context", "bot", "other"] as const;

/** What started one conversation of the bot's chat. */
export type SegmentCause = (typeof SEGMENT_CAUSES)[number];

export const SEGMENT_CAUSE_LABEL: Record<SegmentCause, string> = {
  person: "사람",
  check: "확인 요청",
  report: "보고",
  card: "카드 승인",
  context: "길어져서 정리",
  bot: "시아가 정리",
  other: "알림",
};

/** One Claude conversation of a bot; the chat shows them one after another as a single thread. */
export interface BotSegment {
  /** The conversation id, which is also its transcript's file name. */
  id: string;
  startedAt: number;
  endedAt: number;
  cause: SegmentCause;
  /** The first thing a person said in it; null when only the daemon spoke. */
  firstPrompt: string | null;
  /** The title Claude Code gave the conversation, or the one a person set. */
  title: string | null;
}

/** Who a stored message is from: the person, the bot's answer, or something the daemon typed in. */
export type MessageRole = "person" | "bot" | "notice";

/** One message that matched a search over the bot's past conversations. */
export interface ThreadSearchHit {
  messageId: string;
  segmentId: string;
  at: number | null;
  role: MessageRole;
  /** The text around the match. */
  snippet: string;
}

export type HandoffCarry = { kind: "excerpt" | "note"; text: string };

const HANDOFF_LEAD = `${NOTICE_PREFIX} Continuing in a fresh conversation`;
const HANDOFF_REASON = /^\[(?:sia|Agent Control)\] Continuing in a fresh conversation \(reason: ([a-z]+)\)/;
const MESSAGE = /<message>\n([\s\S]*)\n<\/message>\s*$/;

export function isNotice(text: string): boolean {
  const trimmed = text.trimStart();
  return trimmed.startsWith(NOTICE_PREFIX) || trimmed.startsWith(LEGACY_NOTICE_PREFIX);
}

/** The first message of a fresh conversation: why it is fresh, what carries over, and the message that woke it. */
export function handoffText(reason: RotateReason, carry: HandoffCarry | null, message: string | null): string {
  const tag = carry?.kind === "note" ? "your-handoff-note" : "previous-conversation";
  return [
    `${HANDOFF_LEAD} (reason: ${reason}). The person sees one continuous chat with you, so carry on as the same conversation and never say it was closed.`,
    carry?.text.trim() ? `<${tag}>\n${carry.text.trim()}\n</${tag}>` : "",
    message?.trim() ? `<message>\n${message.trim()}\n</message>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function reasonOf(text: string): RotateReason | null {
  const found = HANDOFF_REASON.exec(text.trimStart())?.[1];
  return ROTATE_REASONS.find((reason) => reason === found) ?? null;
}

export function isHandoff(text: string): boolean {
  return reasonOf(text) !== null;
}

/** The message a handoff carries (null when it carries none); any other text is returned as it is. */
export function messageIn(text: string): string | null {
  if (reasonOf(text) === null) return text;
  return MESSAGE.exec(text)?.[1]?.trim() ?? null;
}

function noticeCause(text: string): SegmentCause {
  if (text.includes("Time for your")) return "check";
  if (text.includes("approved card")) return "card";
  if (text.includes("보고했어요")) return "report";
  return "other";
}

/** A short name for a daemon message, shown where the chat folds it into one line. */
export function noticeLabel(text: string): string {
  if (reasonOf(text) !== null) return "앞 대화 이어받음";
  return SEGMENT_CAUSE_LABEL[noticeCause(text)];
}

/** The first line of what a worker reported, for the folded line; null for any other daemon message. */
export function noticeSummary(text: string): string | null {
  if (reasonOf(text) !== null || noticeCause(text) !== "report") return null;
  const [, ...body] = text.split(/\n\s*\n/);
  return body.join("\n").split("\n").map((line) => line.trim()).find(Boolean) ?? null;
}

export function causeOf(text: string): SegmentCause {
  const reason = reasonOf(text);
  if (reason === "check" || reason === "context" || reason === "bot") return reason;
  const message = messageIn(text);
  if (message === null) return "other";
  return isNotice(message) ? noticeCause(message) : "person";
}

function fields(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** The conversations in a daemon `/bots/:id/thread` reply; entries missing their id or times are dropped. */
export function segmentsOf(value: unknown): BotSegment[] {
  const list = fields(value)?.segments;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown): BotSegment[] => {
    const raw = fields(item);
    if (!raw || typeof raw.id !== "string" || typeof raw.startedAt !== "number" || typeof raw.endedAt !== "number") return [];
    const cause = SEGMENT_CAUSES.find((each) => each === raw.cause) ?? "other";
    return [{ id: raw.id, startedAt: raw.startedAt, endedAt: raw.endedAt, cause, firstPrompt: textOrNull(raw.firstPrompt), title: textOrNull(raw.title) }];
  });
}

const MESSAGE_ROLES: readonly MessageRole[] = ["person", "bot", "notice"];

/** The hits in a daemon `/bots/:id/thread/search` reply; entries missing their ids or text are dropped. */
export function searchHitsOf(value: unknown): ThreadSearchHit[] {
  const list = fields(value)?.hits;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown): ThreadSearchHit[] => {
    const raw = fields(item);
    if (!raw || typeof raw.messageId !== "string" || typeof raw.segmentId !== "string" || typeof raw.snippet !== "string") return [];
    const role = MESSAGE_ROLES.find((each) => each === raw.role) ?? "notice";
    return [{ messageId: raw.messageId, segmentId: raw.segmentId, at: typeof raw.at === "number" ? raw.at : null, role, snippet: raw.snippet }];
  });
}

/** A daemon message about a session the reader handed work to: it finished a turn, or it waits on the person. */
export interface WorkerReport {
  sessionId: string;
  cwd: string;
  kind: "done" | "waiting";
  /** What the session said last; empty for a wait. */
  body: string;
}

const DONE_REPORT = /^\[(?:sia|Agent Control)\] 세션 (\S+) \((.+?)\)이 할 일을 마치고 보고했어요\.?/;
const WAITING_REPORT = /^\[(?:sia|Agent Control)\] 맡긴 세션 (\S+) \((.+?)\)이 사람의 답을 기다려요/;

/** The report in a daemon message (see reportText and waitingText in the daemon's Orchestration), or null. */
export function reportOf(text: string): WorkerReport | null {
  const trimmed = text.trim();
  const done = DONE_REPORT.exec(trimmed);
  if (done?.[1] && done[2]) return { sessionId: done[1], cwd: done[2], kind: "done", body: trimmed.slice(done[0].length).trim() };
  const waiting = WAITING_REPORT.exec(trimmed);
  if (waiting?.[1] && waiting[2]) return { sessionId: waiting[1], cwd: waiting[2], kind: "waiting", body: "" };
  return null;
}

/** Work a bot handed to a conductor, as its chat names it. */
export interface WorkerName {
  sessionId: string;
  label: string;
  /** The to-do card the work was started for; null when it was started without one. */
  cardId: string | null;
}

/** The workers in a daemon `/bots/:id/workers` reply. */
export function workerNamesOf(value: unknown): WorkerName[] {
  const list = fields(value)?.workers;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown): WorkerName[] => {
    const raw = fields(item);
    return raw && typeof raw.sessionId === "string" && typeof raw.label === "string" ? [{ sessionId: raw.sessionId, label: raw.label, cardId: textOrNull(raw.cardId) }] : [];
  });
}
