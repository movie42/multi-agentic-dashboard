import { syncBranchSchema } from "@/common/gitGraph/schema";
import type { SyncBranchResponse } from "@/common/gitGraph/types";
import { services } from "@/server/container";

export async function POST(request: Request) {
  const parsed = syncBranchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ ok: false, error: "invalid sync request" } satisfies SyncBranchResponse, { status: 400 });
  }
  try {
    return Response.json({ ok: true, result: await services().gitGraph.syncBranch(parsed.data) } satisfies SyncBranchResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[git-graph/sync]", parsed.data.remoteBranch, message);
    return Response.json({ ok: false, error: message } satisfies SyncBranchResponse, { status: 500 });
  }
}
