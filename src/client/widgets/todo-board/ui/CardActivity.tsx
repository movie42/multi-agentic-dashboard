"use client";

import { useState } from "react";
import type { AgentCard } from "@/common/board/types";
import type { TodoActivity } from "@/common/todos/types";
import { ACTOR_LABEL } from "../model/kinds";
import type { SessionLookup } from "../model/sessions";

interface CardActivityProps {
  activity: TodoActivity[];
  sessionOf: SessionLookup;
  onJumpToAgent: (agent: AgentCard) => void;
}

const PREVIEW = 20;
const QUIET_LINK = "text-muted underline decoration-faint underline-offset-[3px] hover:text-fg";

function stamp(at: number): string {
  return new Date(at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

interface ActivityRowProps {
  entry: TodoActivity;
  sessionOf: SessionLookup;
  onJumpToAgent: (agent: AgentCard) => void;
}

function ActivityRow({ entry, sessionOf, onJumpToAgent }: ActivityRowProps) {
  const session = entry.sessionId ? sessionOf(entry.sessionId) : null;
  const actor = ACTOR_LABEL[entry.actor];
  return (
    <li className="flex items-baseline gap-2 text-[13px]" data-actor={entry.actor}>
      <span className="w-24 shrink-0 text-[11px] text-muted tabular-nums">{stamp(entry.at)}</span>
      {actor && <span className="shrink-0 text-[11px] font-semibold text-muted">{actor}</span>}
      <span className="min-w-0 flex-1">
        {entry.text}
        {session &&
          (session.agent ? (
            <button
              type="button"
              onClick={() => session.agent && onJumpToAgent(session.agent)}
              className={`ml-1.5 ${QUIET_LINK}`}
            >
              {session.title}
            </button>
          ) : (
            <span className="ml-1.5 text-muted">{session.title}</span>
          ))}
        {entry.url && (
          <a href={entry.url} target="_blank" rel="noreferrer" className={`ml-1.5 ${QUIET_LINK}`}>
            원래 글
          </a>
        )}
      </span>
    </li>
  );
}

export function CardActivity({ activity, sessionOf, onJumpToAgent }: CardActivityProps) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? activity : activity.slice(-PREVIEW);
  const offset = activity.length - shown.length;
  if (activity.length === 0) return <p className="text-[13px] text-muted">아직 기록이 없어요.</p>;
  return (
    <>
      {activity.length > PREVIEW && (
        <button type="button" onClick={() => setShowAll((current) => !current)} className={`self-start text-[12px] ${QUIET_LINK}`}>
          {showAll ? "접기" : `기록 모두 보기 (${activity.length})`}
        </button>
      )}
      <ol className="flex flex-col gap-1.5">
        {shown.map((entry, index) => (
          <ActivityRow key={`${entry.at}-${offset + index}`} entry={entry} sessionOf={sessionOf} onJumpToAgent={onJumpToAgent} />
        ))}
      </ol>
    </>
  );
}
