"use client";

import { useState } from "react";
import { isAsking, type AskThread } from "@/common/bots/ask";
import type { ThreadFocus } from "./ThreadLead";

const ROW = "flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left text-[14px] hover:bg-tint-2";
const STAMP = "shrink-0 text-[12px] text-muted tabular-nums";

function stamp(at: number): string {
  return new Date(at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

interface AskIndexProps {
  threads: readonly AskThread[];
  /** Goes to the message a side question was asked about. */
  onPick: (focus: ThreadFocus) => void;
}

/**
 * Every side question (꼬리질문) asked on the chat, newest first; picking one goes to the message it hangs under.
 * The list opens under the nearest positioned row it sits in, right-aligned and no wider than that row.
 */
export function AskIndex({ threads, onPick }: AskIndexProps) {
  const [open, setOpen] = useState(false);
  if (threads.length === 0) return null;
  const newest = [...threads].sort((a, b) => b.createdAt - a.createdAt);

  return (
    <div className="shrink-0" onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => event.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="rounded-full bg-prompt px-2.5 py-1 text-[12px] leading-none font-semibold whitespace-nowrap text-prompt-ink hover:opacity-85"
      >
        {`꼬리질문 ${threads.length}`}
      </button>
      {open && (
        <ul
          aria-label="꼬리질문 목록"
          className="absolute top-full right-0 z-30 mt-1.5 flex max-h-[60vh] w-[min(32rem,100%)] flex-col gap-0.5 overflow-y-auto rounded-[12px] bg-bg p-1.5 shadow-[0_16px_40px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]"
        >
          {newest.map((thread) => (
            <li key={thread.id}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onPick({ segmentId: thread.segmentId, messageId: thread.messageId });
                }}
                className={ROW}
              >
                <span className={STAMP}>{stamp(thread.createdAt)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {thread.turns[0]?.question ?? thread.quote}
                  {thread.turns.length > 1 && <span className="text-muted">{` · 이어서 ${thread.turns.length - 1}`}</span>}
                  {isAsking(thread) && <span className="text-now"> · 답 기다리는 중</span>}
                  {thread.sentAt !== null && <span className="text-muted"> · 본 대화로 보냄</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
