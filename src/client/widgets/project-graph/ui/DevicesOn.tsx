import { useEffect, useState } from "react";
import type { Simulator } from "@/common/simulator/types";
import { useShutDownSimulator, useSimulators } from "@/client/entities/simulator";

/** Asking what runs costs the Mac a little each time, so it is asked rarely while only the count shows. */
const CLOSED_POLL_MS = 30_000;

function DeviceRow({ device: { udid, name, os, busy, onCanvas } }: { device: Simulator }) {
  const shutDown = useShutDownSimulator();
  return (
    <li className="flex flex-col gap-1 rounded-[8px] px-2 py-1.5 hover:bg-tint">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-fg">{name}</p>
          <p className="text-[12px] text-muted">{[os, onCanvas ? "캔버스에 있음" : "캔버스에 없음", ...(busy ? ["켜지거나 꺼지는 중"] : [])].join(" · ")}</p>
        </div>
        <button
          type="button"
          aria-label={`${name} 끄기`}
          disabled={shutDown.isPending}
          onClick={() => shutDown.mutate(udid)}
          className="shrink-0 rounded-full border border-hair px-2.5 py-0.5 text-[12px] text-muted hover:bg-tint-2 hover:text-fg disabled:cursor-progress disabled:opacity-60"
        >
          {shutDown.isPending ? "끄는 중" : "끄기"}
        </button>
      </div>
      {shutDown.error && (
        <p role="alert" className="text-[12px] text-accent">
          {shutDown.error.message}
        </p>
      )}
    </li>
  );
}

/** Every simulator and emulator that runs on this Mac, also the ones whose card was closed, to turn off what is not needed. */
export function DevicesOn() {
  const [open, setOpen] = useState(false);
  const { data: simulators = [] } = useSimulators(open ? undefined : CLOSED_POLL_MS);
  const running = simulators.filter(({ booted, busy }) => booted || busy).toSorted((a, b) => Number(a.onCanvas ?? false) - Number(b.onCanvas ?? false));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        disabled={running.length === 0 && !open}
        onClick={() => setOpen((value) => !value)}
        title={running.length === 0 ? "켜져 있는 시뮬레이터와 에뮬레이터가 없어요" : "켜져 있는 시뮬레이터와 에뮬레이터를 보고 꺼요"}
        className="rounded-full bg-bg px-3 py-1.5 text-[12px] leading-none font-semibold text-fg shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint disabled:cursor-default disabled:text-muted disabled:opacity-60 disabled:hover:bg-bg"
      >
        켜진 기기 {running.length}
      </button>
      {open && (
        <>
          <button type="button" aria-label="켜진 기기 닫기" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div
            role="dialog"
            aria-label="켜진 기기"
            className="absolute top-full left-0 z-50 mt-2 flex max-h-[60vh] w-80 flex-col gap-1 overflow-y-auto rounded-[12px] bg-bg p-2 shadow-[0_16px_40px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]"
          >
            <ul className="flex flex-col gap-0.5">
              {running.map((device) => (
                <DeviceRow key={device.udid} device={device} />
              ))}
            </ul>
            <p className="px-2 py-1 text-[12px] text-muted">{running.length === 0 ? "켜진 기기가 없어요" : "캔버스에 없는 기기도 다른 세션이 쓰고 있을 수 있어요"}</p>
          </div>
        </>
      )}
    </div>
  );
}
