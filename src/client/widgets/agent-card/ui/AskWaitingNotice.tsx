"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { chatQueryOptions } from "@/client/entities/session";
import { waitingCardIds } from "../model/waitingAsk";

interface AskWaitingNoticeProps {
  sessionId: string | null;
  /** What the session's held request asks the person for, if it holds one. */
  asking: "question" | "tool" | null;
  /** Go to the waiting item at this turn, counted from the top of the card. */
  onJump: (index: number) => void;
}

/**
 * Sits by the answer box of a live session while something in the card waits for the person: how many,
 * and each press goes to the next one, top first. The held request sits at the bottom, so it counts last.
 */
export function AskWaitingNotice({ sessionId, asking, onJump }: AskWaitingNoticeProps) {
  const chat = useQuery({ ...chatQueryOptions(sessionId ?? ""), enabled: sessionId !== null });
  const [jumps, setJumps] = useState(0);
  const cards = chat.data === undefined ? 0 : waitingCardIds(chat.data).size;
  const count = cards + (asking ? 1 : 0);
  if (count === 0) return null;
  const jump = () => {
    onJump(jumps % count);
    setJumps(jumps + 1);
  };
  const at = ((jumps - 1) % count) + 1;
  return (
    <button
      type="button"
      data-ask-waiting-notice
      onClick={jump}
      className="flex items-center gap-1.5 self-start rounded-full bg-ask/15 px-3 py-1 text-[12px] leading-none font-semibold text-ask hover:bg-ask/25"
    >
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-current" />
      {asking === "tool" && cards === 0 ? "허락을 기다리는 요청이 있어요" : `답할 질문 ${count}개`}
      {count > 1 && jumps > 0 && <span className="font-normal tabular-nums">{at}/{count}</span>}
      <span aria-hidden>↑</span>
    </button>
  );
}
