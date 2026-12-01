"use client";

import { useQuery } from "@tanstack/react-query";
import { chatQueryOptions } from "@/client/entities/session";
import { waitingCardIds } from "../model/waitingAsk";

interface AskWaitingNoticeProps {
  sessionId: string | null;
  /** What the session's held request asks the person for, if it holds one. */
  asking: "question" | "tool" | null;
  onJump: () => void;
}

/** Sits by the answer box of a live session while something in the card waits for the person, and takes them to it. */
export function AskWaitingNotice({ sessionId, asking, onJump }: AskWaitingNoticeProps) {
  const chat = useQuery({ ...chatQueryOptions(sessionId ?? ""), enabled: sessionId !== null });
  const cardWaits = chat.data !== undefined && waitingCardIds(chat.data).size > 0;
  if (!asking && !cardWaits) return null;
  return (
    <button
      type="button"
      data-ask-waiting-notice
      onClick={onJump}
      className="flex items-center gap-1.5 self-start rounded-full bg-ask/15 px-3 py-1 text-[12px] leading-none font-semibold text-ask hover:bg-ask/25"
    >
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-current" />
      {asking === "tool" && !cardWaits ? "허락을 기다리는 요청이 있어요" : "답을 기다리는 질문이 있어요"}
      <span aria-hidden>↑</span>
    </button>
  );
}
