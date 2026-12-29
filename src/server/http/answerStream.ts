import type { AskEvent } from "@/common/intentDiff/types";
import type { AskRunner, PreparedAsk } from "@/server/intentDiff/AskRunner";

export type { PreparedAsk };

/** Runs the question and streams the answer as NDJSON `AskEvent` lines. It goes on when the reader leaves. */
export function answerStream(runner: Pick<AskRunner, "run">, prepared: PreparedAsk): Response {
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
      runner
        .run(prepared, emit)
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[ask]", message);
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
