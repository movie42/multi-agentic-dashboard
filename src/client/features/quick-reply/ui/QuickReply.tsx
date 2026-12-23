"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { requestTerminal } from "@/client/entities/runner";
import { postAction } from "@/client/shared/api/actions";
import { toastError } from "@/client/shared/model/toastStore";
import { AttachButton } from "@/client/shared/ui/AttachmentControls";
import { PromptEditor } from "@/client/shared/ui/PromptEditor";
import { useAttachments, type DraftCursor } from "@/client/shared/lib/useAttachments";
import { appendDraft, useDraft } from "@/client/shared/lib/useDraft";
import { isResumePicker, opensTerminalDialog } from "../lib/terminalDialog";
import { useVoice } from "@/client/shared/lib/useVoice";
import { ResumePicker } from "./ResumePicker";
import { VoiceButton } from "@/client/shared/ui/VoiceButton";

type SendResult = { kind: "idle"; id: number } | { kind: "sent"; id: number } | { kind: "error"; id: number; message: string };
type SendStatus = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string };

interface QuickReplyProps {
  terminalHandle: string;
  working: boolean;
  autoFocus?: boolean;
  /** Folder of the session; enables the in-chat `/resume` picker. */
  cwd?: string;
  /** Conversation shown now, left out of the `/resume` picker. */
  currentSessionId?: string | null;
}

export function QuickReply({ terminalHandle, working, autoFocus = false, cwd, currentSessionId = null }: QuickReplyProps) {
  const [picking, setPicking] = useState(false);
  const draftKey = `quick-reply-draft:${terminalHandle}`;
  const [text, setText] = useDraft(draftKey);
  const [dismissedId, setDismissedId] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [interrupting, setInterrupting] = useState(false);
  const cursorRef = useRef<DraftCursor | null>(null);
  const attachments = useAttachments("quick-reply", { text, setText, cursorRef });

  const [result, dispatch, sending] = useActionState(async (previous: SendResult, message: string): Promise<SendResult> => {
    const id = previous.id + 1;
    try {
      await postAction({ type: "send-prompt", terminalHandle, text: message });
      setText("");
      attachments.clear();
      if (opensTerminalDialog(message)) requestTerminal(terminalHandle);
      return { kind: "sent", id };
    } catch (error) {
      toastError("quick-reply", error);
      return { kind: "error", id, message: error instanceof Error ? error.message : String(error) };
    }
  }, { kind: "idle", id: 0 });

  const status: SendStatus = sending || stopping ? { kind: "sending" } : result.id === dismissedId ? { kind: "idle" } : result;
  const canSend = text.trim().length > 0 && !attachments.uploading && !sending;
  const dismiss = () => setDismissedId(result.id);
  const voice = useVoice(terminalHandle, (transcript) => {
    setText(text.trim() ? `${text.trimEnd()} ${transcript}` : transcript);
    if (!sending) dismiss();
  }, (transcript) => appendDraft(draftKey, transcript));

  const addFiles = (files: File[]) => {
    if (!sending) dismiss();
    attachments.addFiles(files);
  };

  const sendWithVoice = async () => {
    if (voice.pending || stopping || sending || attachments.uploading) return;
    setStopping(true);
    const transcript = await voice.stop();
    setStopping(false);
    if (transcript === null) return;
    const body = [text.trim(), transcript].filter(Boolean).join(" ");
    if (!body) return;
    setText(body);
    startTransition(() => dispatch(attachments.compose(body)));
  };

  const send = () => {
    if (voice.recording) {
      void sendWithVoice();
      return;
    }
    if (!canSend) return;
    if (cwd && isResumePicker(text) && !attachments.hasReady) {
      setPicking(true);
      return;
    }
    const message = attachments.compose(text);
    startTransition(() => dispatch(message));
  };

  const interrupt = async () => {
    if (interrupting) return;
    setInterrupting(true);
    try {
      await postAction({ type: "interrupt-session", terminalHandle });
    } catch (error) {
      toastError("quick-reply", error);
    } finally {
      setInterrupting(false);
    }
  };

  const onEscape = () => {
    if (!working) return false;
    void interrupt();
    return true;
  };

  const onChange = (next: string) => {
    setText(next);
    if (!sending) dismiss();
  };

  const placeholder = attachments.dragging
    ? "여기에 놓으면 파일이 붙어요"
    : working
      ? "작업 중이에요 · 보내면 다음 차례로 줄 서요 · Esc 멈추기"
      : "빠른 답장 · Enter 보내기, Shift+Enter 줄바꿈";

  const resume = (sessionId: string) => {
    setPicking(false);
    startTransition(() => dispatch(`/resume ${sessionId}`));
  };

  return (
    <div className="flex flex-col gap-1">
      {picking && cwd && (
        <ResumePicker cwd={cwd} currentSessionId={currentSessionId} onPick={resume} onClose={() => setPicking(false)} />
      )}
      <div
        {...attachments.dropzone}
        className={`flex flex-col gap-2 rounded-[10px] bg-bg px-3 py-2 ${
          attachments.dragging
            ? "bg-tint shadow-[inset_0_0_0_1.5px_var(--st-now)]"
            : "shadow-[inset_0_0_0_1px_var(--hair)] focus-within:shadow-[inset_0_0_0_1.5px_var(--faint)]"
        }`}
      >
        {voice.recording && (
          <div className="flex max-h-40 flex-col-reverse overflow-y-auto">
            <p aria-live="polite" className="text-[13px] leading-relaxed whitespace-pre-wrap text-muted">
              {voice.transcript || "듣고 있어요…"}
            </p>
          </div>
        )}
        <div className="flex items-end gap-2">
          <AttachButton onFiles={addFiles} />
          <VoiceButton
            recording={voice.recording}
            pending={voice.pending}
            disabled={sending}
            onToggle={voice.toggle}
          />
          <PromptEditor
            value={text}
            attachments={attachments.list}
            placeholder={placeholder}
            onChange={onChange}
            onSubmit={send}
            onEscape={onEscape}
            onRemove={attachments.remove}
            onFiles={addFiles}
            autoFocus={autoFocus}
            cursorRef={cursorRef}
            contentAttributes={{ "data-quick-reply": "" }}
            className="min-h-6 self-center"
          />
          {working && (
            <button
              type="button"
              data-interrupt
              onClick={() => void interrupt()}
              disabled={interrupting}
              title="지금 하던 작업을 멈춰요 (터미널의 Esc와 같아요)"
              className="shrink-0 rounded-full px-3 py-1 text-[12px] leading-5 font-semibold text-accent shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint-2 disabled:opacity-30"
            >
              {interrupting ? "멈추는 중" : "멈추기"}
            </button>
          )}
          <button
            type="button"
            onClick={send}
            disabled={voice.recording ? voice.pending || stopping || sending || attachments.uploading : !canSend}
            className="shrink-0 rounded-full bg-fg px-3 py-1 text-[12px] leading-5 font-semibold text-bg hover:opacity-85 disabled:opacity-30"
          >
            {status.kind === "sending" ? "보내는 중" : attachments.uploading ? "올리는 중" : "보내기"}
          </button>
        </div>
      </div>
      {attachments.rejected && <p className="text-[12px] text-accent">20MB를 넘는 파일은 붙일 수 없어요</p>}
      {status.kind === "sent" && <p className="text-[12px] text-muted">보냈어요. 상태가 곧 바뀌어요.</p>}
      {status.kind === "error" && <p className="text-[12px] text-accent">못 보냈어요: {status.message}</p>}
    </div>
  );
}
