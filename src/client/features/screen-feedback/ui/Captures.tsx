import { useState } from "react";
import { captureMessage, clockOf } from "@/common/sketch/captures";
import { withScreenTask } from "@/common/sketch/screenComments";
import type { ScreenCapture } from "@/common/sketch/types";
import { recordingScenes } from "@/client/entities/simulator";
import { attachmentUrl, postAction } from "@/client/shared/api/actions";

interface CapturesProps {
  device: string;
  captures: readonly ScreenCapture[];
  /** The session the arrow joins; null without one that can take a message. */
  receiver: string | null;
  /** The work the arrow handed over, sent along; null without any. */
  task: string | null;
  onSent: (id: string) => void;
  onRemove: (id: string) => void;
}

const BUTTON = "rounded-[6px] px-2 py-1 text-[12px] font-semibold disabled:opacity-50";
const timeOf = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** One capture opened: it plays in place and goes to the joined session with a note. */
function OpenCapture({ device, capture, receiver, task, onSent, onRemove }: Omit<CapturesProps, "captures"> & { capture: ScreenCapture }) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (terminalHandle: string) => {
    setSending(true);
    setError(null);
    try {
      const scenes = capture.kind === "video" ? await recordingScenes(capture.path, capture.seconds ?? 0) : [];
      await postAction({ type: "send-prompt", terminalHandle, text: withScreenTask(task, captureMessage(device, capture, note, scenes)) });
      setNote("");
      onSent(capture.id);
    } catch (failure) {
      console.warn("[screen-feedback] capture not sent", terminalHandle, failure);
      setError(`보내지 못했어요: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 px-1 pb-1.5 text-[12px] text-muted">
      {capture.kind === "video" ? (
        <video src={attachmentUrl(capture.path)} controls preload="metadata" className="max-h-56 w-full rounded-[8px] bg-tint" />
      ) : (
        <img src={attachmentUrl(capture.path)} alt="캡처한 화면" draggable={false} className="max-h-56 w-full rounded-[8px] bg-tint object-contain" />
      )}
      <textarea
        aria-label="같이 보낼 말"
        placeholder="같이 보낼 말"
        rows={2}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => event.stopPropagation()}
        className="w-full resize-none rounded-[8px] border border-hair bg-bg p-2 text-[13px] text-fg select-text"
      />
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={sending || receiver === null}
          onClick={() => {
            if (receiver !== null) void send(receiver);
          }}
          className={`${BUTTON} bg-fg text-bg`}
        >
          {sending ? "보내는 중" : "세션에 보내기"}
        </button>
        <button type="button" onClick={() => onRemove(capture.id)} className={`${BUTTON} text-accent hover:bg-tint`}>
          목록에서 지우기
        </button>
      </div>
      {receiver === null && <span>화살표로 세션을 이어 주세요</span>}
      {error && <span className="text-accent">{error}</span>}
    </div>
  );
}

/** The screenshots and recordings of a screen, newest first. */
export function Captures({ captures, ...rest }: CapturesProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (captures.length === 0) return null;
  return (
    <ul data-sketch-ui onPointerDown={(event) => event.stopPropagation()} className="flex max-h-[45%] shrink-0 flex-col gap-0.5 overflow-y-auto border-t border-hair pt-1.5">
      {captures.toReversed().map((capture) => (
        <li key={capture.id}>
          <button
            type="button"
            aria-expanded={openId === capture.id}
            onClick={() => setOpenId((current) => (current === capture.id ? null : capture.id))}
            className="flex w-full items-baseline gap-2 rounded-[6px] px-2 py-1 text-left text-[12px] hover:bg-tint"
          >
            <span className="font-semibold text-fg">{capture.kind === "video" ? `녹화 ${clockOf(capture.seconds ?? 0)}` : "캡처"}</span>
            <span className="text-muted">{timeOf(capture.at)}</span>
            {capture.sent && <span className="ml-auto text-muted">보냄</span>}
          </button>
          {openId === capture.id && <OpenCapture capture={capture} {...rest} />}
        </li>
      ))}
    </ul>
  );
}
