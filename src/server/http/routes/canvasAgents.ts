import { canvasStartSchema, type CanvasStartResponse } from "@/common/canvas/api";
import { services } from "@/server/container";

export async function POST(request: Request) {
  const parsed = canvasStartSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "invalid canvas agent" } satisfies CanvasStartResponse, { status: 400 });
  try {
    const result = await services().canvasAgents.start(parsed.data.items, parsed.data.itemId);
    return Response.json({ ok: true, ...result } satisfies CanvasStartResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[canvas-agents]", message);
    return Response.json({ ok: false, error: message } satisfies CanvasStartResponse, { status: 500 });
  }
}
