import { useState } from "react";
import { commentMessage, withScreenTask } from "@/common/sketch/screenComments";
import type { ScreenComment } from "@/common/sketch/types";
import { postAction } from "@/client/shared/api/actions";
import { cropComment } from "../model/cropComment";

interface SendCommentsProps {
  device: string;
  comments: readonly ScreenComment[];
  /** The session the arrow joins; null without one that can take a message. */
  receiver: string | null;
  /** The work the arrow handed over, sent along; null without any. */
  task: string | null;
  onSent: (sent: readonly ScreenComment[]) => void;
}

/** Sends every unsent comment of a screen to the joined session as one message. */
export function SendComments({ device, comments, receiver, task, onSent }: SendCommentsProps) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsent = comments.filter((comment) => !comment.sent);
  if (unsent.length === 0) return null;

  const send = async (terminalHandle: string) => {
    setSending(true);
    setError(null);
    try {
      const entries = await Promise.all(unsent.map(async (comment) => ({ comment, crop: await cropComment(comment) })));
      await postAction({ type: "send-prompt", terminalHandle, text: withScreenTask(task, commentMessage(device, entries)) });
      onSent(unsent);
    } catch (failure) {
      console.warn("[screen-feedback] send failed", terminalHandle, failure);
      setError(`보내지 못했어요: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <div data-sketch-ui className="flex flex-col items-start gap-1 text-[12px] text-muted">
      <button
        type="button"
        disabled={sending || receiver === null}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => {
          if (receiver !== null) void send(receiver);
        }}
        className="rounded-[6px] bg-fg px-2 py-1 font-semibold text-bg disabled:opacity-50"
      >
        코멘트 {unsent.length}개 보내기
      </button>
      {receiver === null && <span>화살표로 세션을 이어 주세요</span>}
      {error && <span className="text-accent">{error}</span>}
    </div>
  );
}
