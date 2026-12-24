import { simulatorFoldSchema, simulatorIdSchema, simulatorPanelSchema, simulatorTouchesSchema, type SimulatorActionResponse, type SimulatorBezelResponse, type SimulatorShapeResponse, type SimulatorsResponse } from "@/common/simulator/types";
import { services } from "@/server/container";

const refused = (error: string, status: number) => Response.json({ ok: false, error } satisfies SimulatorActionResponse, { status });

const failure = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[simulators]", message);
  return refused(message, 500);
};

const act = (work: () => Promise<void>): Promise<Response> => work().then(() => Response.json({ ok: true } satisfies SimulatorActionResponse), failure);

export async function GET(): Promise<Response> {
  try {
    return Response.json({ ok: true, simulators: await services().simulators.list() } satisfies SimulatorsResponse);
  } catch (error) {
    return failure(error);
  }
}

/** The simulator's screen as an endless JPEG stream; the screen helper stops a while after the last viewer leaves. */
export async function STREAM(request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  try {
    const view = await services().simulators.view(id.data);
    try {
      const upstream = await fetch(view.streamUrl, { signal: request.signal });
      if (!upstream.ok || !upstream.body) throw new Error(`screen stream answered ${upstream.status}`);
      const reader = upstream.body.getReader();
      // Settles however the stream ends: the helper stopped, the viewer left or the connection broke.
      void reader.closed.then(view.close, view.close);
      const body = new ReadableStream<Uint8Array>({
        pull: async (controller) => {
          // The helper ends in the middle of a stream when it is stopped or its touch input is repaired.
          const { done, value } = await reader.read().catch((error: unknown) => {
            console.warn("[simulators] stream ended", error instanceof Error ? error.message : error);
            return { done: true, value: undefined } as const;
          });
          if (done) controller.close();
          else controller.enqueue(value);
        },
        cancel: (reason) => reader.cancel(reason),
      });
      return new Response(body, { headers: { "Content-Type": upstream.headers.get("Content-Type") ?? "multipart/x-mixed-replace", "Cache-Control": "no-store" } });
    } catch (error) {
      view.close();
      throw error;
    }
  } catch (error) {
    return failure(error);
  }
}

export async function SHAPE(_request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  try {
    return Response.json({ ok: true, ...(await services().simulators.shape(id.data)) } satisfies SimulatorShapeResponse);
  } catch (error) {
    return failure(error);
  }
}

export async function BEZEL(request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  const panel = simulatorPanelSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!id.success || !panel.success) return refused("invalid panel", 400);
  try {
    return Response.json({ ok: true, bezel: await services().simulators.bezel(id.data, panel.data) } satisfies SimulatorBezelResponse);
  } catch (error) {
    return failure(error);
  }
}

export async function TOUCH(request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  const body = simulatorTouchesSchema.safeParse(await request.json().catch(() => null));
  if (!id.success || !body.success) return refused("invalid touch", 400);
  return act(() => services().simulators.touch(id.data, body.data.touches));
}

export async function FOLD(request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  const body = simulatorFoldSchema.safeParse(await request.json().catch(() => null));
  if (!id.success || !body.success) return refused("invalid fold", 400);
  return act(() => services().simulators.fold(id.data, body.data.degrees));
}

export async function BOOT(_request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  return act(() => services().simulators.boot(id.data));
}

/** Gives touch input back to the simulator. It closes every app running there. */
export async function REPAIR(_request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  return act(() => services().simulators.repairTouch(id.data));
}

export async function DEVICE_HUB(): Promise<Response> {
  return act(() => services().simulators.openDeviceHub());
}
