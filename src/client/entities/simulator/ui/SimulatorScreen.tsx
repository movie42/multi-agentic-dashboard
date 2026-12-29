import { useEffect, useRef, useState } from "react";
import { isInnerPanel } from "@/common/simulator/panels";
import { homeEdge, rawDelta, rawPoint, type ScreenRotation, turnedPoint } from "@/common/simulator/rotation";
import type { SimulatorRecording, SimulatorTouch } from "@/common/simulator/types";
import { desktopBridge } from "@/client/shared/lib/desktopBridge";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { ToolButton } from "@/client/shared/ui/ToolButton";
import { bodyUrl, openDeviceHub, pressButton, repairTouch, screenUrl, scrollScreen, sendTouches, useBezel, useScreenShape } from "../api/simulators";
import { BODY_ASPECT, type DevicePose, flatScreen, nextPose, panelPlace } from "../model/fold";
import { createScrollSender } from "../model/scrollSender";
import { createTouchSender } from "../model/touchSender";
import { useDeviceMoves } from "../model/useDeviceMoves";
import { useDevicePower } from "../model/useDevicePower";
import { BodyButton } from "./BodyButton";
import { BUTTON, DeviceOff } from "./DeviceOff";
import { DeviceToolbar } from "./DeviceToolbar";

type ScreenElement = HTMLElement | SVGElement;

export interface SimulatorScreenProps {
  udid: string;
  name: string;
  /** False while another canvas tool is on or the canvas is panned: presses then go to the canvas. */
  interactive: boolean;
  /** Stops on the frame now shown, to comment on it. */
  onFreeze: (image: HTMLImageElement | HTMLCanvasElement, rotation: ScreenRotation) => Promise<void>;
  /** Keeps the frame now shown and goes on. */
  onScreenshot: (image: HTMLImageElement | HTMLCanvasElement, rotation: ScreenRotation) => Promise<void>;
  onRecorded: (recording: SimulatorRecording) => void;
}

/** The room an iPhone's panel takes until the simulator tells its own. */
const USUAL_PANEL = { width: 1206, height: 2622 };

const share = (part: number, whole: number) => `${(part / whole) * 100}%`;
const ratio = (at: number, start: number, length: number) => Math.min(1, Math.max(0, (at - start) / length));

/** About as long as iOS turns the app inside. */
const TURN_TRANSITION = ["transform", "width"].map((property) => `${property} 350ms ease-in-out`).join(", ");
/** The share of the body's picture the open device takes, upright and on its side; a folded one takes no more. */
const BODY_ROOM = { upright: { width: 0.83, height: 0.67 }, turned: { width: 0.61, height: 0.92 } };
/** The body's buttons in the order the picture tells their places. */
const BODY_BUTTON_ORDER = ["Volume Down", "Volume Up", "Sleep/Wake"];
/** Longer than the body's first picture takes. */
const BODY_RETRY_MS = 12_000;

const BODY_PLACE = "absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 select-none";

/** A booted simulator's live screen; a press on it is a touch in the simulator. */
export function SimulatorScreen({ udid, name, interactive, onFreeze, onScreenshot, onRecorded }: SimulatorScreenProps) {
  const power = useDevicePower(udid);
  const { simulator, live, refetch, shutDown } = power;
  /** Opens the screen anew: the browser does not reopen a stream that ended, nor the app a surface that went away. */
  const [attempt, setAttempt] = useState(0);
  const moves = useDeviceMoves();
  const shape = useScreenShape(udid, { enabled: live, moving: moves.moving });
  const folds = shape?.hinge !== undefined;
  const bezel = useBezel(udid, shape);
  const body = shape?.body;
  const awaitsBody = live && folds && !body;
  /** Asks for the body's picture anew: the browser does not when the helper behind it was replaced. */
  const [bodyAttempt, setBodyAttempt] = useState(0);
  const hadBody = useRef(false);
  useEffect(() => {
    if (body) hadBody.current = true;
  }, [body]);
  useEffect(() => {
    if (!awaitsBody) return;
    const timer = setTimeout(() => setBodyAttempt((current) => current + 1), hadBody.current ? 0 : BODY_RETRY_MS);
    hadBody.current = false;
    return () => clearTimeout(timer);
  }, [awaitsBody, bodyAttempt]);
  const [pose, setPose] = useState<DevicePose | null>(null);
  if (shape) {
    const next = nextPose(pose, shape);
    if (next.panel !== pose?.panel || !Object.is(next.angle, pose.angle)) setPose(next);
  }
  const rotation = shape?.rotation ?? 0;
  const native = desktopBridge()?.simulatorScreen;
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
  const hitRef = useRef<SVGSVGElement>(null);
  const [repairing, setRepairing] = useState(false);
  /** The panel's side the drag under way came in over. */
  const edgeRef = useRef<number | undefined>(undefined);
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
  const [scroll] = useState(() => createScrollSender((step) => scrollScreen(udid, step), fail));

  if (!simulator || !live) return <DeviceOff kind="시뮬레이터" udid={udid} power={power} />;

  const sideways = rotation === 90 || rotation === 270;
  /** The place on the panel as built in, under the pointer. */
  const rawPlaceOf = (event: React.MouseEvent<ScreenElement>) => {
    const box = (hitRef.current ?? event.currentTarget).getBoundingClientRect();
    if (body) return panelPlace(body.pieces, { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
    return rawPoint(rotation, { x: ratio(event.clientX, box.left, box.width), y: ratio(event.clientY, box.top, box.height) });
  };
  const touch = (type: SimulatorTouch["type"], event: React.PointerEvent<ScreenElement>) => {
    const place = rawPlaceOf(event);
    if (type === "begin") edgeRef.current = homeEdge(rotation, turnedPoint(rotation, place).y);
    send({ type, ...place, edge: edgeRef.current });
  };
  const onWheel = (event: React.WheelEvent<ScreenElement>) => {
    // Those zoom the canvas.
    if (!interactive || event.ctrlKey || event.metaKey) return;
    const box = event.currentTarget.getBoundingClientRect();
    scroll({ ...rawPlaceOf(event), ...rawDelta(rotation, { dx: event.deltaX / box.width, dy: event.deltaY / box.height }) });
  };
  const onDown = (event: React.PointerEvent<ScreenElement>) => {
    if (!interactive || event.button !== 0) return;
    event.stopPropagation();
    if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.touching = "";
    setError(null);
    touch("begin", event);
  };
  const onMove = (event: React.PointerEvent<ScreenElement>) => {
    if (event.currentTarget.dataset.touching === undefined) return;
    event.stopPropagation();
    touch("move", event);
  };
  const onUp = (event: React.PointerEvent<ScreenElement>) => {
    if (event.currentTarget.dataset.touching === undefined) return;
    event.stopPropagation();
    delete event.currentTarget.dataset.touching;
    touch("end", event);
  };

  const { width: deviceWidth, height: deviceHeight } = bezel ?? shape ?? USUAL_PANEL;
  const opening = bezel?.screen ?? { x: 0, y: 0, width: deviceWidth, height: deviceHeight };
  const aspect = deviceWidth / deviceHeight;
  // The largest that fits; a device on its side fits with its sides swapped.
  const fittedWidth = sideways ? `min(100cqh, ${100 * aspect}cqw)` : `min(100cqw, ${100 * aspect}cqh)`;
  const inner = folds && isInnerPanel(shape);
  const hinge = shape?.hinge ?? 0;
  const room = BODY_ROOM[sideways === inner ? "upright" : "turned"];
  const bodyWidth = `min(${100 / room.width}cqw, ${(100 * BODY_ASPECT) / room.height}cqh)`;
  const bodyBox = { aspectRatio: BODY_ASPECT, width: bodyWidth };
  const flat = body ? flatScreen(body.pieces) : null;
  // The body's picture is softer and later than the screen itself, which lies over it whenever it can.
  const still = !moves.moving && (inner ? Math.min(hinge, body?.hinge ?? 0) > 179 : Math.max(hinge, body?.hinge ?? 180) < 1);
  const outline = bezel?.mask ? `url("${bezel.mask}")` : undefined;
  const boxOf = (box: { x: number; y: number; width: number; height: number }) => ({
    left: share(box.x, deviceWidth),
    top: share(box.y, deviceHeight),
    width: share(box.width, deviceWidth),
    height: share(box.height, deviceHeight),
  });
  const input = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp, onWheel, "data-scroll": interactive ? "" : undefined };
  const label = { role: "img", "aria-label": `${name} 화면` };
  const screen = {
    ...(body ? { "aria-hidden": true } : { ...input, ...label }),
    style: {
      ...(body ? { left: 0, top: 0, width: "100%", height: "100%" } : boxOf(opening)),
      maskImage: outline,
      maskSize: "100% 100%",
    },
    className: `absolute select-none ${bezel ? "" : "rounded-[10px]"}`,
  };

  const move = (work: Promise<void>) => {
    moves.start();
    run(work);
  };
  const run = (work: Promise<void>) => {
    setError(null);
    work.catch(fail);
  };
  const withPicture = (take: typeof onFreeze) => {
    const shown = canvasRef.current ?? imageRef.current;
    if (shown) run(take(shown, rotation));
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
      <div className="relative min-h-0 flex-1 overflow-hidden [container-type:size]">
        {folds && (
          <img
            key={`${attempt}-${bodyAttempt}`}
            data-testid="simulator-body"
            src={bodyUrl(udid, attempt * 1000 + bodyAttempt)}
            alt=""
            draggable={false}
            className={`${BODY_PLACE} pointer-events-none ${body ? "" : "invisible"}`}
            style={bodyBox}
          />
        )}
        {/* Stays the same element with and without the body's picture: a canvas gets a picture only when the screen changes. */}
        <div
          data-testid="simulator-device"
          className={`absolute ${body ? "pointer-events-none" : "top-1/2 left-1/2"}`}
          style={
            body
              ? {
                  visibility: still && flat ? undefined : "hidden",
                  left: `calc(50% + ${bodyWidth} * ${(flat?.middle.x ?? 0.5) - 0.5})`,
                  top: `calc(50% + ${bodyWidth} * ${((flat?.middle.y ?? 0.5) - 0.5) / BODY_ASPECT})`,
                  width: `calc(${bodyWidth} * ${flat?.width ?? 0})`,
                  height: `calc(${bodyWidth} * ${(flat?.height ?? 0) / BODY_ASPECT})`,
                  transform: `translate(-50%, -50%) rotate(${Math.round(flat?.angle ?? 0)}deg)`,
                }
              : {
                  aspectRatio: aspect,
                  width: fittedWidth,
                  transform: `translate(-50%, -50%) rotate(${pose?.angle ?? rotation}deg)`,
                  transition: pose?.jump === false ? TURN_TRANSITION : undefined,
                }
          }
        >
          {bezel && !body && <img src={bezel.image} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full max-w-none select-none" />}
          {native ? (
            <canvas key={attempt} ref={canvasRef} data-simulator={udid} {...screen} />
          ) : (
            <img key={attempt} ref={imageRef} src={screenUrl(udid, attempt)} alt={body ? "" : `${name} 화면`} draggable={false} onError={() => setError("화면을 불러오지 못했어요")} {...screen} />
          )}
          {!body && bezel?.buttons.map((button) => <BodyButton key={button.name} name={button.name} style={boxOf(button)} onPress={() => run(pressButton(udid, { page: button.page, usage: button.usage }))} disabled={!interactive} />)}
        </div>
        {body && (
          <div className={`${BODY_PLACE} pointer-events-none`} style={bodyBox}>
            <svg ref={hitRef} {...label} viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full">
              {body.pieces.map((piece) => (
                <polygon key={piece[4]?.join()} {...input} points={piece.slice(0, 4).join(" ")} fill="transparent" className="pointer-events-auto" />
              ))}
            </svg>
            {body.buttons.map(({ x, y, angle }, index) => {
              const button = bezel?.buttons.find((entry) => entry.name === BODY_BUTTON_ORDER[index]);
              return (
                button && (
                  <BodyButton
                    key={button.name}
                    name={button.name}
                    style={{ left: share(x, 1), top: share(y, 1), width: "6%", height: "2.4%", transform: `translate(-50%, -50%) rotate(${angle}deg)` }}
                    onPress={() => run(pressButton(udid, { page: button.page, usage: button.usage }))}
                    disabled={!interactive}
                  />
                )
              );
            })}
          </div>
        )}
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
      <DeviceToolbar
        udid={udid}
        shape={shape}
        more={<ToolButton label="DeviceHub에서 열기" icon={ACTION_ICONS.deviceHub} onClick={() => run(openDeviceHub())} />}
        powerLabel="시뮬레이터 끄기"
        run={run}
        move={move}
        onScreenshot={() => withPicture(onScreenshot)}
        onFreeze={() => withPicture(onFreeze)}
        onRecorded={onRecorded}
        onPowerOff={() => shutDown.mutateAsync(udid)}
      />
    </div>
  );
}
