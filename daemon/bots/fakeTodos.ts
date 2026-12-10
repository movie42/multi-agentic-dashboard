import { recordActivity } from "../../src/common/todos/activity";
import { defaultBoard } from "../../src/common/todos/board";
import { applyTodoOp, type TodoOp } from "../../src/common/todos/ops";
import type { TodoActor, TodoBoard, TodoCard } from "../../src/common/todos/types";
import type { TodoAccess, TodoApplied } from "./todoClient.ts";

/** An in-memory board that applies ops the way the app server does, for daemon tests only. */
export class FakeTodos implements TodoAccess {
  board: TodoBoard;
  #created = 0;

  constructor(initial: TodoBoard = defaultBoard()) {
    this.board = initial;
  }

  async read(): Promise<TodoBoard> {
    return this.board;
  }

  async apply(op: TodoOp, actor: TodoActor): Promise<TodoApplied> {
    const now = 1000 + this.#created;
    const result = applyTodoOp(this.board, op, { now, newId: () => `card-${(this.#created += 1)}`, actor });
    this.board = recordActivity(this.board, result.board, actor, now);
    return { board: this.board, createdId: result.createdId ?? null };
  }

  /** Every action sent to the app, in order. */
  actions: unknown[] = [];

  async action(body: Record<string, unknown>): Promise<void> {
    this.actions.push(body);
  }

  async cardOfSession(sessionId: string): Promise<TodoCard | null> {
    return this.board.cards.find((card) => card.sessionIds.includes(sessionId)) ?? null;
  }
}
