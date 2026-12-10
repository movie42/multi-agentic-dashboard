import { connection, type NextRequest } from "next/server";
import type { HeadVersionResponse } from "@/common/gitGraph/types";
import { services } from "@/server/container";

export async function GET(request: NextRequest) {
  await connection();
  const worktreePath = request.nextUrl.searchParams.get("path");
  const file = request.nextUrl.searchParams.get("file");
  if (!worktreePath?.startsWith("/") || !file) {
    return Response.json({ ok: false, error: "path(워크트리 절대 경로)와 file이 필요해요" } satisfies HeadVersionResponse, { status: 400 });
  }
  const known = await services().board.worktreePaths({ fresh: true });
  if (!known.includes(worktreePath)) return Response.json({ ok: false, error: "앱이 아는 워크트리가 아니에요" } satisfies HeadVersionResponse, { status: 403 });
  try {
    return Response.json({ ok: true, content: await services().gitGraph.readHeadVersion(worktreePath, file) } satisfies HeadVersionResponse, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[git-graph/working/base]", message);
    return Response.json({ ok: false, error: message } satisfies HeadVersionResponse, { status: 500 });
  }
}
