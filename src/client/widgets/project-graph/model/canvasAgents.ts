import type { CanvasStartResponse } from "@/common/canvas/api";
import { readJson } from "@/client/shared/api/json";
import type { Sketch } from "./useSketch";

/** Starts a canvas agent and the agents after it, then writes their sessions onto the drawing. */
export async function startCanvasAgent(sketch: Pick<Sketch, "items" | "change">, itemId: string): Promise<void> {
  const response = await fetch("/api/canvas-agents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: sketch.items, itemId }) });
  const body = await readJson<CanvasStartResponse>(response);
  if (!body.ok) throw new Error(body.error);
  const { started } = body;
  sketch.change((items) => items.map((item) => (item.kind === "agent" && started[item.id] ? { ...item, sessionId: started[item.id] ?? null } : item)));
  if (body.error) throw new Error(body.error);
}
