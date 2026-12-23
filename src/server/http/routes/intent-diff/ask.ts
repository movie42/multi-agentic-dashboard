import { tooLongMessage } from "@/common/actions/limits";
import { services } from "@/server/container";
import type { AskAnchor, AskAttachment, AskContext, AskEvent, AskThreadsResponse } from "@/common/intentDiff/types";

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLine(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isAnchor(value: unknown): value is AskAnchor {
  if (!isRecord(value) || typeof value.file !== "string" || !isLine(value.startLine) || !isLine(value.endLine)) return false;
  if (value.startLine > value.endLine) return false;
  return value.kind === "lines" || (value.kind === "step" && typeof value.symbolId === "string");
}

function isContext(value: unknown): value is AskContext {
  if (!isRecord(value) || typeof value.label !== "string" || typeof value.diff !== "string") return false;
  if (!Array.isArray(value.intents) || !value.intents.every((intent) => typeof intent === "string")) return false;
  const item = value.planItem;
  return item === null || (isRecord(item) && typeof item.id === "string" && typeof item.title === "string");
}

const MAX_ATTACHMENTS = 20;

/** The code sent with a question: the attachments list, or the single anchor the inline boxes send; null when malformed. */
function attachmentsOf(body: Record<string, unknown>): AskAttachment[] | null {
  if (Array.isArray(body.attachments)) {
    const items = body.attachments.filter((item): item is AskAttachment => isRecord(item) && isAnchor(item.anchor) && isContext(item.context));
    return items.length === body.attachments.length && items.length <= MAX_ATTACHMENTS ? items : null;
  }
  if (body.anchor === undefined && body.context === undefined) return [];
  return isAnchor(body.anchor) && isContext(body.context) ? [{ anchor: body.anchor, context: body.context }] : null;
}

function badRequest(error: string): Response {
  return Response.json({ ok: false, error }, { status: 400 });
}

export async function GET(request: Request) {
  const worktreePath = new URL(request.url).searchParams.get("path");
  if (!worktreePath) return Response.json({ ok: false, error: "path가 필요해요" } satisfies AskThreadsResponse, { status: 400 });
  try {
    return Response.json({ ok: true, threads: await services().askStore.list(worktreePath) } satisfies AskThreadsResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[intent-diff/ask]", message);
    return Response.json({ ok: false, error: message } satisfies AskThreadsResponse, { status: 500 });
  }
}

async function prepare(body: Record<string, unknown>, worktreePath: string, question: string) {
  const attachments = attachmentsOf(body);
  if (!attachments) return badRequest("고른 줄 정보가 올바르지 않아요");
  if (typeof body.threadId === "string") {
    const thread = await services().askStore.get(body.threadId);
    if (!thread || thread.worktreePath !== worktreePath) return badRequest("대화를 찾지 못했어요");
    return services().askRunner.prepareFollowUp(thread, question, attachments);
  }
  const [first, ...extra] = attachments;
  const writer = typeof body.writerSessionId === "string" && SESSION_ID.test(body.writerSessionId) ? body.writerSessionId : null;
  const fresh = body.fresh === true;
  return await services().askRunner.prepareNewThread({
    worktreePath,
    anchor: first?.anchor ?? null,
    context: first?.context ?? null,
    extra,
    writerSessionId: fresh ? null : writer,
    chosenFresh: fresh,
    question,
  });
}

/** Streams the answer as NDJSON `AskEvent` lines. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const worktreePath = isRecord(body) && typeof body.worktreePath === "string" ? body.worktreePath : null;
  if (!isRecord(body) || !worktreePath || !(await services().isWorktree(worktreePath))) return badRequest("worktreePath가 올바르지 않아요");
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const problem = question ? tooLongMessage(question.length) : "질문이 비었거나 너무 길어요";
  if (problem) return badRequest(problem);

  const prepared = await prepare(body, worktreePath, question);
  if (prepared instanceof Response) return prepared;

  const encoder = new TextEncoder();
  // eslint-disable-next-line no-restricted-syntax -- flips once the client disconnects mid-stream
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: AskEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };
      services().askRunner.run(prepared, emit)
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[intent-diff/ask]", message);
          emit({ type: "error", error: message, thread: null });
        })
        .finally(() => {
          if (open) controller.close();
          open = false;
        });
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
