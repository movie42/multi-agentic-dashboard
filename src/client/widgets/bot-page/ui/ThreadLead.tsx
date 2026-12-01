"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { BotSegment } from "@/common/bots/thread";
import type { ActivityStep } from "@/common/sessions/types";
import { StatusLine } from "@/client/shared/ui/StatusLine";
import { pastChatQueryOptions } from "../api/threadQueries";
import { boundaryBetween, type Boundary } from "../model/boundary";

const LOAD_STEP_MS = 300;

interface BoundaryLineProps {
  boundary: Boundary;
}

function BoundaryLine({ boundary }: BoundaryLineProps) {
  if (boundary.kind === "time") return <p className="py-1 text-center text-[11px] text-faint tabular-nums">{boundary.label}</p>;
  return <p className="pt-4 pb-2 text-center text-[12px] font-semibold text-muted">{boundary.label}</p>;
}

/** Draws a finished conversation's rows the way the live chat draws them, with the daemon's messages folded. */
export type RenderSteps = (steps: ActivityStep[]) => React.ReactNode;

interface PastChatProps {
  segmentId: string;
  renderSteps: RenderSteps;
  /** A message to scroll to and mark once the conversation is drawn. */
  focusId?: string | null;
}

/** One finished conversation, read once. */
export function PastChat({ segmentId, renderSteps, focusId = null }: PastChatProps) {
  const chat = useQuery(pastChatQueryOptions(segmentId));
  const boxRef = useRef<HTMLDivElement>(null);
  const drawn = chat.data !== undefined;

  useEffect(() => {
    if (!drawn || !focusId) return;
    const target = [...(boxRef.current?.querySelectorAll<HTMLElement>("[data-step]") ?? [])].find((row) => row.dataset.step === focusId);
    if (!target) return;
    target.scrollIntoView?.({ block: "center" });
    target.setAttribute("data-found", "");
    return () => target.removeAttribute("data-found");
  }, [drawn, focusId]);

  if (chat.error) return <StatusLine error={chat.error} label="지난 대화를 읽지 못했어요" />;
  if (!chat.data) return <p className="py-2 text-[12px] text-muted">불러오는 중…</p>;
  return <div ref={boxRef}>{renderSteps(chat.data)}</div>;
}

/** A message in an earlier conversation to bring into view, picked from a search. */
export interface ThreadFocus {
  segmentId: string;
  messageId: string;
}

interface ThreadLeadProps {
  /** Conversations before the live one, oldest first. */
  past: BotSegment[];
  /** Load at least this many of the latest conversations at once (all of today's while a topic filter is on). */
  minShown?: number;
  focus?: ThreadFocus | null;
  /** When the live conversation started; null while the bot is asleep. */
  liveStartedAt: number | null;
  now: number;
  renderSteps: RenderSteps;
}

/**
 * The earlier conversations of a bot's chat, stacked above the live one so the chat reads as one thread.
 * The latest one shows first; reaching the top loads one more at a time.
 */
export function ThreadLead({ past, minShown = 1, focus = null, liveStartedAt, now, renderSteps }: ThreadLeadProps) {
  const [count, setCount] = useState(1);
  const [atTop, setAtTop] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const focusIndex = focus ? past.findIndex((segment) => segment.id === focus.segmentId) : -1;
  const focusDepth = focusIndex < 0 ? 0 : past.length - focusIndex;
  const shown = past.slice(-Math.max(count, minShown, focusDepth));
  const more = past.length > shown.length;

  useEffect(() => {
    const top = topRef.current;
    if (!top || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setAtTop(entry?.isIntersecting ?? false));
    observer.observe(top);
    return () => observer.disconnect();
  }, [more]);

  useEffect(() => {
    if (!atTop || !more) return;
    const timer = setTimeout(() => setCount((current) => current + 1), LOAD_STEP_MS);
    return () => clearTimeout(timer);
  }, [atTop, more, count]);

  if (past.length === 0) return null;
  const before = past[past.length - shown.length - 1] ?? null;
  const last = shown.at(-1) ?? null;

  return (
    <div data-thread-lead className="flex flex-col gap-1">
      {more && (
        <div ref={topRef} className="py-1 text-center text-[12px] text-muted">
          이전 대화 불러오는 중…
        </div>
      )}
      {shown.map((segment, index) => (
        <section key={segment.id} data-segment={segment.id} className="flex flex-col gap-1">
          <BoundaryLine boundary={boundaryBetween(index === 0 ? (before?.endedAt ?? null) : (shown[index - 1]?.endedAt ?? null), segment.startedAt, now)} />
          <PastChat segmentId={segment.id} renderSteps={renderSteps} focusId={focus?.segmentId === segment.id ? focus.messageId : null} />
        </section>
      ))}
      {liveStartedAt !== null && last && <BoundaryLine boundary={boundaryBetween(last.endedAt, liveStartedAt, now)} />}
    </div>
  );
}
