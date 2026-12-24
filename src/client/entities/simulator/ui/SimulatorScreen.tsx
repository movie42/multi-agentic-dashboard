import { useEffect, useRef, useState } from "react";
import { COVER_PANEL, INNER_PANEL, isInnerPanel } from "@/common/simulator/panels";
import { homeEdge, rawDelta, rawPoint, type ScreenRotation } from "@/common/simulator/rotation";
import type { SimulatorRecording, SimulatorTouch } from "@/common/simulator/types";
import { desktopBridge } from "@/client/shared/lib/desktopBridge";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { Toolbar, ToolButton } from "@/client/shared/ui/ToolButton";
import {
  foldSimulator,
  openDeviceHub,
  pressButton,
  repairTouch,
  screenUrl,
  scrollScreen,
  sendTouches,
  startRecording,
  stopRecording,
  turnDevice,
  useBezel,
  useBootSimulator,
  useScreenShape,
  useSimulators,
} from "../api/simulators";
import { type DevicePose, nextPose, unfolded, VIEW_DISTANCE } from "../model/fold";
import { createScrollSender } from "../model/scrollSender";
import { createTouchSender } from "../model/touchSender";
import { RecordingTime } from "./RecordingTime";

interface SimulatorScreenProps {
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

const nearestFold = (hinge: number) => FOLDS.toSorted((a, b) => Math.abs(a.degrees - hinge) - Math.abs(b.degrees - hinge))[0]?.degrees;
const share = (part: number, whole: number) => `${(part / whole) * 100}%`;
const ratio = (at: number, start: number, length: number) => Math.min(1, Math.max(0, (at - start) / length));

/** The body's buttons by the names Xcode gives them. */
const BODY_BUTTONS: Readonly<Record<string, string>> = { "Volume Up": "볼륨 올리기", "Volume Down": "볼륨 내리기", "Sleep/Wake": "잠금" };
const FOLDS = [
  { degrees: 0, label: "접기", icon: ACTION_ICONS.foldedDevice },
  { degrees: 130, label: "반쯤 접기", icon: ACTION_ICONS.halfFoldedDevice },
  { degrees: 180, label: "펼치기", icon: ACTION_ICONS.openDevice },
];

/** A fold or a turn is over by then, the app's own turning included. */
const MOVE_MS = 3000;
/** About as long as iOS turns the app inside. */
const TURN_TRANSITION = ["transform", "width"].map((property) => `${property} 350ms ease-in-out`).join(", ");
/** Bridges the gap between two readings of the hinge. */
const HINGE_TRANSITION = "transform 90ms linear";

const BUTTON = "pointer-events-auto rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-50";

/** Half of a folding body whose panel is not the one shown. */
function DarkHalf({ image, style }: { image: string; style: React.CSSProperties }) {
  return <img data-testid="simulator-dark-half" src={image} alt="" draggable={false} className="pointer-events-none absolute max-w-none select-none" style={style} />;
}

/** A booted simulator's live screen; a press on it is a touch in the simulator. */
export function SimulatorScreen({ udid, name, interactive, onFreeze, onScreenshot, onRecorded }: SimulatorScreenProps) {
  const { data: simulators, refetch } = useSimulators();
  const boot = useBootSimulator();
  /** Opens the screen anew: the browser does not reopen a stream that ended, nor the app a surface that went away. */
  const [attempt, setAttempt] = useState(0);
  const booted = simulators?.find((entry) => entry.udid === udid)?.booted;
  const live = booted === true && !boot.isPending;
  /** Which fold or turn made from here is under way, counted. */
  const [moves, setMoves] = useState({ made: 0, over: 0 });
  useEffect(() => {
    const timer = setTimeout(() => setMoves((current) => ({ ...current, over: moves.made })), MOVE_MS);
    return () => clearTimeout(timer);
  }, [moves.made]);
  const shape = useScreenShape(udid, { enabled: live, moving: moves.made > moves.over });
  const folds = shape?.hinge !== undefined;
  const bezel = useBezel(udid, shape);
  // Both bodies are at hand before a fold swaps them.
  const innerBezel = useBezel(udid, folds ? INNER_PANEL : null);
  const coverBezel = useBezel(udid, folds ? COVER_PANEL : null);
  const [pose, setPose] = useState<DevicePose | null>(null);
  if (shape) {
    const next = nextPose(pose, shape);
    if (next.panel !== pose?.panel || !Object.is(next.angle, pose.angle)) setPose(next);
  }
  const rotation = shape?.rotation ?? 0;
  const native = desktopBridge()?.simulatorScreen;
  const { mutate: startBoot } = boot;
  // Runs only when it goes off or is first seen off, so a boot that failed is not tried over and over.
  useEffect(() => {
    if (booted === false) startBoot(udid);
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
  const [savingRecording, setSavingRecording] = useState(false);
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

  const sideways = rotation === 90 || rotation === 270;
  const placeOf = (event: React.MouseEvent<HTMLElement>) => {
    // The tilted half has no box of its own to go by.
    const box = (canvasRef.current ?? imageRef.current ?? event.currentTarget).getBoundingClientRect();
    return { x: ratio(event.clientX, box.left, box.width), y: ratio(event.clientY, box.top, box.height) };
  };
  const rawPlaceOf = (event: React.MouseEvent<HTMLElement>) => unfolded(rawPoint(rotation, placeOf(event)), tilt, opening.height / opening.width);
  const touch = (type: SimulatorTouch["type"], event: React.PointerEvent<HTMLElement>) => {
    const at = placeOf(event);
    if (type === "begin") edgeRef.current = homeEdge(rotation, at.y);
    send({ type, ...rawPlaceOf(event), edge: edgeRef.current });
  };
  const onWheel = (event: React.WheelEvent<HTMLElement>) => {
    // Those zoom the canvas.
    if (!interactive || event.ctrlKey || event.metaKey) return;
    const box = event.currentTarget.getBoundingClientRect();
    scroll({ ...rawPlaceOf(event), ...rawDelta(rotation, { dx: event.deltaX / box.width, dy: event.deltaY / box.height }) });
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
  // The largest that fits; a device on its side fits with its sides swapped.
  const fittedWidth = sideways ? `min(100cqh, ${100 * aspect}cqw)` : `min(100cqw, ${100 * aspect}cqh)`;
  const hinge = shape?.hinge ?? 180;
  const inner = folds && isInnerPanel(shape);
  /** How far the closing half of the inner panel leans in, and how far the cover swings out; past upright, neither is seen. */
  const tilt = inner ? Math.min(90, Math.round(180 - hinge)) : 0;
  const swing = folds && !inner ? Math.min(90, Math.round(hinge)) : 0;
  // Both panels are seen from as far, in widths of the inner one, which is as wide as the cover is high.
  const view = `perspective(calc(${fittedWidth} * ${inner ? VIEW_DISTANCE : VIEW_DISTANCE / aspect}))`;
  const hingeMotion = pose?.jump ? undefined : HINGE_TRANSITION;
  const outline = bezel?.mask ? `url("${bezel.mask}")` : undefined;
  const boxOf = (box: { x: number; y: number; width: number; height: number }) => ({
    left: share(box.x, deviceWidth),
    top: share(box.y, deviceHeight),
    width: share(box.width, deviceWidth),
    height: share(box.height, deviceHeight),
  });
  const screen = {
    onPointerDown: onDown,
    onPointerMove: onMove,
    onPointerUp: onUp,
    onPointerCancel: onUp,
    onWheel,
    "data-scroll": interactive ? "" : undefined,
    style: {
      ...boxOf(opening),
      maskImage: outline,
      maskSize: "100% 100%",
    },
    className: `absolute select-none ${bezel ? "" : "rounded-[10px]"}`,
  };

  const move = (work: Promise<void>) => {
    setMoves((current) => ({ ...current, made: current.made + 1 }));
    run(work);
  };
  /** The inner body around the cover's hinge line. */
  const innerBody = { top: "50%", left: 0, width: share(deviceHeight, deviceWidth), transform: "translate(-50%, -50%) rotate(90deg)" };

  const run = (work: Promise<void>) => {
    setError(null);
    work.catch(fail);
  };
  const withPicture = (take: typeof onFreeze) => {
    const shown = canvasRef.current ?? imageRef.current;
    if (shown) run(take(shown, rotation));
  };
  const finishRecording = async () => {
    setSavingRecording(true);
    try {
      onRecorded(await stopRecording(udid));
    } finally {
      setSavingRecording(false);
    }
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
            width: fittedWidth,
            transform: `translate(-50%, -50%) rotate(${pose?.angle ?? rotation}deg)`,
            transition: pose?.jump === false ? TURN_TRANSITION : undefined,
          }}
        >
          {/* Keeps the hinge line in place while the halves close, so the closed device ends up in the middle. */}
          <div
            className="absolute inset-0"
            style={{ transform: inner ? `translateY(${(25 * (180 - hinge)) / 180}%)` : `translateX(${folds ? (50 * hinge) / 180 : 0}%)`, transition: hingeMotion }}
          >
            {/* The half that lies behind the cover, and the other one once the hinge is past upright. */}
            {swing > 0 && innerBezel && <DarkHalf image={innerBezel.image} style={{ ...innerBody, clipPath: "inset(0 0 50% 0)" }} />}
            {swing === 90 && innerBezel && (
              <DarkHalf image={innerBezel.image} style={{ ...innerBody, clipPath: "inset(50% 0 0 0)", transform: `${innerBody.transform} ${view} rotateX(${Math.round(180 - hinge)}deg)`, transition: hingeMotion }} />
            )}
            <div
              className="absolute inset-0"
              style={{
                clipPath: tilt > 0 ? "inset(0 0 50% 0)" : undefined,
                transformOrigin: "left",
                transform: swing > 0 ? `${view} rotateY(${-swing}deg)` : undefined,
                transition: hingeMotion,
              }}
            >
              {bezel && <img src={bezel.image} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full max-w-none select-none" />}
              {native ? (
                <canvas key={attempt} ref={canvasRef} data-simulator={udid} role="img" aria-label={`${name} 화면`} {...screen} />
              ) : (
                <img key={attempt} ref={imageRef} src={screenUrl(udid, attempt)} alt={`${name} 화면`} draggable={false} onError={() => setError("화면을 불러오지 못했어요")} {...screen} />
              )}
              {interactive &&
                bezel?.buttons.map((button) => (
                  <button
                    key={button.name}
                    type="button"
                    data-sketch-ui
                    aria-label={BODY_BUTTONS[button.name] ?? button.name}
                    title={BODY_BUTTONS[button.name] ?? button.name}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => run(pressButton(udid, { page: button.page, usage: button.usage }))}
                    className="absolute rounded-[4px] hover:bg-focus/40 active:bg-focus"
                    style={boxOf(button)}
                  />
                ))}
            </div>
            {inner && (
              <div
                data-testid="simulator-flap"
                className="absolute inset-0"
                style={{
                  // Stays mounted: a canvas gets a picture only when the screen changes.
                  visibility: tilt > 0 ? undefined : "hidden",
                  clipPath: "inset(50% 0 0 0)",
                  transform: `${view} rotateX(${tilt}deg)`,
                  transition: hingeMotion,
                }}
              >
                {bezel && <img src={bezel.image} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full max-w-none select-none" />}
                {native ? <canvas key={attempt} data-simulator={udid} {...screen} /> : <img key={attempt} src={screenUrl(udid, attempt)} alt="" draggable={false} {...screen} />}
              </div>
            )}
            {tilt === 90 && coverBezel && (
              <DarkHalf
                image={coverBezel.image}
                style={{
                  top: "50%",
                  left: "50%",
                  width: share(coverBezel.width, coverBezel.height),
                  transformOrigin: "left",
                  transform: `translateY(-50%) rotate(-90deg) ${view} rotateY(${-Math.round(hinge)}deg)`,
                  transition: hingeMotion,
                }}
              />
            )}
          </div>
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
      <div className="relative z-10 flex shrink-0 flex-wrap justify-center gap-1.5">
        <Toolbar>
          <ToolButton label="홈 화면" icon={ACTION_ICONS.home} onClick={() => run(pressButton(udid, { key: "home" }))} />
          <ToolButton label="앱 전환" icon={ACTION_ICONS.appSwitcher} onClick={() => run(pressButton(udid, { key: "app_switcher" }))} />
          <ToolButton label="화면 캡처" icon={ACTION_ICONS.screenshot} onClick={() => withPicture(onScreenshot)} />
          {shape?.recordingSince === undefined ? (
            <ToolButton label="녹화" icon={ACTION_ICONS.record} disabled={savingRecording} onClick={() => run(startRecording(udid))} />
          ) : (
            <>
              <ToolButton label="녹화 끝내기" icon={ACTION_ICONS.stopRecording} disabled={savingRecording} onClick={() => run(finishRecording())} />
              <RecordingTime since={shape.recordingSince} />
            </>
          )}
          <ToolButton label="화면 멈추고 코멘트 달기" icon={ACTION_ICONS.freezeToComment} onClick={() => withPicture(onFreeze)} />
        </Toolbar>
        <Toolbar>
          <ToolButton label="돌리기" icon={ACTION_ICONS.turnDevice} onClick={() => move(turnDevice(udid))} />
          {shape?.hinge !== undefined &&
            FOLDS.map(({ degrees, label, icon }) => (
              <ToolButton key={degrees} label={label} icon={icon} pressed={nearestFold(shape.hinge ?? 0) === degrees} onClick={() => move(foldSimulator(udid, degrees))} />
            ))}
          <ToolButton label="DeviceHub에서 열기" icon={ACTION_ICONS.deviceHub} onClick={() => run(openDeviceHub())} />
        </Toolbar>
      </div>
    </div>
  );
}
