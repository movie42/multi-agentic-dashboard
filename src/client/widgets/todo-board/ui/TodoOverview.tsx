"use client";

import { statusOf } from "@/common/todos/board";
import type { TodoBoard } from "@/common/todos/types";
import { StateBadge } from "@/client/entities/agent";
import { formatElapsed } from "@/client/shared/lib/format";
import { ASSIGNEE_LABEL, STATUS_COLOR } from "../model/kinds";
import { MOTION_LABEL, MOTION_STRIPE } from "../model/motion";
import { ASK_LABEL, type OverviewRow } from "../model/overview";
import type { SessionLookup } from "../model/sessions";

interface TodoOverviewProps {
  board: TodoBoard;
  rows: OverviewRow[];
  now: number;
  sessionOf: SessionLookup;
  onOpen: (cardId: string) => void;
}

interface OverviewLineProps {
  board: TodoBoard;
  row: OverviewRow;
  now: number;
  sessionOf: SessionLookup;
  onOpen: (cardId: string) => void;
}

function OverviewLine({ board, row, now, sessionOf, onOpen }: OverviewLineProps) {
  const { card, motion, asks, lastChange } = row;
  const status = statusOf(board, card.statusId);
  const live = card.sessionIds.map(sessionOf).filter((session) => session.agent !== null);
  return (
    <li className="relative border-b border-hair" data-overview-card={card.id} data-motion={motion ?? undefined}>
      {motion && <span aria-hidden title={MOTION_LABEL[motion]} className={`absolute inset-y-0 left-0 w-1 ${MOTION_STRIPE[motion]}`} />}
      <button
        type="button"
        aria-label={motion ? `${card.title} · ${MOTION_LABEL[motion]}` : card.title}
        onClick={() => onOpen(card.id)}
        className="flex w-full items-center gap-3 py-3 pr-2 pl-4 text-left text-[14px] hover:bg-tint"
      >
        <span className="w-14 shrink-0 text-[12px] font-semibold text-muted">{card.assignee ? ASSIGNEE_LABEL[card.assignee] : "—"}</span>
        {status && (
          <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] leading-none font-semibold ${STATUS_COLOR[status.color].chip}`}>{status.name}</span>
        )}
        <span className="min-w-0 flex-1 truncate">
          <span className="font-semibold">{card.title}</span>
          {card.nowLine && <span className="text-muted"> · {card.nowLine.text}</span>}
        </span>
        {live.length > 0 && (
          <span className="flex shrink-0 items-center gap-1.5">
            {live.map((session) => session.agent && <StateBadge key={session.id} agent={session.agent} />)}
          </span>
        )}
        {asks.map((ask) => (
          <span key={ask} className="shrink-0 rounded-full bg-ask px-2 py-1 text-[11px] leading-none font-semibold text-st-ink">
            {ASK_LABEL[ask]}
          </span>
        ))}
        <span className="w-56 shrink-0 truncate text-right text-[12px] text-muted" title={lastChange.text ?? undefined}>
          {`${formatElapsed(lastChange.at, now)} 전`}
          {lastChange.text && ` · ${lastChange.text}`}
        </span>
      </button>
    </li>
  );
}

export function TodoOverview({ board, rows, now, sessionOf, onOpen }: TodoOverviewProps) {
  if (rows.length === 0) return <p className="text-[13px] text-muted">진행 중인 카드가 없어요.</p>;
  return (
    <ul className="border-t border-hair" aria-label="현황">
      {rows.map((row) => (
        <OverviewLine key={row.card.id} board={board} row={row} now={now} sessionOf={sessionOf} onOpen={onOpen} />
      ))}
    </ul>
  );
}
