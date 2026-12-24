import type { z } from "zod";
import {
  recordingScenesSchema,
  simulatorFoldSchema,
  simulatorIdSchema,
  simulatorPanelSchema,
  simulatorPressSchema,
  simulatorScrollSchema,
  simulatorTouchesSchema,
  type RecordingScenesResponse,
  type SimulatorActionResponse,
  type SimulatorBezelResponse,
  type SimulatorRecordingResponse,
  type SimulatorShapeResponse,
  type SimulatorsResponse,
} from "@/common/simulator/types";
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
async function relay(request: Request, params: Record<string, string>, urlOf: (view: { streamUrl: string; bodyUrl: string }) => string): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  try {
    const view = await services().simulators.view(id.data);
    try {
      const upstream = await fetch(urlOf(view), { signal: request.signal });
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

export const STREAM = (request: Request, params: Record<string, string>) => relay(request, params, (view) => view.streamUrl);
export const BODY = (request: Request, params: Record<string, string>) => relay(request, params, (view) => view.bodyUrl);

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

/** An action on one simulator with a checked body. */
const input =
  <Schema extends z.ZodType>(schema: Schema, work: (id: string, body: z.infer<Schema>) => Promise<void>) =>
  async (request: Request, params: Record<string, string>): Promise<Response> => {
    const id = simulatorIdSchema.safeParse(params.id);
    const body = schema.safeParse(await request.json().catch(() => null));
    if (!id.success || !body.success) return refused("invalid input", 400);
    return act(() => work(id.data, body.data));
  };

/** An action on one simulator that needs nothing else. */
const command =
  (work: (id: string) => Promise<void>) =>
  async (_request: Request, params: Record<string, string>): Promise<Response> => {
    const id = simulatorIdSchema.safeParse(params.id);
    if (!id.success) return refused("invalid simulator", 400);
    return act(() => work(id.data));
  };

export const TOUCH = input(simulatorTouchesSchema, (id, { touches }) => services().simulators.touch(id, touches));
export const FOLD = input(simulatorFoldSchema, (id, { degrees }) => services().simulators.fold(id, degrees));
export const PRESS = input(simulatorPressSchema, (id, press) => services().simulators.press(id, press));
export const SCROLL = input(simulatorScrollSchema, (id, scroll) => services().simulators.scroll(id, scroll));
export const TURN = command((id) => services().simulators.turn(id));
export const BOOT = command((id) => services().simulators.boot(id));
export const SHUTDOWN = command((id) => services().simulators.shutDown(id));
/** Gives touch input back to the simulator. It closes every app running there. */
export const REPAIR = command((id) => services().simulators.repairTouch(id));
export const RECORD = command((id) => services().simulators.startRecording(id));

export async function STOP_RECORDING(_request: Request, params: Record<string, string>): Promise<Response> {
  const id = simulatorIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  try {
    const file = await services().attachments.newAttachment("recording.mp4", { keep: true });
    const seconds = await services().simulators.stopRecording(id.data, file);
    return Response.json({ ok: true, path: file, seconds } satisfies SimulatorRecordingResponse);
  } catch (error) {
    return failure(error);
  }
}

export async function SCENES(request: Request): Promise<Response> {
  const body = recordingScenesSchema.safeParse(await request.json().catch(() => null));
  const file = body.success ? await services().attachments.attachedFile(body.data.path) : null;
  if (!body.success || !file) return refused("녹화 파일이 없어요", 404);
  try {
    return Response.json({ ok: true, scenes: await services().simulators.scenes(file, body.data.seconds) } satisfies RecordingScenesResponse);
  } catch (error) {
    return failure(error);
  }
}

export async function DEVICE_HUB(): Promise<Response> {
  return act(() => services().simulators.openDeviceHub());
}
