import type { TodoOp } from "../../src/common/todos/ops.ts";
import { TODO_ACTOR_HEADER, type TodoBoard, type TodoCard } from "../../src/common/todos/types.ts";

/** The desktop app and the dev server share one board file, so whichever answers first is fine. */
export const APP_ORIGINS = ["http://127.0.0.1:3199", "http://127.0.0.1:3100"];

export interface TodoClientDeps {
  origins: readonly string[];
  fetch: typeof fetch;
}

export type TodoAccess = Pick<TodoClient, "read" | "apply" | "cardOfSession" | "action">;

export interface TodoApplied {
  board: TodoBoard;
  createdId: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

function isBoard(value: unknown): value is TodoBoard {
  const raw = record(value);
  return raw !== null && Array.isArray(raw.statuses) && Array.isArray(raw.cards) && Array.isArray(raw.columns);
}

/**
 * Reads and changes the to-do board through the app server's `/api/todos`. The daemon never writes the
 * board file itself: two processes writing it would overwrite each other's saves.
 */
export class TodoClient {
  #deps: TodoClientDeps;
  #origin: string | null = null;

  constructor(deps: TodoClientDeps) {
    this.#deps = deps;
  }

  async read(): Promise<TodoBoard> {
    return (await this.#call({ method: "GET" })).board;
  }

  async apply(op: TodoOp, actor: "sia" | "system"): Promise<TodoApplied> {
    return this.#call({ method: "POST", headers: { "Content-Type": "application/json", [TODO_ACTOR_HEADER]: actor }, body: JSON.stringify(op) });
  }

  async cardOfSession(sessionId: string): Promise<TodoCard | null> {
    return (await this.read()).cards.find((card) => card.archivedAt === null && card.sessionIds.includes(sessionId)) ?? null;
  }

  /** Sends one dashboard action to the app server's `/api/actions`, as a button on the dashboard would. */
  async action(body: Record<string, unknown>): Promise<void> {
    const origins = this.#origin ? [this.#origin, ...this.#deps.origins.filter((origin) => origin !== this.#origin)] : this.#deps.origins;
    for (const origin of origins) {
      const response = await this.#deps
        .fetch(`${origin}/api/actions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) })
        .catch(() => null);
      if (!response) continue;
      this.#origin = origin;
      const answer = record(await response.json().catch(() => null));
      if (!response.ok || answer?.ok !== true) throw new Error(typeof answer?.error === "string" ? answer.error : `앱이 ${response.status}로 응답했어요`);
      return;
    }
    throw new Error("앱 서버에 연결하지 못했어요");
  }

  async #call(init: RequestInit): Promise<TodoApplied> {
    const origins = this.#origin ? [this.#origin, ...this.#deps.origins.filter((origin) => origin !== this.#origin)] : this.#deps.origins;
    for (const origin of origins) {
      const response = await this.#deps.fetch(`${origin}/api/todos`, { ...init, signal: AbortSignal.timeout(10_000) }).catch(() => null);
      if (!response) continue;
      this.#origin = origin;
      const body = record(await response.json().catch(() => null));
      if (!response.ok || body?.ok !== true || !isBoard(body.board)) {
        throw new Error(typeof body?.error === "string" ? body.error : `할일 보드가 ${response.status}로 응답했어요`);
      }
      return { board: body.board, createdId: typeof body.createdId === "string" ? body.createdId : null };
    }
    throw new Error("할일 보드를 가진 앱 서버에 연결하지 못했어요");
  }
}
