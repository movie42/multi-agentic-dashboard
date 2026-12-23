import { useRef, useState } from "react";
import { rawPoint, type ScreenRotation } from "@/common/simulator/rotation";
import type { SimulatorTouch } from "@/common/simulator/types";
import { openDeviceHub, repairTouch, screenUrl, sendTouches, useScreenRotation, useSimulators } from "../api/simulators";
import { createTouchSender } from "../model/touchSender";

interface SimulatorScreenProps {
  udid: string;
  name: string;
  /** False while another canvas tool is on or the canvas is panned: presses then go to the canvas. */
  interactive: boolean;
  /** Stops on the frame now shown, to comment on it. */
  onFreeze?: (image: HTMLImageElement, rotation: ScreenRotation) => Promise<void>;
}

const ratio = (at: number, start: number, length: number) => Math.min(1, Math.max(0, (at - start) / length));

const BUTTON = "pointer-events-auto rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-50";

/** A booted simulator's live screen; a press on it is a touch in the simulator. */
export function SimulatorScreen({ udid, name, interactive, onFreeze }: SimulatorScreenProps) {
  const { data: simulators, refetch } = useSimulators();
  const rotation = useScreenRotation(udid);
  const [error, setError] = useState<string | null>(null);
  const screenRef = useRef<HTMLImageElement>(null);
  const [repairing, setRepairing] = useState(false);
  /** Changes the stream's address, since the browser does not reopen one that ended. */
  const [attempt, setAttempt] = useState(0);
  const fail = (failure: unknown) => {
    console.warn("[simulator]", failure);
    setError(failure instanceof Error ? failure.message : String(failure));
  };
  const [send] = useState(() =>
    createTouchSender(
      (touches) => sendTouches(udid, touches),
      (failure) => {
        fail(failure);
        void refetch();
      },
    ),
  );

  if (!simulators) return <p className="p-3 text-[13px] text-muted">시뮬레이터를 찾고 있어요</p>;
  const simulator = simulators.find((entry) => entry.udid === udid);
  if (!simulator) return <p className="p-3 text-[13px] text-muted">시뮬레이터가 꺼져 있어요</p>;

  const sideways = rotation === 90 || rotation === 270;
  const touch = (type: SimulatorTouch["type"], event: React.PointerEvent<HTMLImageElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    send({ type, ...rawPoint(rotation, { x: ratio(event.clientX, box.left, box.width), y: ratio(event.clientY, box.top, box.height) }) });
  };
  const onDown = (event: React.PointerEvent<HTMLImageElement>) => {
    if (!interactive || event.button !== 0) return;
    event.stopPropagation();
    if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.touching = "";
    setError(null);
    touch("begin", event);
  };
  const onMove = (event: React.PointerEvent<HTMLImageElement>) => {
    if (event.currentTarget.dataset.touching === undefined) return;
    event.stopPropagation();
    touch("move", event);
  };
  const onUp = (event: React.PointerEvent<HTMLImageElement>) => {
    if (event.currentTarget.dataset.touching === undefined) return;
    event.stopPropagation();
    delete event.currentTarget.dataset.touching;
    touch("end", event);
  };

  const connectTouch = async () => {
    setRepairing(true);
    setError(null);
    try {
      await repairTouch(udid);
      await refetch();
      setAttempt((current) => current + 1);
    } catch (failure) {
      fail(failure);
    } finally {
      setRepairing(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5">
      <div className="relative min-h-0 flex-1 [container-type:size]">
        <img
          key={attempt}
          ref={screenRef}
          src={screenUrl(udid, attempt)}
          alt={`${name} 화면`}
          draggable={false}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onError={() => setError("화면을 불러오지 못했어요")}
          style={{ transform: `translate(-50%, -50%) rotate(${rotation}deg)` }}
          className={`absolute top-1/2 left-1/2 rounded-[10px] select-none ${sideways ? "max-h-[100cqw] max-w-[100cqh]" : "max-h-full max-w-full"}`}
        />
      </div>
      {simulator.touchBlocked && (
        <div data-sketch-ui className="flex flex-col items-start gap-1 text-[12px] text-muted">
          <button type="button" disabled={repairing} onPointerDown={(event) => event.stopPropagation()} onClick={() => void connectTouch()} className={`${BUTTON} bg-fg text-bg`}>
            터치 연결하기
          </button>
          <span>이 시뮬레이터에서 실행 중인 앱이 모두 닫혀요</span>
        </div>
      )}
      {error && <p className="text-[12px] text-accent">{error}</p>}
      <div data-sketch-ui className="flex gap-1">
        {onFreeze && (
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => {
              setError(null);
              if (screenRef.current) onFreeze(screenRef.current, rotation).catch(fail);
            }}
            className={`${BUTTON} bg-fg text-bg`}
          >
            화면 멈추고 코멘트 달기
          </button>
        )}
        <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => void openDeviceHub().catch(fail)} className={`${BUTTON} text-muted hover:bg-tint`}>
          DeviceHub에서 열기
        </button>
      </div>
    </div>
  );
}
