import { useQuery } from "@tanstack/react-query";
import type { ScreenRotation } from "@/common/simulator/rotation";
import type { Simulator, SimulatorActionResponse, SimulatorRotationResponse, SimulatorsResponse, SimulatorTouch } from "@/common/simulator/types";
import { readJson } from "@/client/shared/api/json";

const POLL_MS = 5000;

async function requestSimulators(signal: AbortSignal): Promise<Simulator[]> {
  const payload = await readJson<SimulatorsResponse>(await fetch("/api/simulators", { cache: "no-store", signal }));
  if (!payload.ok) throw new Error(payload.error);
  return payload.simulators;
}

/** The booted simulators, polled while something shows one. */
export function useSimulators() {
  return useQuery({
    queryKey: ["simulators"],
    queryFn: ({ signal }) =>
      requestSimulators(signal).catch((error: unknown) => {
        if (!signal.aborted) console.warn("[simulators] poll failed", error);
        throw error;
      }),
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

const ROTATION_POLL_MS = 1000;

async function requestRotation(udid: string, signal: AbortSignal): Promise<ScreenRotation> {
  const payload = await readJson<SimulatorRotationResponse>(await fetch(`/api/simulators/${udid}/rotation`, { cache: "no-store", signal }));
  if (!payload.ok) throw new Error(payload.error);
  return payload.rotation;
}

/** How far to turn the shown screen; the stream itself does not say when a person turns or unfolds the device. */
export function useScreenRotation(udid: string): ScreenRotation {
  const query = useQuery({
    queryKey: ["simulators", udid, "rotation"],
    queryFn: ({ signal }) => requestRotation(udid, signal),
    refetchInterval: ROTATION_POLL_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return query.data ?? 0;
}

async function post(path: string, body?: unknown): Promise<void> {
  const response = await fetch(`/api/simulators/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const payload = await readJson<SimulatorActionResponse>(response);
  if (!payload.ok) throw new Error(payload.error);
}

export const screenUrl = (udid: string, attempt: number) => `/api/simulators/${udid}/stream?attempt=${attempt}`;
export const sendTouches = (udid: string, touches: SimulatorTouch[]) => post(`${udid}/touch`, { touches });
/** Closes every app running in the simulator. */
export const repairTouch = (udid: string) => post(`${udid}/repair`);
export const openDeviceHub = () => post("device-hub");
