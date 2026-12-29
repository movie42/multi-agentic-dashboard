import { useEffect } from "react";
import { useBootSimulator, useShutDownSimulator, useSimulators } from "../api/simulators";

/** Whether the device is on. One that went off is turned on again, unless a person turned it off here. */
export function useDevicePower(udid: string) {
  const { data: simulators, refetch } = useSimulators();
  const boot = useBootSimulator();
  const shutDown = useShutDownSimulator();
  const listed = simulators?.find((entry) => entry.udid === udid);
  const booted = listed?.booted;
  const goesOffUnasked = booted === false && !listed?.keptOff;
  const { mutate: startBoot } = boot;
  // Runs only when it goes off or is first seen off, so a boot that failed is not tried over and over.
  useEffect(() => {
    if (goesOffUnasked) startBoot(udid);
  }, [goesOffUnasked, udid, startBoot]);
  return { found: simulators !== undefined, simulator: listed, refetch, boot, shutDown, live: booted === true && !boot.isPending && !shutDown.isPending };
}

export type DevicePower = ReturnType<typeof useDevicePower>;
