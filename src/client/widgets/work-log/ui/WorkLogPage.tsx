"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { restoreUnsent } from "@/client/shared/lib/restoreUnsent";
import type { ActionRequest } from "@/common/actions/schema";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { TodoBoard, TodoCard } from "@/common/todos/types";
import { useRestOverrides } from "@/client/entities/agent";
import { sessionListQueryOptions } from "@/client/entities/session";
import { clearTodoCardRequest, peekTodoCardRequest, todoBoardQueryOptions, todoJiraStatusQueryOptions, useJiraImport, useTodoOp } from "@/client/entities/todo";
import { useTodoAgentStore } from "@/client/features/talk-to-todo-agent";
import { useDocViewerStore } from "@/client/features/view-doc";
import { formatClock } from "@/client/shared/lib/format";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { PendingButton } from "@/client/shared/ui/PendingButton";
import { sessionLookup, type SessionLookup } from "../model/sessions";
import { buildWorkLog, type SessionLinkState, type WorkLogEntry, type WorkLogGroupKey, type WorkLogLink } from "../model/workLog";

interface WorkLogPageProps {
  agents: AgentCard[];
  worktrees: WorktreeSummary[];
  now: number;
  onAction: (action: ActionRequest) => Promise<void>;
  onJumpToAgent: (agent: AgentCard) => void;
}

const GROUP_LABEL: Record<WorkLogGroupKey, string> = {
  mine: "내 차례",
  working: "시아들이 하는 중",
  open: "열려 있음",
  doneToday: "오늘 끝남",
};

const STATE_LABEL: Record<SessionLinkState, string> = {
  "needs-me": "기다림",
  working: "일하는 중",
  idle: "쉬는 중",
  ended: "끝남",
};

const STATE_TONE: Record<SessionLinkState, string> = {
  "needs-me": "text-ask",
  working: "text-now",
  idle: "text-muted",
  ended: "text-faint",
};

const LINK_PREFIX: Record<Exclude<WorkLogLink["kind"], "session">, string> = {
  jira: "Jira",
  figma: "Figma",
  notion: "Notion",
  pr: "PR",
  flow: "flow",
  doc: "문서",
  slack: "Slack",
  link: "링크",
};

const TEXT_LINK = "underline decoration-faint underline-offset-[3px] hover:text-fg hover:decoration-fg";

function importNote(result: { added: number; total: number }): string {
  if (result.total === 0) return "최근 2주 안에 움직인, 나에게 할당된 지라 이슈가 없어요";
  return result.added === 0 ? `지라 이슈 ${result.total}개 모두 이미 카드가 있어요` : `지라 이슈로 새 카드 ${result.added}개를 만들었어요`;
}

/** The 할 일 screen: one document of to-dos and open work, grouped by whose turn it is, with sia's brief on top. */
export function WorkLogPage({ agents, worktrees, now, onAction, onJumpToAgent }: WorkLogPageProps) {
  const boardQuery = useQuery(todoBoardQueryOptions());
  const jiraStatuses = useQuery(todoJiraStatusQueryOptions()).data ?? {};
  // A chip on another screen (a canvas box) asked for this to-do; its line is shown and marked once.
  const [requestedCardId] = useState(peekTodoCardRequest);
  useEffect(() => clearTodoCardRequest(), []);
  const agentPending = useTodoAgentStore((state) => state.pending);
  const { run } = useTodoOp();
  const importJira = useJiraImport();
  const [importResult, setImportResult] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const { restOf } = useRestOverrides();
  const board: TodoBoard | undefined = boardQuery.data;
  const liveSessions = new Set(agents.flatMap((agent) => (agent.session ? [agent.session.id] : [])));
  const hasEnded = board?.cards.some((card) => card.sessionIds.some((id) => !liveSessions.has(id))) ?? false;
  const sessionsQuery = useQuery({ ...sessionListQueryOptions(), enabled: hasEnded });

  if (!board) {
    return (
      <header>
        <h1 className="text-[36px] leading-[1.15] font-bold tracking-[-0.025em]">할 일</h1>
        <p className="mt-2.5 text-[13px] text-muted">
          {boardQuery.error ? `할 일을 읽지 못했어요: ${errorMessage(boardQuery.error)}` : "할 일을 읽는 중…"}
        </p>
      </header>
    );
  }

  const sessionOf = sessionLookup(agents, sessionsQuery.data?.sessions ?? []);
  const groups = buildWorkLog({ todos: board, agents, worktrees, now, restOf });
  const firstStatus = board.statuses[0];
  const lastStatus = board.statuses.at(-1);

  const handleAdd = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    void run({ type: "card-create", title }).then((saved) => {
      if (!saved) setDraft((current) => restoreUnsent(current, title, " "));
    });
  };

  const handleTick = (card: TodoCard) => {
    const target = card.doneAt === null ? lastStatus : firstStatus;
    if (target) void run({ type: "card-move", cardId: card.id, statusId: target.id });
  };

  const runImport = async () => {
    const result = await importJira();
    setImportResult(result ? importNote(result) : null);
  };

  const importedAt = board.sync.jiraImportedAt;
  const heldSessions = new Set(board.cards.flatMap((card) => card.sessionIds));
  const looseSessionCount = [...liveSessions].filter((id) => !heldSessions.has(id)).length;
  const openTodoAgent = () => {
    useTodoAgentStore.getState().setSessionCount(looseSessionCount);
    useDocViewerStore.getState().openTodoAgent();
  };

  return (
    <article className="flex max-w-[880px] flex-col gap-8">
      <header className="flex flex-col gap-2.5">
        <h1 className="text-[36px] leading-[1.15] font-bold tracking-[-0.025em]">할 일</h1>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
          <PendingButton onRun={runImport} pendingLabel="지라 읽는 중" className={TEXT_LINK}>
            지라 가져오기
          </PendingButton>
          {importedAt !== null && <span>{`지라 ${formatClock(importedAt)}에 확인`}</span>}
          {importResult && <span>{importResult}</span>}
          <button type="button" onClick={openTodoAgent} className={TEXT_LINK}>
            할 일 에이전트
          </button>
          {agentPending && <span>답 기다리는 중</span>}
        </p>
      </header>

      {board.brief && (
        <section aria-label="시아 요약" className="flex flex-col gap-1.5 border-l-2 border-accent pl-4">
          <p className="text-[12px] font-semibold text-muted">{`시아 · ${formatClock(board.brief.at)}`}</p>
          <p className="text-[15px] leading-relaxed whitespace-pre-line">{board.brief.text}</p>
        </section>
      )}

      <label className="flex items-center gap-3 text-[15px]">
        <span aria-hidden className="size-4 shrink-0 rounded-[4px] shadow-[inset_0_0_0_1.5px_var(--faint)]" />
        <input
          aria-label="할 일 적기"
          value={draft}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value)}
          onKeyDown={handleAdd}
          placeholder="할 일을 적고 Enter"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
        />
      </label>

      {groups.map((group) => (
        <section key={group.key} aria-label={GROUP_LABEL[group.key]} className="flex flex-col gap-3">
          <h2 className="text-[13px] font-bold text-muted">{`${GROUP_LABEL[group.key]} ${group.entries.length}`}</h2>
          <ul className="flex flex-col gap-4">
            {group.entries.map((entry) => (
              <EntryLine
                key={entry.key}
                entry={entry}
                requested={entry.kind === "todo" && entry.card.id === requestedCardId}
                jiraStatuses={jiraStatuses}
                sessionOf={sessionOf}
                onTick={handleTick}
                onAction={onAction}
                onJumpToAgent={onJumpToAgent}
                onDetach={(cardId, sessionId) => void run({ type: "session-detach", cardId, sessionId })}
              />
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}

interface EntryLineProps {
  entry: WorkLogEntry;
  /** Another screen asked for this line: it scrolls into view and stays marked. */
  requested: boolean;
  /** Jira status names by issue key. */
  jiraStatuses: Record<string, string>;
  sessionOf: SessionLookup;
  onTick: (card: TodoCard) => void;
  onAction: (action: ActionRequest) => Promise<void>;
  onJumpToAgent: (agent: AgentCard) => void;
  onDetach: (cardId: string, sessionId: string) => void;
}

/** One checklist sentence: the to-do or loose item, what sia says is happening, then its links. */
function EntryLine({ entry, requested, jiraStatuses, sessionOf, onTick, onAction, onJumpToAgent, onDetach }: EntryLineProps) {
  const card = entry.kind === "todo" ? entry.card : null;
  const [showEnded, setShowEnded] = useState(false);
  const allSessions = entry.links.flatMap((link) => (link.kind === "session" ? [link] : []));
  const endedCount = allSessions.filter((link) => link.state === "ended").length;
  // A to-do can gather dozens of finished sessions; they stay behind a count so the sentence stays readable.
  const sessions = showEnded ? allSessions : allSessions.filter((link) => link.state !== "ended");
  const others = entry.links.flatMap((link) => (link.kind === "session" ? [] : [link]));

  return (
    <li ref={requested ? (node) => node?.scrollIntoView({ block: "center" }) : undefined} className={`flex gap-3 ${requested ? "-mx-3 rounded-md bg-tint px-3 py-2" : ""}`}>
      {card ? (
        <input
          type="checkbox"
          aria-label={card.title}
          checked={card.doneAt !== null}
          onChange={() => onTick(card)}
          className="mt-1 size-4 shrink-0 accent-accent"
        />
      ) : (
        <span aria-hidden className="mt-1 size-4 shrink-0 text-center text-faint">
          ·
        </span>
      )}
      <div className="flex min-w-0 flex-col gap-1">
        <p className={`text-[15px] leading-snug ${card?.doneAt ? "text-muted line-through" : ""}`}>
          {entry.kind === "session" ? (
            <button type="button" onClick={() => onJumpToAgent(entry.agent)} className={TEXT_LINK}>
              {entry.title}
            </button>
          ) : entry.kind === "pr" ? (
            `${entry.title}의 PR`
          ) : (
            entry.title
          )}
          {entry.kind === "session" && allSessions[0] && <span className={STATE_TONE[allSessions[0].state]}>{` · ${STATE_LABEL[allSessions[0].state]}`}</span>}
          {card?.nowLine && <span className="text-muted">{` — ${card.nowLine.text}`}</span>}
        </p>
        {card && allSessions.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-muted">
            <span>세션</span>
            {sessions.map((link) => {
              const view = sessionOf(link.sessionId);
              const label = `${view.title} · ${STATE_LABEL[link.state]}`;
              const summary = view.summary;
              return (
                <span key={link.sessionId} className="inline-flex items-center gap-1">
                  {link.agent ? (
                    <button type="button" onClick={() => link.agent && onJumpToAgent(link.agent)} className={`${TEXT_LINK} ${STATE_TONE[link.state]}`}>
                      {label}
                    </button>
                  ) : summary?.cwd && summary.cwdExists ? (
                    <button
                      type="button"
                      onClick={() => void onAction({ type: "resume-session", sessionId: link.sessionId, cwd: summary.cwd ?? "", title: view.title })}
                      className={`${TEXT_LINK} ${STATE_TONE[link.state]}`}
                    >
                      {label}
                    </button>
                  ) : (
                    <span className={STATE_TONE[link.state]}>{label}</span>
                  )}
                  {card && (
                    <button
                      type="button"
                      aria-label={`${view.title} 떼기`}
                      title="이 할 일의 세션이 아니면 떼기"
                      onClick={() => onDetach(card.id, link.sessionId)}
                      className="text-faint hover:text-fg"
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })}
            {endedCount > 0 && (
              <button type="button" onClick={() => setShowEnded((current) => !current)} className={`${TEXT_LINK} text-faint`}>
                {showEnded ? "끝난 세션 접기" : `끝난 세션 ${endedCount}개`}
              </button>
            )}
          </p>
        )}
        {others.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-muted">
            {others.map((link) => (
              <button key={link.url} type="button" onClick={() => void onAction({ type: "open-artifact", target: link.url })} className={TEXT_LINK} title={link.url}>
                {link.label === LINK_PREFIX[link.kind] ? link.label : `${LINK_PREFIX[link.kind]} ${link.label}`}
                {link.kind === "jira" && jiraStatuses[link.label] ? ` (${jiraStatuses[link.label]})` : ""}
              </button>
            ))}
          </p>
        )}
      </div>
    </li>
  );
}
