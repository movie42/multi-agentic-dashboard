/** One question asked in a thread hanging off a chat message, and its answer once it came. */
export interface AskTurn {
  question: string;
  answer: string | null;
  error: string | null;
  askedAt: number;
  answeredAt: number | null;
}

/**
 * A side question about one passage of a bot's chat. It runs in its own one-off Claude session that only reads,
 * so the bot's conversation never sees it until the person sends its conclusion over.
 */
export interface AskThread {
  id: string;
  /** The conversation and the message the thread hangs off; the message id is the chat's own. */
  segmentId: string;
  messageId: string;
  /** The passage the person selected. */
  quote: string;
  turns: AskTurn[];
  /** The conclusion drafted for sending, then the text actually sent. */
  conclusion: string | null;
  sentAt: number | null;
  createdAt: number;
  updatedAt: number;
}

function fields(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const numberOrNull = (value: unknown): number | null => (typeof value === "number" ? value : null);

function turnOf(value: unknown): AskTurn | null {
  const raw = fields(value);
  if (!raw || typeof raw.question !== "string" || typeof raw.askedAt !== "number") return null;
  return { question: raw.question, answer: textOrNull(raw.answer), error: textOrNull(raw.error), askedAt: raw.askedAt, answeredAt: numberOrNull(raw.answeredAt) };
}

export function askThreadOf(value: unknown): AskThread | null {
  const raw = fields(value);
  if (!raw || typeof raw.id !== "string" || typeof raw.segmentId !== "string" || typeof raw.messageId !== "string" || typeof raw.quote !== "string") return null;
  const turns = Array.isArray(raw.turns) ? raw.turns.flatMap((turn: unknown) => turnOf(turn) ?? []) : [];
  return {
    id: raw.id,
    segmentId: raw.segmentId,
    messageId: raw.messageId,
    quote: raw.quote,
    turns,
    conclusion: textOrNull(raw.conclusion),
    sentAt: numberOrNull(raw.sentAt),
    createdAt: numberOrNull(raw.createdAt) ?? 0,
    updatedAt: numberOrNull(raw.updatedAt) ?? 0,
  };
}

/** The threads in a daemon `/bots/:id/asks` reply, or the one thread of a reply that carries `thread`. */
export function askThreadsOf(value: unknown): AskThread[] {
  const raw = fields(value);
  const list = Array.isArray(raw?.threads) ? raw.threads : raw?.thread ? [raw.thread] : [];
  return list.flatMap((item: unknown) => askThreadOf(item) ?? []);
}

/** Still waiting for an answer to its last question. */
export function isAsking(thread: AskThread): boolean {
  const last = thread.turns.at(-1);
  return last !== undefined && last.answer === null && last.error === null;
}
