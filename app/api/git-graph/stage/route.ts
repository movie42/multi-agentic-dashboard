import { stageSchema } from "@/common/gitGraph/schema";
import type { StageResponse } from "@/common/gitGraph/types";
import { services } from "@/server/container";

export async function POST(request: Request) {
  const parsed = stageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "invalid stage request" } satisfies StageResponse, { status: 400 });
  const { worktreePath, action, files } = parsed.data;
  const known = await services().board.worktreePaths({ fresh: true });
  if (!known.includes(worktreePath)) return Response.json({ ok: false, error: "앱이 아는 워크트리가 아니에요" } satisfies StageResponse, { status: 403 });
  try {
    const gitGraph = services().gitGraph;
    await (action === "stage" ? gitGraph.stageFiles(worktreePath, files) : gitGraph.unstageFiles(worktreePath, files));
    return Response.json({ ok: true } satisfies StageResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[git-graph/stage]", action, message);
    return Response.json({ ok: false, error: message } satisfies StageResponse, { status: 500 });
  }
}
