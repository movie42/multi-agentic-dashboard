import type { CanvasHandoffResponse, CanvasStartResponse } from "@/common/canvas/api";
import { readJson } from "@/client/shared/api/json";
import type { Sketch } from "./useSketch";

/** Starts one canvas agent, writes its session onto the drawing and returns that session; the daemon starts the agents after it. */
export async function startCanvasAgent(sketch: Pick<Sketch, "items" | "change">, itemId: string): Promise<string | null> {
  const response = await fetch("/api/canvas-agents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: sketch.items, itemId }) });
  const body = await readJson<CanvasStartResponse>(response);
  if (!body.ok) throw new Error(body.error);
  const { started } = body;
  sketch.change((items) => items.map((item) => (item.kind === "agent" && started[item.id] ? { ...item, sessionId: started[item.id] ?? null } : item)));
  if (body.error) throw new Error(body.error);
  return started[itemId] ?? null;
}

/** Hands a running agent's last answer to a session box once. */
export async function handoffCanvasAgent(from: string, to: string): Promise<void> {
  const response = await fetch("/api/canvas-agents/handoff", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from, to }) });
  const body = await readJson<CanvasHandoffResponse>(response);
  if (!body.ok) throw new Error(body.error);
}
