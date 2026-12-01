"use client";

import { LINK_LABEL } from "@/common/todos/links";
import type { TodoCard as TodoCardData, TodoJiraStatuses, TodoStatus } from "@/common/todos/types";
import { dayOf } from "@/common/todos/sprint";
import { StateBadge } from "@/client/entities/agent";
import type { RestOf } from "@/client/entities/agent";
import { AGENT_MARK_MS, ASSIGNEE_LABEL, CARD_DRAG_TYPE, STATUS_COLOR } from "../model/kinds";
import { type CardContext, pullRequestLabel } from "../model/cardContext";
import { DUE_CHIP, dueCaption } from "../model/due";
import { cardMotion, MOTION_LABEL, MOTION_STRIPE } from "../model/motion";
import type { SessionLookup } from "../model/sessions";

interface TodoCardProps {
  card: TodoCardData;
  status: TodoStatus | undefined;
  /** In the last status the card is finished, so it carries no motion stripe or done suggestion. */
  finished: boolean;
  now: number;
  sessionOf: SessionLookup;
  restOf: RestOf;
  context: CardContext;
  jiraStatuses: TodoJiraStatuses;
  onOpen: (cardId: string) => void;
}

const STOP = (event: React.MouseEvent<HTMLAnchorElement>) => event.stopPropagation();

function memoLead(memo: string): string {
  const line = memo.split("\n").find((each) => each.trim()) ?? "";
  return line.replace(/^[#>\-*\s]+/, "").trim();
}

export function TodoCard({ card, status, finished, now, sessionOf, restOf, context, jiraStatuses, onOpen }: TodoCardProps) {
  const sessions = card.sessionIds.map(sessionOf);
  const motion = finished ? null : cardMotion(sessions, now, restOf);
  const color = STATUS_COLOR[status?.color ?? "gray"];
  const live = sessions.filter((session) => session.agent !== null);
  const closed = sessions.length - live.length;
  const agentMoved = card.agentMovedAt !== null && now - card.agentMovedAt < AGENT_MARK_MS;
  const lead = memoLead(card.memo);
  const { pullRequest, flowTasks, worktree } = context;
  const flow = flowTasks[0];
  const due = card.dueDate ? dueCaption(card.dueDate, dayOf(now), finished) : null;

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      data-todo-card={card.id}
      data-motion={motion ?? undefined}
      aria-label={motion ? `${card.title} · ${MOTION_LABEL[motion]}` : card.title}
      onDragStart={(event: React.DragEvent<HTMLDivElement>) => {
        event.dataTransfer.setData(CARD_DRAG_TYPE, card.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => onOpen(card.id)}
      onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(card.id);
        }
      }}
      className={`relative flex cursor-grab flex-col gap-2 overflow-hidden rounded-[10px] ${color.card} p-3 text-left shadow-[inset_0_0_0_1px_var(--hair)] outline-none hover:shadow-[inset_0_0_0_1.5px_var(--faint)] focus-visible:shadow-[inset_0_0_0_2px_var(--focus)] active:cursor-grabbing ${
        card.hidden ? "opacity-60" : ""
      }`}
    >
      {motion && <span aria-hidden title={MOTION_LABEL[motion]} className={`absolute inset-y-0 left-0 w-1 ${MOTION_STRIPE[motion]}`} />}
      <p className="line-clamp-2 text-[14px] leading-snug font-semibold">{card.title}</p>
      {card.nowLine && <p className="line-clamp-1 text-[12px] font-medium">{card.nowLine.text}</p>}
      {lead && <p className="line-clamp-1 text-[12px] text-muted">{lead}</p>}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] leading-none font-semibold">
        {status && <span className={`rounded-full px-2 py-1 ${color.chip}`}>{status.name}</span>}
        {due && <span className={`rounded-full px-2 py-1 ${DUE_CHIP[due.tone]}`}>{due.text}</span>}
        {card.assignee && <span className="rounded-full bg-fg px-2 py-1 text-bg">{ASSIGNEE_LABEL[card.assignee]}</span>}
        {card.origin && card.origin !== "jira" && <span className="rounded-full bg-tint-2 px-2 py-1 text-fg">{LINK_LABEL[card.origin]}</span>}
        {card.jiraParent && (
          <span title={card.jiraParent.summary} className="rounded-full bg-tint px-2 py-1 text-muted">
            <span className="font-mono">{card.jiraParent.key}</span> 하위
          </span>
        )}
        {card.repo && (
          <span className="rounded-full bg-tint px-2 py-1 text-muted">{worktree && !worktree.isMain ? `${card.repo} · ${worktree.name}` : card.repo}</span>
        )}
        {card.jira.map((jira) => (
          <a
            key={jira.key}
            href={jira.url}
            target="_blank"
            rel="noreferrer"
            draggable={false}
            onClick={STOP}
            className="rounded-full bg-tint-2 px-2 py-1 text-fg hover:underline"
          >
            <span className="font-mono">{jira.key}</span>
            {jiraStatuses[jira.key] && <span className="ml-1 font-normal text-muted">{jiraStatuses[jira.key]}</span>}
          </a>
        ))}
        {pullRequest && (
          <a
            href={pullRequest.url}
            target="_blank"
            rel="noreferrer"
            draggable={false}
            onClick={STOP}
            className={`rounded-full px-2 py-1 shadow-[inset_0_0_0_1px_var(--hair)] hover:underline ${pullRequest.state === "MERGED" ? "text-done" : "text-fg"}`}
          >
            {pullRequestLabel(pullRequest)}
          </a>
        )}
        {flow && (
          <span className="rounded-full bg-tint px-2 py-1 font-normal text-muted" title={flow.task.title}>
            {`flow · ${flow.step ?? "완료"}`}
          </span>
        )}
        {card.links.length > 0 && <span className="font-normal text-muted">{`링크 ${card.links.length}`}</span>}
        {agentMoved && <span className="rounded-full px-2 py-1 text-focus shadow-[inset_0_0_0_1px_var(--focus)]">에이전트가 옮김</span>}
        {card.doneSuggestedAt !== null && !finished && <span className="rounded-full bg-done/15 px-2 py-1 text-done">끝으로 옮겨도 될 것 같아요</span>}
        {card.hidden && <span className="text-muted">숨김</span>}
      </div>
      {(live.length > 0 || closed > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {live.map((session) => session.agent && <StateBadge key={session.id} agent={session.agent} />)}
          {closed > 0 && <span className="text-[11px] text-muted">지난 세션 {closed}</span>}
        </div>
      )}
    </div>
  );
}
