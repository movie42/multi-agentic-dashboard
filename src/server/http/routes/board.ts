import type { BoardResponse } from "@/common/board/types";
import { reportWarning, services } from "@/server/container";

export async function GET() {
  // Every board load and reload lands here, which is when hours-long caches such as Jira status get refreshed.
  services().workflow.jira.requestRefresh();
  services().sessionIndex.warm();
  try {
    const board = await services().board.load();
    void services()
      .todoLaunches.observe(board)
      .catch((error: unknown) => reportWarning("todos", error, { step: "attach launched session" }))
      .then(() => services().todoLinker.observe(board))
      .catch((error: unknown) => reportWarning("todos", error, { step: "link sessions and archive" }));
    return Response.json({ ok: true, board } satisfies BoardResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[board]", message);
    return Response.json({ ok: false, error: message } satisfies BoardResponse, {
      status: 502,
    });
  }
}
