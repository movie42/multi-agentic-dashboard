import type { z } from "zod";
import {
  deviceIdSchema,
  isAndroidId,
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

/** The devices the cards of all canvases show. */
async function devicesOnCanvases(): Promise<Set<string>> {
  const boards = await services().sketches.all().catch((error: unknown) => {
    console.warn("[simulators] canvases not read", error);
    return {};
  });
  return new Set(Object.values(boards).flat().flatMap((item) => (item.kind === "simulator" && item.device ? [item.device.udid] : [])));
}

export async function GET(): Promise<Response> {
  const { simulators, androids } = services();
  // A Mac set up for one of the two still shows that one.
  const [[phones, emulators], shown] = await Promise.all([Promise.allSettled([simulators.list(), androids.list()]), devicesOnCanvases()]);
  if (emulators.status === "rejected") console.warn("[android] emulators not listed", emulators.reason);
  const found = emulators.status === "fulfilled" ? emulators.value : [];
  if (phones.status === "rejected" && found.length === 0) return failure(phones.reason);
  if (phones.status === "rejected") console.warn("[simulators] iOS simulators not listed", phones.reason);
  // Xcode brings dozens of simulators; the few emulators would be out of sight below them.
  const all = [...found, ...(phones.status === "fulfilled" ? phones.value : [])];
  return Response.json({ ok: true, simulators: all.map((device) => (shown.has(device.udid) ? { ...device, onCanvas: true as const } : device)).toSorted((a, b) => Number(b.booted) - Number(a.booted)) } satisfies SimulatorsResponse);
}

const hostOf = (id: string) => (isAndroidId(id) ? services().androids : services().simulators);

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

/** An Android emulator's screen comes as scrcpy's packets: src/common/simulator/scrcpyStream.ts. */
export async function STREAM(request: Request, params: Record<string, string>): Promise<Response> {
  const id = deviceIdSchema.safeParse(params.id);
  if (!id.success || !isAndroidId(id.data)) return relay(request, params, (view) => view.streamUrl);
  try {
    return new Response(await services().androids.stream(id.data), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
export const BODY = (request: Request, params: Record<string, string>) => relay(request, params, (view) => view.bodyUrl);

export async function SHAPE(_request: Request, params: Record<string, string>): Promise<Response> {
  const id = deviceIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  try {
    return Response.json({ ok: true, ...(await hostOf(id.data).shape(id.data)) } satisfies SimulatorShapeResponse);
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
    const id = deviceIdSchema.safeParse(params.id);
    const body = schema.safeParse(await request.json().catch(() => null));
    if (!id.success || !body.success) return refused("invalid input", 400);
    return act(() => work(id.data, body.data));
  };

/** An action on one simulator that needs nothing else. */
const command =
  (work: (id: string) => Promise<void>, ids: typeof deviceIdSchema | typeof simulatorIdSchema = deviceIdSchema) =>
  async (_request: Request, params: Record<string, string>): Promise<Response> => {
    const id = ids.safeParse(params.id);
    if (!id.success) return refused("invalid simulator", 400);
    return act(() => work(id.data));
  };

/** An input that comes from a person's hand on the card; an agent waits for it to end. */
const byHand =
  <Body>(work: (id: string, body: Body) => Promise<void>) =>
  (id: string, body: Body): Promise<void> => {
    services().personAtDevice.note(id);
    return work(id, body);
  };

export const TOUCH = input(simulatorTouchesSchema, byHand((id, { touches }) => hostOf(id).touch(id, touches)));
export const FOLD = input(simulatorFoldSchema, byHand((id, { degrees }) => hostOf(id).fold(id, degrees)));
export const PRESS = input(simulatorPressSchema, byHand((id, press) => hostOf(id).press(id, press)));
export const SCROLL = input(simulatorScrollSchema, byHand((id, scroll) => hostOf(id).scroll(id, scroll)));
export const TURN = command((id) => byHand(() => hostOf(id).turn(id))(id, undefined));
export const BOOT = command((id) => hostOf(id).boot(id));
export const SHUTDOWN = command((id) => hostOf(id).shutDown(id));
/** Gives touch input back to the simulator. It closes every app running there. */
export const REPAIR = command((id) => services().simulators.repairTouch(id), simulatorIdSchema);
export const RECORD = command((id) => hostOf(id).startRecording(id));

export async function STOP_RECORDING(_request: Request, params: Record<string, string>): Promise<Response> {
  const id = deviceIdSchema.safeParse(params.id);
  if (!id.success) return refused("invalid simulator", 400);
  try {
    const file = await services().attachments.newAttachment("recording.mp4", { keep: true });
    const seconds = await hostOf(id.data).stopRecording(id.data, file);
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
