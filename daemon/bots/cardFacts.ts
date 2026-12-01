import type { TodoAccess } from "./todoClient.ts";

export interface CardFactsDeps {
  todos: Pick<TodoAccess, "cardOfSession" | "apply">;
  /** Only workers a bot opened are recorded; a person's own sessions stay off the card's activity. */
  isBotWorker: (sessionId: string) => boolean;
  now?: () => number;
}

const LEAD_LIMIT = 120;

export function answerLead(answer: string | null): string | null {
  const line = answer
    ?.split("\n")
    .map((each) => each.replace(/^[#>*\-\s`]+/, "").trim())
    .find(Boolean);
  if (!line) return null;
  return line.length > LEAD_LIMIT ? `${line.slice(0, LEAD_LIMIT - 1)}…` : line;
}

function waited(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds}초` : `${Math.round(seconds / 60)}분`;
}

/**
 * Writes what the daemon itself sees about a bot's workers onto the card they are attached to: a turn
 * finished, a permission waiting on the person and how it ended. These lines do not depend on the bot
 * reporting anything.
 */
export class CardFacts {
  #deps: Required<CardFactsDeps>;
  #waits = new Map<string, { tool: string; since: number }>();

  constructor(deps: CardFactsDeps) {
    this.#deps = { now: Date.now, ...deps };
  }

  turnEnded(sessionId: string, answer: string | null): Promise<void> {
    const lead = answerLead(answer);
    return this.#note(sessionId, lead ? `일꾼이 한 차례를 끝냄 — ${lead}` : "일꾼이 한 차례를 끝냄");
  }

  permissionAsked(sessionId: string, tool: string): Promise<void> {
    if (!this.#deps.isBotWorker(sessionId)) return Promise.resolve();
    this.#waits.set(sessionId, { tool, since: this.#deps.now() });
    return this.#note(sessionId, `${tool} 권한을 기다림`);
  }

  permissionSettled(sessionId: string, behavior: string | null): Promise<void> {
    const wait = this.#waits.get(sessionId);
    this.#waits.delete(sessionId);
    if (!wait) return Promise.resolve();
    const outcome = behavior === "allow" ? "허용" : behavior === "deny" ? "거절" : "끝남";
    return this.#note(sessionId, `${wait.tool} 권한을 ${waited(this.#deps.now() - wait.since)} 기다림 → ${outcome}`);
  }

  async #note(sessionId: string, text: string): Promise<void> {
    if (!this.#deps.isBotWorker(sessionId)) return;
    try {
      const card = await this.#deps.todos.cardOfSession(sessionId);
      if (card) await this.#deps.todos.apply({ type: "card-activity", cardId: card.id, text: text.slice(0, 500), sessionId }, "system");
    } catch (error) {
      console.warn("[bots] could not write a card fact", sessionId, error);
    }
  }
}
