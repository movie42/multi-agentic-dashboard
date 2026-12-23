import type { SketchSimulator } from "@/common/sketch/types";
import { SimulatorScreen, useSimulators } from "@/client/entities/simulator";

interface SimulatorItemProps {
  item: SketchSimulator;
  /** Presses on the screen go to the simulator; false while they belong to the canvas. */
  interactive: boolean;
  onPick: (device: { udid: string; name: string }) => void;
}

function DevicePicker({ onPick }: Pick<SimulatorItemProps, "onPick">) {
  const { data: simulators, error } = useSimulators();
  if (error) return <p className="p-1 text-[13px] text-accent">시뮬레이터 목록을 불러오지 못했어요</p>;
  if (!simulators) return <p className="p-1 text-[13px] text-muted">시뮬레이터를 찾고 있어요</p>;
  if (simulators.length === 0) return <p className="p-1 text-[13px] text-muted">켜져 있는 시뮬레이터가 없어요</p>;
  return (
    <div className="flex flex-col gap-1">
      {simulators.map(({ udid, name }) => (
        <button
          key={udid}
          type="button"
          data-sketch-ui
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onPick({ udid, name })}
          className="rounded-[8px] bg-tint px-3 py-2 text-left text-[13px] font-semibold text-fg hover:bg-tint-2"
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** A live simulator on the canvas: its header moves it, its screen takes touches. */
export function SimulatorItem({ item, interactive, onPick }: SimulatorItemProps) {
  return (
    <foreignObject x={item.x} y={item.y} width={item.w} height={item.h}>
      <div className="flex h-full w-full flex-col gap-2 rounded-[14px] border border-hair bg-bg p-2.5">
        <span className="cursor-grab truncate text-[13px] font-semibold text-fg">{item.device?.name ?? "시뮬레이터 고르기"}</span>
        <div className="min-h-0 flex-1">
          {item.device ? <SimulatorScreen key={item.device.udid} udid={item.device.udid} name={item.device.name} interactive={interactive} /> : <DevicePicker onPick={onPick} />}
        </div>
      </div>
    </foreignObject>
  );
}
