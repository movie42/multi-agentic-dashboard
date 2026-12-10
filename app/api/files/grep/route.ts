import { connection, type NextRequest } from "next/server";
import type { ContentSearchResponse } from "@/common/files/types";
import { reportWarning, services } from "@/server/container";

export async function GET(request: NextRequest) {
  await connection();
  const params = request.nextUrl.searchParams;
  const root = params.get("root");
  const query = params.get("q") ?? "";
  if (!root?.startsWith("/")) return Response.json({ ok: false, error: "root(워크트리 절대 경로)가 필요해요" } satisfies ContentSearchResponse, { status: 400 });
  if (!query) return Response.json({ ok: true, root, files: [], truncated: false } satisfies ContentSearchResponse);
  const known = await services().board.worktreePaths({ fresh: true });
  if (!known.includes(root)) return Response.json({ ok: false, error: "앱이 아는 워크트리가 아니에요" } satisfies ContentSearchResponse, { status: 403 });
  try {
    const result = await services().searchContent(root, { query, caseSensitive: params.get("case") === "1" });
    return Response.json({ ok: true, root, ...result } satisfies ContentSearchResponse, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    reportWarning("files/grep", error, { root });
    return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies ContentSearchResponse, { status: 500 });
  }
}
