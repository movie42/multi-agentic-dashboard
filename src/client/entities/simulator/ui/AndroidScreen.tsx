import { useEffect, useState } from "react";
import type { SimulatorTouch } from "@/common/simulator/types";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { ToolButton } from "@/client/shared/ui/ToolButton";
import { pressButton, screenUrl, scrollScreen, sendTouches, useScreenShape } from "../api/simulators";
import type { Box } from "../model/androidBody";
import { createAndroidPainter } from "../model/androidPainter";
import { playAndroidVideo } from "../model/androidVideo";
import { createScrollSender } from "../model/scrollSender";
import { createTouchSender } from "../model/touchSender";
import { useDeviceMoves } from "../model/useDeviceMoves";
import { useDevicePower } from "../model/useDevicePower";
import { AndroidBody, type ScreenInput } from "./AndroidBody";
import { BUTTON, DeviceOff } from "./DeviceOff";
import { DeviceToolbar } from "./DeviceToolbar";
import type { SimulatorScreenProps } from "./SimulatorScreen";

const clamped = (value: number) => Math.min(1, Math.max(0, value));

/** The place on the whole picture. The offset is told in the part's own plane, however far it is folded. */
function placeOf({ currentTarget, nativeEvent }: React.MouseEvent<HTMLElement>, picture: Box) {
  return {
    x: clamped(picture.x + (nativeEvent.offsetX / currentTarget.clientWidth) * picture.width),
    y: clamped(picture.y + (nativeEvent.offsetY / currentTarget.clientHeight) * picture.height),
  };
}

/** A running Android emulator's live screen; a press on it is a touch in the emulator. */
export function AndroidScreen({ udid, name, interactive, onFreeze, onScreenshot, onRecorded }: SimulatorScreenProps) {
  const power = useDevicePower(udid);
  const { live, shutDown, refetch } = power;
  const moves = useDeviceMoves();
  const shape = useScreenShape(udid, { enabled: live, moving: moves.moving });
  const [painter] = useState(createAndroidPainter);
  const [attempt, setAttempt] = useState(0);
  const [video, setVideo] = useState<"opening" | "shown" | "ended">("opening");
  const [error, setError] = useState<string | null>(null);
  const fail = (failure: unknown) => {
    console.warn("[android]", failure);
    setError(failure instanceof Error ? failure.message : String(failure));
  };
  useEffect(() => {
    if (!live) return;
    const { stop } = playAndroidVideo(screenUrl(udid, attempt), {
      picture: (picture) => {
        painter.draw(picture);
        setVideo("shown");
      },
      end: (failure) => {
        console.warn("[android] screen ended", udid, failure);
        setVideo("ended");
        if (failure) setError(failure.message);
      },
    });
    return () => {
      stop();
      setVideo("opening");
    };
  }, [live, udid, attempt, painter]);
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

  if (!live) return <DeviceOff kind="에뮬레이터" udid={udid} power={power} />;

  const touch = (type: SimulatorTouch["type"], event: React.PointerEvent<HTMLElement>, picture: Box) => send({ type, ...placeOf(event, picture) });
  const input: ScreenInput = {
    onDown: (event, picture) => {
      if (!interactive || event.button !== 0) return;
      event.stopPropagation();
      if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.touching = "";
      setError(null);
      touch("begin", event, picture);
    },
    onMove: (event, picture) => {
      if (event.currentTarget.dataset.touching === undefined) return;
      event.stopPropagation();
      touch("move", event, picture);
    },
    onUp: (event, picture) => {
      if (event.currentTarget.dataset.touching === undefined) return;
      event.stopPropagation();
      delete event.currentTarget.dataset.touching;
      touch("end", event, picture);
    },
    onWheel: (event, picture) => {
      // Those zoom the canvas.
      if (!interactive || event.ctrlKey || event.metaKey) return;
      const box = event.currentTarget.getBoundingClientRect();
      scroll({ ...placeOf(event, picture), dx: (event.deltaX / box.width) * picture.width, dy: (event.deltaY / box.height) * picture.height });
    },
  };
  const run = (work: Promise<void>) => {
    setError(null);
    work.catch(fail);
  };
  const move = (work: Promise<void>) => {
    moves.start();
    run(work);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5">
      <div className="relative min-h-0 flex-1 overflow-hidden [container-type:size]">
        {shape && <AndroidBody name={name} shape={shape} painter={painter} interactive={interactive} input={input} onButton={(button) => run(pressButton(udid, button))} />}
        {video !== "shown" && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div data-sketch-ui className="flex flex-col items-center gap-2 rounded-[10px] bg-bg px-3 py-2 text-[13px] text-muted">
              <p>{video === "ended" ? "화면이 끊겼어요" : "화면을 여는 중이에요"}</p>
              {video === "ended" && (
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => {
                    setError(null);
                    setAttempt((current) => current + 1);
                  }}
                  className={`${BUTTON} bg-fg text-bg`}
                >
                  다시 연결
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {error && <p className="text-[12px] text-accent">{error}</p>}
      <DeviceToolbar
        udid={udid}
        shape={shape}
        first={<ToolButton label="뒤로" icon={ACTION_ICONS.back} onClick={() => run(pressButton(udid, { key: "back" }))} />}
        powerLabel="에뮬레이터 끄기"
        run={run}
        move={move}
        onScreenshot={() => run(onScreenshot(painter.whole, 0))}
        onFreeze={() => run(onFreeze(painter.whole, 0))}
        onRecorded={onRecorded}
        onPowerOff={() => shutDown.mutateAsync(udid)}
      />
    </div>
  );
}
