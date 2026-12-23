import { useQuery } from "@tanstack/react-query";
import type { Simulator, SimulatorActionResponse, SimulatorsResponse, SimulatorTouch } from "@/common/simulator/types";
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
