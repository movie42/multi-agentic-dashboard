import { markSent, saveComment } from "@/common/sketch/screenComments";
import { SKETCH_CAPTURE_LIMIT } from "@/common/sketch/schema";
import type { ScreenCapture, SketchSimulator } from "@/common/sketch/types";
import { isAndroidId } from "@/common/simulator/types";
import { AndroidScreen, SimulatorScreen, useSimulators } from "@/client/entities/simulator";
import { Captures, captureScreen, CommentPins, SendComments } from "@/client/features/screen-feedback";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { Toolbar, ToolButton } from "@/client/shared/ui/ToolButton";

interface SimulatorItemProps {
  item: SketchSimulator;
  /** Presses on the screen go to the simulator; false while they belong to the canvas. */
  interactive: boolean;
  /** The session its comments go to; null while no arrow joins one. */
  receiver: string | null;
  onPatch: (change: (item: SketchSimulator) => SketchSimulator) => void;
}

const keep = (event: React.PointerEvent) => event.stopPropagation();

function DevicePicker({ onPick }: { onPick: (device: { udid: string; name: string }) => void }) {
  const { data: simulators, error } = useSimulators();
  if (error) return <p className="p-1 text-[13px] text-accent">시뮬레이터 목록을 불러오지 못했어요</p>;
  if (!simulators) return <p className="p-1 text-[13px] text-muted">시뮬레이터를 찾고 있어요</p>;
  if (simulators.length === 0) return <p className="p-1 text-[13px] text-muted">시뮬레이터가 없어요</p>;
  return (
    <div className="flex h-full flex-col gap-1 overflow-y-auto">
      {simulators.map(({ udid, name, os, booted }) => (
        <button
          key={udid}
          type="button"
          data-sketch-ui
          onPointerDown={keep}
          onClick={() => onPick({ udid, name })}
          className={`flex shrink-0 items-baseline gap-2 rounded-[8px] bg-tint px-3 py-2 text-left text-[13px] font-semibold hover:bg-tint-2 ${booted ? "text-fg" : "text-muted"}`}
        >
          <span className="min-w-0 truncate">{name}</span>{" "}
          <span className="shrink-0 text-[12px] font-normal text-muted">{booted ? os : `${os} · 꺼짐`}</span>
        </button>
      ))}
    </div>
  );
}

/** A live simulator on the canvas: its header moves it, its screen takes touches, and a frozen screen takes comments. */
export function SimulatorItem({ item, interactive, receiver, onPatch }: SimulatorItemProps) {
  const { device, frame, comments = [], captures = [] } = item;
  const keepCapture = (capture: Pick<ScreenCapture, "kind" | "path" | "seconds">) =>
    onPatch((current) => ({
      ...current,
      captures: [...(current.captures ?? []), { ...capture, id: crypto.randomUUID(), at: Date.now(), sent: false }].slice(-SKETCH_CAPTURE_LIMIT),
    }));
  const content = (() => {
    if (!device) return <DevicePicker onPick={(picked) => onPatch((current) => ({ ...current, device: picked }))} />;
    if (frame)
      return (
        <CommentPins
          key={frame.path}
          frame={frame}
          comments={comments}
          interactive={interactive}
          onSave={(comment) => onPatch((current) => ({ ...current, comments: saveComment(current.comments ?? [], comment) }))}
          onRemove={(id) => onPatch((current) => ({ ...current, comments: (current.comments ?? []).filter((comment) => comment.id !== id) }))}
        />
      );
    const LiveScreen = isAndroidId(device.udid) ? AndroidScreen : SimulatorScreen;
    return (
      <LiveScreen
        key={device.udid}
        udid={device.udid}
        name={device.name}
        interactive={interactive}
        onFreeze={async (image, rotation) => {
          const frozen = await captureScreen(image, rotation);
          onPatch((current) => ({ ...current, frame: frozen }));
        }}
        onScreenshot={async (image, rotation) => keepCapture({ kind: "image", path: (await captureScreen(image, rotation)).path })}
        onRecorded={({ path, seconds }) => keepCapture({ kind: "video", path, seconds })}
      />
    );
  })();

  return (
    <foreignObject x={item.x} y={item.y} width={item.w} height={item.h}>
      <div className="flex h-full w-full flex-col gap-2 rounded-[14px] border border-hair bg-bg p-2.5">
        <div className="flex cursor-grab items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg">{device?.name ?? "시뮬레이터 고르기"}</span>
        </div>
        <div className="min-h-0 flex-1">{content}</div>
        {frame && (
          <Toolbar>
            <ToolButton label="실시간 화면으로" icon={ACTION_ICONS.liveScreen} onClick={() => onPatch((current) => ({ ...current, frame: undefined }))} />
          </Toolbar>
        )}
        {!frame && comments.length > 0 && (
          <div data-sketch-ui className="flex flex-wrap gap-1">
            {comments.map((comment, index) => (
              <button
                key={comment.id}
                type="button"
                aria-label={`코멘트 ${index + 1} 보기`}
                title={comment.text}
                onPointerDown={keep}
                onClick={() => onPatch((current) => ({ ...current, frame: comment.frame }))}
                className={`h-6 min-w-6 rounded-full bg-focus px-1.5 text-[12px] font-semibold text-bg ${comment.sent ? "opacity-40" : ""}`}
              >
                {index + 1}
              </button>
            ))}
          </div>
        )}
        {device && (
          <Captures
            device={device.name}
            captures={captures}
            receiver={receiver}
            onSent={(id) => onPatch((current) => ({ ...current, captures: current.captures?.map((capture) => (capture.id === id ? { ...capture, sent: true } : capture)) }))}
            onRemove={(id) => onPatch((current) => ({ ...current, captures: current.captures?.filter((capture) => capture.id !== id) }))}
          />
        )}
        {device && (
          <SendComments
            device={device.name}
            comments={comments}
            receiver={receiver}
            onSent={(sent) => onPatch((current) => ({ ...current, comments: markSent(current.comments ?? [], sent) }))}
          />
        )}
      </div>
    </foreignObject>
  );
}
