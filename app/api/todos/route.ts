import { connection } from "next/server";
import { TodoRuleError } from "@/common/todos/board";
import { todoOpSchema, type TodoOp } from "@/common/todos/ops";
import { TODO_ACTOR_HEADER, TODO_HEADER_ACTORS, type TodoActor, type TodoResponse } from "@/common/todos/types";
import { reportWarning, services } from "@/server/container";

export async function GET() {
  await connection();
  try {
    void services()
      .todoJira.runIfDue()
      .catch((error: unknown) => reportWarning("todos", error, { step: "auto jira import" }));
    const board = await services().todos.read();
    return Response.json({ ok: true, board } satisfies TodoResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[todos]", message);
    return Response.json({ ok: false, error: message } satisfies TodoResponse, { status: 500 });
  }
}

function actorOf(request: Request, op: TodoOp): TodoActor {
  const named = TODO_HEADER_ACTORS.find((actor) => actor === request.headers.get(TODO_ACTOR_HEADER));
  if (named) return named;
  return op.type === "card-move" ? (op.source ?? "user") : "user";
}

export async function POST(request: Request) {
  const parsed = todoOpSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ ok: false, error: "invalid todo op" } satisfies TodoResponse, { status: 400 });
  }
  try {
    const { board, createdId } = await services().todos.apply(parsed.data, actorOf(request, parsed.data));
    return Response.json({ ok: true, board, ...(createdId ? { createdId } : {}) } satisfies TodoResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[todos]", parsed.data.type, message);
    const status = error instanceof TodoRuleError ? 409 : 500;
    return Response.json({ ok: false, error: message } satisfies TodoResponse, { status });
  }
}
