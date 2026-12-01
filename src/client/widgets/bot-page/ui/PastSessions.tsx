"use client";

import { useState } from "react";
import { SEGMENT_CAUSE_LABEL, type BotSegment } from "@/common/bots/thread";
import { segmentRange } from "../model/boundary";
import { PastChat, type RenderSteps } from "./ThreadLead";
import { ThreadSearch } from "./ThreadSearch";

interface PastSessionsProps {
  botId: string;
  botName: string;
  /** Conversations before the live one, oldest first. */
  past: BotSegment[];
  now: number;
  renderSteps: RenderSteps;
}

interface Opened {
  segmentId: string;
  /** The message a search hit pointed at; the opened conversation scrolls to it. */
  focusId: string | null;
}

const ROW = "flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left text-[14px] hover:bg-tint-2";
const STAMP = "shrink-0 text-[12px] text-muted tabular-nums";

/** The bot's earlier conversations, newest first, with a keyword search over everything said; picking one shows it alone. */
export function PastSessions({ botId, botName, past, now, renderSteps }: PastSessionsProps) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [query, setQuery] = useState("");
  const open = past.find((segment) => segment.id === opened?.segmentId) ?? null;

  if (open) {
    return (
      <section className="flex flex-col gap-3">
        <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <button
            type="button"
            onClick={() => setOpened(null)}
            className="text-[13px] font-semibold underline decoration-faint underline-offset-[3px] hover:decoration-current"
          >
            목록으로
          </button>
          <span className="text-[13px] text-muted tabular-nums">{segmentRange(open, now)}</span>
        </header>
        <div data-segment={open.id}>
          <PastChat segmentId={open.id} renderSteps={renderSteps} focusId={opened?.focusId ?? null} />
        </div>
      </section>
    );
  }

  const searching = query.trim().length > 0;

  return (
    <section className="flex max-w-3xl flex-col gap-3">
      <ThreadSearch
        botId={botId}
        botName={botName}
        now={now}
        query={query}
        onQuery={setQuery}
        label="지난 대화 찾기"
        accept={(hit) => past.some((segment) => segment.id === hit.segmentId)}
        onPick={(hit) => setOpened({ segmentId: hit.segmentId, focusId: hit.messageId })}
      />
      {searching ? null : past.length === 0 ? (
        <p className="text-[13px] text-muted">지난 세션이 아직 없어요</p>
      ) : (
        <ul aria-label="지난 세션" className="flex flex-col gap-0.5">
          {past.toReversed().map((segment) => (
            <li key={segment.id}>
              <button type="button" onClick={() => setOpened({ segmentId: segment.id, focusId: null })} className={ROW}>
                <span className={STAMP}>{segmentRange(segment, now)}</span>
                <span className="shrink-0 text-[12px] font-semibold text-muted">{SEGMENT_CAUSE_LABEL[segment.cause]}</span>
                <span className="min-w-0 flex-1 truncate">{segment.title ?? segment.firstPrompt ?? "말 없이 지나간 대화"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
