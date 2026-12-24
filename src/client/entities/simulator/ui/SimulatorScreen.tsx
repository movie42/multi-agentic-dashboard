import { useEffect, useRef, useState } from "react";
import { rawPoint, type ScreenRotation } from "@/common/simulator/rotation";
import type { SimulatorTouch } from "@/common/simulator/types";
import { desktopBridge } from "@/client/shared/lib/desktopBridge";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { Toolbar, ToolButton } from "@/client/shared/ui/ToolButton";
import { foldSimulator, openDeviceHub, repairTouch, screenUrl, sendTouches, useBezel, useBootSimulator, useScreenShape, useSimulators } from "../api/simulators";
import { createTouchSender } from "../model/touchSender";

interface SimulatorScreenProps {
  udid: string;
  name: string;
  /** False while another canvas tool is on or the canvas is panned: presses then go to the canvas. */
  interactive: boolean;
  /** Stops on the frame now shown, to comment on it. */
  onFreeze?: (image: HTMLImageElement | HTMLCanvasElement, rotation: ScreenRotation) => Promise<void>;
}

/** The room an iPhone's panel takes until the simulator tells its own. */
const USUAL_PANEL = { width: 1206, height: 2622 };

const share = (part: number, whole: number) => `${(part / whole) * 100}%`;
const ratio = (at: number, start: number, length: number) => Math.min(1, Math.max(0, (at - start) / length));

const BUTTON = "pointer-events-auto rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-50";

/** A booted simulator's live screen; a press on it is a touch in the simulator. */
export function SimulatorScreen({ udid, name, interactive, onFreeze }: SimulatorScreenProps) {
  const { data: simulators, refetch } = useSimulators();
  const boot = useBootSimulator();
  /** Opens the screen anew: the browser does not reopen a stream that ended, nor the app a surface that went away. */
  const [attempt, setAttempt] = useState(0);
  const booted = simulators?.find((entry) => entry.udid === udid)?.booted;
  const live = booted === true && !boot.isPending;
  const shape = useScreenShape(udid, live);
  const bezel = useBezel(udid, shape);
  const rotation = shape?.rotation ?? 0;
  const native = desktopBridge()?.simulatorScreen;
  /** Only the state it is first seen in counts: one turned off later was turned off by a person. */
  const seen = useRef(false);
  const { mutate: startBoot } = boot;
  useEffect(() => {
    if (booted === undefined || seen.current) return;
    seen.current = true;
    if (!booted) startBoot(udid);
  }, [booted, udid, startBoot]);
  const width = shape?.width;
  const height = shape?.height;
  useEffect(() => {
    if (native && live && width && height) native.watch(udid, { width, height });
  }, [native, live, udid, width, height, attempt]);
  useEffect(() => {
    if (!native || !live) return;
    return () => native.unwatch(udid);
  }, [native, live, udid, attempt]);
  const [error, setError] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [repairing, setRepairing] = useState(false);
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
  // Touch is taken back at the end of a boot, which would cut a screen opened before that.
  if (boot.isPending) return <p className="p-3 text-[13px] text-muted">시뮬레이터를 켜고 있어요</p>;
  if (!simulator.booted)
    return (
      <div data-sketch-ui className="flex flex-col items-start gap-2 p-3 text-[13px] text-muted">
        <p>시뮬레이터가 꺼져 있어요</p>
        <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => boot.mutate(udid)} className={`${BUTTON} bg-fg text-bg`}>
          켜기
        </button>
        {boot.error && <p className="text-[12px] text-accent">{boot.error.message}</p>}
      </div>
    );

  const folded = (shape?.hinge ?? 180) < 90;
  const sideways = rotation === 90 || rotation === 270;
  const touch = (type: SimulatorTouch["type"], event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    send({ type, ...rawPoint(rotation, { x: ratio(event.clientX, box.left, box.width), y: ratio(event.clientY, box.top, box.height) }) });
  };
  const onDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!interactive || event.button !== 0) return;
    event.stopPropagation();
    if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.touching = "";
    setError(null);
    touch("begin", event);
  };
  const onMove = (event: React.PointerEvent<HTMLElement>) => {
    if (event.currentTarget.dataset.touching === undefined) return;
    event.stopPropagation();
    touch("move", event);
  };
  const onUp = (event: React.PointerEvent<HTMLElement>) => {
    if (event.currentTarget.dataset.touching === undefined) return;
    event.stopPropagation();
    delete event.currentTarget.dataset.touching;
    touch("end", event);
  };

  const { width: deviceWidth, height: deviceHeight } = bezel ?? shape ?? USUAL_PANEL;
  const opening = bezel?.screen ?? { x: 0, y: 0, width: deviceWidth, height: deviceHeight };
  const aspect = deviceWidth / deviceHeight;
  const outline = bezel?.mask ? `url("${bezel.mask}")` : undefined;
  const screen = {
    onPointerDown: onDown,
    onPointerMove: onMove,
    onPointerUp: onUp,
    onPointerCancel: onUp,
    style: {
      left: share(opening.x, deviceWidth),
      top: share(opening.y, deviceHeight),
      width: share(opening.width, deviceWidth),
      height: share(opening.height, deviceHeight),
      maskImage: outline,
      maskSize: "100% 100%",
    },
    className: `absolute select-none ${bezel ? "" : "rounded-[10px]"}`,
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
        <div
          data-testid="simulator-device"
          className="absolute top-1/2 left-1/2"
          style={{
            aspectRatio: aspect,
            // The largest that fits; a device on its side fits with its sides swapped.
            width: sideways ? `min(100cqh, ${100 * aspect}cqw)` : `min(100cqw, ${100 * aspect}cqh)`,
            transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
          }}
        >
          {bezel && <img src={bezel.image} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full max-w-none select-none" />}
          {native ? (
            <canvas key={attempt} ref={canvasRef} data-simulator={udid} role="img" aria-label={`${name} 화면`} {...screen} />
          ) : (
            <img key={attempt} ref={imageRef} src={screenUrl(udid, attempt)} alt={`${name} 화면`} draggable={false} onError={() => setError("화면을 불러오지 못했어요")} {...screen} />
          )}
        </div>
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
      <Toolbar>
        {onFreeze && (
          <ToolButton
            label="화면 멈추고 코멘트 달기"
            icon={ACTION_ICONS.freezeToComment}
            onClick={() => {
              setError(null);
              const shown = canvasRef.current ?? imageRef.current;
              if (shown) onFreeze(shown, rotation).catch(fail);
            }}
          />
        )}
        {shape?.hinge !== undefined && (
          <ToolButton label={folded ? "펼치기" : "접기"} icon={folded ? ACTION_ICONS.unfoldDevice : ACTION_ICONS.foldDevice} onClick={() => void foldSimulator(udid, folded ? 180 : 0).catch(fail)} />
        )}
        <ToolButton label="DeviceHub에서 열기" icon={ACTION_ICONS.deviceHub} onClick={() => void openDeviceHub().catch(fail)} />
      </Toolbar>
    </div>
  );
}
