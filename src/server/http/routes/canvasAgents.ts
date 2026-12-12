import { canvasHandoffSchema, canvasStartSchema, type CanvasHandoffResponse, type CanvasStartResponse } from "@/common/canvas/api";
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

/** A person hands an agent's last answer to a session the canvas arrow points at. */
export async function handoff(request: Request) {
  const parsed = canvasHandoffSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "invalid handoff" } satisfies CanvasHandoffResponse, { status: 400 });
  try {
    await services().canvasAgents.handoff(parsed.data.from, parsed.data.to);
    return Response.json({ ok: true } satisfies CanvasHandoffResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[canvas-agents] handoff", message);
    return Response.json({ ok: false, error: message } satisfies CanvasHandoffResponse, { status: 409 });
  }
}
