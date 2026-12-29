import { useEffect, useRef } from "react";
import type { ScreenRotation } from "@/common/simulator/rotation";
import type { ScreenShape } from "@/common/simulator/types";
import { androidBody, type Box, type Face, FOLD_MS, isCover } from "../model/androidBody";
import type { AndroidPainter, PaintTarget } from "../model/androidPainter";
import { BodyButton } from "./BodyButton";

/** What a press or the wheel on a part of the screen does, told which part of the picture that part shows. */
export interface ScreenInput {
  onDown: (event: React.PointerEvent<HTMLElement>, picture: Box) => void;
  onMove: (event: React.PointerEvent<HTMLElement>, picture: Box) => void;
  onUp: (event: React.PointerEvent<HTMLElement>, picture: Box) => void;
  onWheel: (event: React.WheelEvent<HTMLElement>, picture: Box) => void;
}

interface AndroidBodyProps {
  name: string;
  shape: ScreenShape;
  painter: AndroidPainter;
  interactive: boolean;
  input: ScreenInput;
  onButton: (button: { page: number; usage: number }) => void;
}

const TURN_MS = 350;
const FOLD_TRANSITION = `transform ${FOLD_MS}ms ease-in-out`;
/** The share of the card the open body takes; a half that folds comes nearer and looks larger. */
const ROOM = { flat: 96, folding: 86 };
/** From how far the fold is seen, in widths of the body. */
const DISTANCE = 4;
const ROUND = 0.045;

const share = (part: number) => `${part * 100}%`;
const placed = ({ x, y, width, height }: Box) => ({ left: share(x), top: share(y), width: share(width), height: share(height) });

/** Which sides of a part are sides of the whole body, and not the hinge. */
const outerSides = ({ x, y, width, height }: Box) => ({ top: y === 0, right: x + width === 1, bottom: y + height === 1, left: x === 0 });

function edges(box: Box): string {
  const { top, right, bottom, left } = outerSides(box);
  return [top, right, bottom, left].map((outer) => (outer ? "1px" : "0")).join(" ");
}

function corners(box: Box, radius: string): string {
  const { top, right, bottom, left } = outerSides(box);
  return [left && top, right && top, right && bottom, left && bottom].map((outer) => (outer ? radius : "0")).join(" ");
}

interface PartProps {
  id: string;
  face: Face;
  radius: string;
  interactive: boolean;
  input: ScreenInput;
  canvasRef: React.Ref<HTMLCanvasElement>;
}

/** One flat part: the body's rim, and the screen in it. */
function Part({ id, face, radius, interactive, input, canvasRef }: PartProps) {
  const { picture } = face;
  return (
    <div className="absolute inset-0 border-solid border-device-edge bg-device" style={{ borderWidth: edges(face.box), borderRadius: corners(face.box, radius) }}>
      <div
        data-testid={id}
        data-scroll={interactive ? "" : undefined}
        className="pointer-events-auto absolute touch-none overflow-hidden bg-term-black"
        style={{ ...placed(face.screen), borderRadius: corners(face.box, `calc(${radius} * 0.7)`) }}
        onPointerDown={(event) => input.onDown(event, picture)}
        onPointerMove={(event) => input.onMove(event, picture)}
        onPointerUp={(event) => input.onUp(event, picture)}
        onPointerCancel={(event) => input.onUp(event, picture)}
        onWheel={(event) => input.onWheel(event, picture)}
      >
        <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 size-full" />
      </div>
    </div>
  );
}

/** The way back to how it stood before a turn, the short way round. */
const turnedBack = (before: ScreenRotation, now: ScreenRotation) => {
  const step = (now - before + 360) % 360;
  return step === 270 ? -90 : step;
};

/** An Android device drawn around its screen; one that folds opens and closes like a book. */
export function AndroidBody({ name, shape, painter, interactive, input, onButton }: AndroidBodyProps) {
  const deviceRef = useRef<HTMLDivElement>(null);
  const stillRef = useRef<HTMLCanvasElement>(null);
  const flapRef = useRef<HTMLCanvasElement>(null);
  const coverRef = useRef<HTMLCanvasElement>(null);
  const turned = shape.turned ?? 0;
  const lastTurned = useRef(turned);
  const { aspect, still, fold, buttons } = androidBody(shape);

  useEffect(() => {
    const body = androidBody(shape);
    const target = (canvas: HTMLCanvasElement | null, face: Face | undefined): PaintTarget[] => (canvas && face ? [{ canvas, picture: face.picture }] : []);
    const inner = [...target(stillRef.current, body.still), ...target(flapRef.current, body.fold?.flap)];
    painter.show(shape, isCover(shape, shape) ? target(coverRef.current, body.fold?.cover) : inner);
  }, [painter, shape]);

  useEffect(() => {
    const from = turnedBack(lastTurned.current, turned);
    lastTurned.current = turned;
    if (from !== 0) deviceRef.current?.animate?.([{ transform: `rotate(${from}deg)` }, { transform: "rotate(0deg)" }], { duration: TURN_MS, easing: "ease-in-out" });
  }, [turned]);

  const room = fold ? ROOM.folding : ROOM.flat;
  const width = `min(${room}cqw, ${room * aspect}cqh)`;
  const radius = `calc(${width} * ${ROUND / Math.max(1, aspect)})`;
  const part = { radius, interactive, input };
  return (
    <div role="img" aria-label={`${name} 화면`} className="absolute inset-0 grid place-items-center select-none">
      <div ref={deviceRef} style={{ width, aspectRatio: aspect, perspective: `calc(${width} * ${DISTANCE})` }}>
        {/* A turn lays the halves out anew; without a new element the fold would play from the old layout. It takes no presses: the still half lies behind its plane. */}
        <div key={turned} className="pointer-events-none relative size-full [transform-style:preserve-3d]" style={{ transform: fold?.shift, transition: FOLD_TRANSITION }}>
          {buttons.map(({ name: button, page, usage, x, y, upright }) => (
            <BodyButton
              key={button}
              drawn
              name={button}
              disabled={!interactive}
              onPress={() => onButton({ page, usage })}
              style={{ left: share(x), top: share(y), width: upright ? "1.6%" : "7%", height: upright ? "7%" : "1.6%", transform: "translate(-50%, -50%) translateZ(-2px)" }}
            />
          ))}
          {/* Just behind the closed half, which would else lie in the same plane. */}
          <div className="absolute" style={{ ...placed(still.box), transform: fold ? "translateZ(-1px)" : undefined }}>
            <Part id="android-still" face={still} canvasRef={stillRef} {...part} />
          </div>
          {fold && (
            <div
              data-testid="android-fold"
              className="absolute [transform-style:preserve-3d]"
              style={{ ...placed(fold.flap.box), transformOrigin: fold.origin, transform: fold.turn, transition: FOLD_TRANSITION }}
            >
              <div className="absolute inset-0 backface-hidden">
                <Part id="android-flap" face={fold.flap} canvasRef={flapRef} {...part} />
              </div>
              <div className="absolute inset-0 backface-hidden" style={{ transform: fold.back }}>
                <Part id="android-cover" face={fold.cover} canvasRef={coverRef} {...part} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
