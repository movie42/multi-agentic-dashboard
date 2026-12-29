import type { DevicePower } from "../model/useDevicePower";

export const BUTTON = "pointer-events-auto rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-50";

/** What stands where the screen of a device that is not on would be. */
export function DeviceOff({ kind, udid, power }: { kind: "시뮬레이터" | "에뮬레이터"; udid: string; power: DevicePower }) {
  const { found, simulator, boot, shutDown } = power;
  if (!found) return <p className="p-3 text-[13px] text-muted">{kind}를 찾고 있어요</p>;
  if (!simulator) return <p className="p-3 text-[13px] text-muted">{kind}가 꺼져 있어요</p>;
  // Touch is taken back at the end of a boot, which would cut a screen opened before that.
  if (boot.isPending) return <p className="p-3 text-[13px] text-muted">{kind}를 켜고 있어요</p>;
  if (shutDown.isPending) return <p className="p-3 text-[13px] text-muted">{kind}를 끄고 있어요</p>;
  return (
    <div data-sketch-ui className="flex flex-col items-start gap-2 p-3 text-[13px] text-muted">
      <p>{kind}가 꺼져 있어요</p>
      <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => boot.mutate(udid)} className={`${BUTTON} bg-fg text-bg`}>
        켜기
      </button>
      {boot.error && <p className="text-[12px] text-accent">{boot.error.message}</p>}
    </div>
  );
}
