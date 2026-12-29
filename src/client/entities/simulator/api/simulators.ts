import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  RecordingScenesResponse,
  ScreenShape,
  Simulator,
  SimulatorActionResponse,
  SimulatorBezel,
  SimulatorBezelResponse,
  SimulatorCaptureResponse,
  SimulatorPress,
  SimulatorRecording,
  SimulatorRecordingResponse,
  SimulatorScroll,
  SimulatorShapeResponse,
  SimulatorsResponse,
  SimulatorTouch,
} from "@/common/simulator/types";
import { readJson } from "@/client/shared/api/json";

const POLL_MS = 5000;

async function requestSimulators(signal: AbortSignal): Promise<Simulator[]> {
  const payload = await readJson<SimulatorsResponse>(await fetch("/api/simulators", { cache: "no-store", signal }));
  if (!payload.ok) throw new Error(payload.error);
  return payload.simulators;
}

/** The simulators of this Mac, booted ones first, polled while something shows one. */
export function useSimulators(pollMs = POLL_MS) {
  return useQuery({
    queryKey: ["simulators"],
    queryFn: ({ signal }) =>
      requestSimulators(signal).catch((error: unknown) => {
        if (!signal.aborted) console.warn("[simulators] poll failed", error);
        throw error;
      }),
    refetchInterval: pollMs,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** Short, so a fold or a turn made on the simulator shows without a pause. */
const SHAPE_POLL_MS = 300;
/** While the device is being folded or turned from here. */
const MOVING_POLL_MS = 40;

async function requestShape(udid: string, signal: AbortSignal): Promise<ScreenShape> {
  const payload = await readJson<SimulatorShapeResponse>(await fetch(`/api/simulators/${udid}/shape`, { cache: "no-store", signal }));
  if (!payload.ok) throw new Error(payload.error);
  const { rotation, width, height, hinge, body, recordingSince, turned, panels } = payload;
  return { rotation, width, height, hinge, body, recordingSince, turned, panels };
}

/** The shown screen itself does not say when a person turns or folds the device. */
export function useScreenShape(udid: string, { enabled, moving }: { enabled: boolean; moving: boolean }): ScreenShape | null {
  const query = useQuery({
    queryKey: ["simulators", udid, "shape"],
    queryFn: ({ signal }) => requestShape(udid, signal),
    enabled,
    refetchInterval: moving ? MOVING_POLL_MS : SHAPE_POLL_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return query.data ?? null;
}

/** The device's body around its panel; null until it is drawn and when Xcode has none. */
export function useBezel(udid: string, panel: { width: number; height: number } | null): SimulatorBezel | null {
  const query = useQuery({
    queryKey: ["simulators", udid, "bezel", panel?.width, panel?.height],
    queryFn: async ({ signal }) => {
      try {
        const payload = await readJson<SimulatorBezelResponse>(await fetch(`/api/simulators/${udid}/bezel?width=${panel?.width}&height=${panel?.height}`, { signal }));
        if (!payload.ok) throw new Error(payload.error);
        return payload.bezel ?? null;
      } catch (error) {
        if (!signal.aborted) console.warn("[simulators] bezel failed", error);
        throw error;
      }
    },
    enabled: panel !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  return query.data ?? null;
}

const request = (path: string, body: unknown = {}) =>
  fetch(`/api/simulators/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function post(path: string, body?: unknown): Promise<void> {
  const payload = await readJson<SimulatorActionResponse>(await request(path, body));
  if (!payload.ok) throw new Error(payload.error);
}

export const screenUrl = (udid: string, attempt: number) => `/api/simulators/${udid}/stream?attempt=${attempt}`;
export const bodyUrl = (udid: string, attempt: number) => `/api/simulators/${udid}/body?attempt=${attempt}`;
export const sendTouches = (udid: string, touches: SimulatorTouch[]) => post(`${udid}/touch`, { touches });
export const foldSimulator = (udid: string, degrees: number) => post(`${udid}/fold`, { degrees });
export const pressButton = (udid: string, press: SimulatorPress) => post(`${udid}/press`, press);
export const scrollScreen = (udid: string, scroll: SimulatorScroll) => post(`${udid}/scroll`, scroll);
export const turnDevice = (udid: string) => post(`${udid}/turn`);
export const startRecording = (udid: string) => post(`${udid}/recording`);

export async function stopRecording(udid: string): Promise<SimulatorRecording> {
  const payload = await readJson<SimulatorRecordingResponse>(await request(`${udid}/recording/stop`));
  if (!payload.ok) throw new Error(payload.error);
  return { path: payload.path, seconds: payload.seconds };
}

/** Saves the screen as it is now and tells where, for an agent to open. */
export async function saveScreen(udid: string): Promise<string> {
  const payload = await readJson<SimulatorCaptureResponse>(await request(`${udid}/capture`));
  if (!payload.ok) throw new Error(payload.error);
  return payload.path;
}

/** Where the agent that works on this device answers. */
export const deviceAgentUrl = (udid: string) => `/api/simulators/${udid}/agent`;

/** Pictures out of a recording, for a session that cannot watch it. */
export async function recordingScenes(path: string, seconds: number): Promise<{ path: string; at: number }[]> {
  const payload = await readJson<RecordingScenesResponse>(await request("recordings/scenes", { path, seconds }));
  if (!payload.ok) throw new Error(payload.error);
  return payload.scenes;
}

/** Boots a simulator with no window of its own. */
export function useBootSimulator() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (udid: string) => post(`${udid}/boot`),
    onSuccess: () => client.invalidateQueries({ queryKey: ["simulators"], exact: true }),
    onError: (error) => console.warn("[simulators] boot failed", error),
  });
}
/** Turns a simulator off until a person turns it on. */
export function useShutDownSimulator() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (udid: string) => post(`${udid}/shutdown`),
    onSettled: () => client.invalidateQueries({ queryKey: ["simulators"], exact: true }),
    onError: (error) => console.warn("[simulators] shutdown failed", error),
  });
}
/** Closes every app running in the simulator. */
export const repairTouch = (udid: string) => post(`${udid}/repair`);
export const openDeviceHub = () => post("device-hub");
