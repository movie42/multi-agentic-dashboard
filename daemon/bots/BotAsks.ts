import type { AskThread } from "../../src/common/bots/ask.ts";
import type { BotDb, MessageRow } from "./BotDb.ts";

export type AskOutcome = { ok: true; text: string } | { ok: false; error: string };

/** Runs `claude` with these arguments in `cwd` and returns its final answer. */
export type AskRun = (args: string[], cwd: string) => Promise<AskOutcome>;

/** Reading and searching only: a side question that did real work would leave the bot unaware of it. */
export const ASK_TOOLS = "Read,Grep,Glob,WebFetch,WebSearch";
const ASK_MODEL = process.env.ASK_MODEL ?? "sonnet";
const AROUND = 2;
const CLIP = 1_200;

export interface BotAsksDeps {
  db: () => BotDb;
  /** Copies the bot's latest transcript lines into the database, so the passage's neighbours are there. */
  index: (botId: string) => Promise<void>;
  /** The bot's folder; one-off sessions run there so `--resume` finds them again. */
  home: (botId: string) => string;
  run: AskRun;
  /** Puts the person's words into the bot's own conversation. */
  deliver: (botId: string, text: string) => Promise<void>;
  now?: () => number;
  newId?: () => string;
}

export interface AskInput {
  segmentId: string;
  messageId: string;
  quote: string;
  question: string;
}

export class AskError extends Error {}

function clip(text: string): string {
  return text.length > CLIP ? `${text.slice(0, CLIP)}…` : text;
}

function commonArgs(): string[] {
  return ["--model", ASK_MODEL, "--tools", ASK_TOOLS, "--allowedTools", ASK_TOOLS, "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--output-format", "json"];
}

function firstPrompt(botId: string, input: AskInput, around: MessageRow[]): string {
  const target = around.find((message) => message.id === input.messageId);
  const line = (message: MessageRow) => `${message.role === "person" ? "사람" : message.role === "bot" ? botId : "알림"}: ${clip(message.text)}`;
  return [
    `The person is reading their chat with ${botId}, a resident assistant bot, and asks a side question about one passage of it.`,
    "You only read and search: never edit files, run commands that change anything, or start work. Answer in Korean, briefly and directly.",
    `<passage>\n${input.quote.trim()}\n</passage>`,
    target ? `<message>\n${line(target)}\n</message>` : "",
    around.length > 0 ? `<around>\n${around.map(line).join("\n")}\n</around>` : "",
    `Question: ${input.question.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const CONCLUSION_PROMPT =
  "Write the conclusion of this side thread in two or three Korean sentences, to be sent into the main conversation with the bot. No preamble, no headings.";

/** The person's words that carry a thread's conclusion into the bot's conversation. */
export function conclusionMessage(thread: AskThread, text: string): string {
  return ["꼬리질문에서 정리한 내용을 보내요.", `고른 대목: “${thread.quote.trim()}”`, `질문: ${thread.turns[0]?.question.trim() ?? ""}`, `결론: ${text.trim()}`].join("\n");
}

/**
 * Side questions about passages of a bot's chat. Each thread is its own one-off Claude session that only reads;
 * a follow-up resumes that session, and nothing reaches the bot until the person sends a conclusion.
 */
export class BotAsks {
  #deps: Required<BotAsksDeps>;
  #pending = new Set<Promise<void>>();

  constructor(deps: BotAsksDeps) {
    this.#deps = { now: Date.now, newId: () => crypto.randomUUID(), ...deps };
  }

  list(botId: string): AskThread[] {
    return this.#deps.db().asks(botId);
  }

  /** Resolves once every question asked so far has its answer or error. */
  async settled(): Promise<void> {
    await Promise.all([...this.#pending]);
  }

  async ask(botId: string, input: AskInput): Promise<AskThread> {
    if (!input.question.trim() || !input.quote.trim()) throw new AskError("고른 글과 질문이 필요해요.");
    await this.#deps.index(botId).catch((error: unknown) => console.warn("[asks] could not copy the thread first", botId, error));
    const db = this.#deps.db();
    const id = this.#deps.newId();
    const sessionId = this.#deps.newId();
    db.createAsk({ id, botId, segmentId: input.segmentId, messageId: input.messageId, quote: input.quote.trim(), sessionId, at: this.#deps.now() });
    const prompt = firstPrompt(botId, input, db.messagesAround(input.messageId, AROUND));
    this.#start(botId, id, input.question.trim(), ["-p", prompt, "--session-id", sessionId, ...commonArgs()]);
    return this.#thread(id);
  }

  async followUp(botId: string, askId: string, question: string): Promise<AskThread> {
    const stored = this.#owned(botId, askId);
    if (!question.trim()) throw new AskError("질문이 필요해요.");
    this.#start(botId, askId, question.trim(), ["-p", question.trim(), "--resume", stored.sessionId, ...commonArgs()]);
    return this.#thread(askId);
  }

  /** A conclusion written by the thread's own session, kept as a draft for the person to edit. */
  async draft(botId: string, askId: string): Promise<AskThread> {
    const stored = this.#owned(botId, askId);
    const outcome = await this.#deps.run(["-p", CONCLUSION_PROMPT, "--resume", stored.sessionId, ...commonArgs()], this.#deps.home(botId));
    if (!outcome.ok) throw new AskError(`결론 초안을 쓰지 못했어요: ${outcome.error}`);
    this.#deps.db().setAskConclusion(askId, outcome.text.trim(), null, this.#deps.now());
    return this.#thread(askId);
  }

  async send(botId: string, askId: string, text: string): Promise<AskThread> {
    const stored = this.#owned(botId, askId);
    if (!text.trim()) throw new AskError("보낼 결론이 필요해요.");
    await this.#deps.deliver(botId, conclusionMessage(stored.thread, text));
    const now = this.#deps.now();
    this.#deps.db().setAskConclusion(askId, text.trim(), now, now);
    return this.#thread(askId);
  }

  #start(botId: string, askId: string, question: string, args: string[]): void {
    const db = this.#deps.db();
    const seq = db.addAskTurn(askId, question, this.#deps.now());
    const work = this.#deps
      .run(args, this.#deps.home(botId))
      .catch((error: unknown): { ok: false; error: string } => ({ ok: false, error: error instanceof Error ? error.message : String(error) }))
      .then((outcome) => {
        db.answerAskTurn(askId, seq, outcome.ok ? { answer: outcome.text.trim(), error: null } : { answer: null, error: outcome.error }, this.#deps.now());
      })
      .finally(() => this.#pending.delete(work));
    this.#pending.add(work);
  }

  #owned(botId: string, askId: string) {
    const stored = this.#deps.db().ask(askId);
    if (!stored || stored.botId !== botId) throw new AskError("그 꼬리질문을 찾을 수 없어요.");
    return stored;
  }

  #thread(askId: string): AskThread {
    const stored = this.#deps.db().ask(askId);
    if (!stored) throw new AskError("그 꼬리질문을 찾을 수 없어요.");
    return stored.thread;
  }
}
