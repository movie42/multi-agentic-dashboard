import type { SessionsResponse } from "@/common/sessions/types";
import { lineageOf } from "@/common/handoff/lineage";
import { services } from "@/server/container";

export async function GET() {
  try {
    const [summaries, bookmarks, links] = await Promise.all([services().sessionIndex.list(), services().bookmarks.read(), services().lineage.read()]);
    const sessions = summaries.map((session) => ({ ...session, bookmark: bookmarks.get(session.sessionId) ?? null, lineage: lineageOf(links, session.sessionId) }));
    return Response.json({ ok: true, sessions, scannedAt: Date.now() } satisfies SessionsResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[sessions]", message);
    return Response.json({ ok: false, error: message } satisfies SessionsResponse, { status: 500 });
  }
}
