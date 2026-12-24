"use client";

import { useEffect, useRef, useState } from "react";
import type { ActionRequest } from "@/common/actions/schema";
import type { AgentCard, Artifact, WorktreeSummary } from "@/common/board/types";
import type { PullRequestInfo, WorkflowStep } from "@/common/workflow/types";
import { ASK_USER_QUESTION } from "@/common/runner/questions";
import { formatElapsed } from "@/client/shared/lib/format";
import { useCardView, type CardView } from "../model/cardViewStore";
import { showsWorktreeName } from "../model/headerChips";
import { consumeJump, useJumpRequest } from "../model/jumpRequestStore";
import { followJumpTarget } from "../lib/jumpTarget";
import { TurnList } from "./ConversationHistory";
import { ChatView, type ChatLayout } from "./ChatView";
import { MessageView } from "./MessageView";
import { SubagentRuns } from "./SubagentRuns";
import { AskWaitingNotice } from "./AskWaitingNotice";
import { jumpToWaiting } from "../lib/jumpToWaiting";
import { NewMessagesButton } from "./NewMessagesButton";
import { PermissionPrompt } from "@/client/features/answer-permission";
import { TerminalMenuControls } from "@/client/features/answer-terminal-menu";
import { OrchestrationPanel } from "@/client/features/conduct-sessions";
import { EffortPicker } from "@/client/features/choose-effort";
import { ModelPicker } from "@/client/features/choose-model";
import { AttachToTodo } from "@/client/features/attach-to-todo";
import { ShellMultiplexer } from "@/client/features/shell-multiplexer";
import { WatchTerminal } from "@/client/features/watch-terminal";
import { BookmarkMemo, BookmarkStar, bookmarkTarget } from "@/client/features/bookmark-session";
import { QuickReply } from "@/client/features/quick-reply";
import { SessionTitle } from "@/client/features/rename-session";
import { SourceLinks } from "@/client/features/open-source-links";
import { Stepper } from "@/client/entities/workflow";
import { contextLabel, PermissionModeBadge, restChoices, StateBadge, type RestKind } from "@/client/entities/agent";
import { ContextMenu, MenuItem, type MenuPoint } from "@/client/shared/ui/ContextMenu";
import { RunnerTerminal, TerminalTail, useTerminalRequest } from "@/client/entities/runner";

export interface CardProgress {
  taskId: string;
  title: string;
  steps: WorkflowStep[];
  /** The page to open while a question round waits for answers. */
  roundDoc: string | null;
}

/** "card" draws its own tinted box; "flush" sits flat on a host that already frames it, such as a side panel. */
export type CardSurface = "card" | "flush";

const SURFACE = {
  card: { box: "rounded-[10px] bg-tint p-5", bar: "-mx-5 bg-tint px-5" },
  flush: { box: "flex-1 bg-bg px-4", bar: "-mx-4 bg-bg px-4" },
  /** A session opened alone on a page reads as a document on the page itself, with no grey card under it. */
  page: { box: "bg-bg", bar: "bg-bg" },
} as const;

/**
 * On a page the terminal takes exactly the height left under the header: a flush card fills its host
 * panel, and a card on the page is sized to the window below the sticky strip and tabs. A guessed height
 * overflows, so the page scrolls as well as the terminal and the first lines slide under the sticky header.
 */
function terminalBoxClass(chatLayout: ChatLayout, surface: CardSurface): string {
  if (chatLayout === "box") return "h-[420px]";
  if (surface === "flush") return "relative mb-4 min-h-[420px] flex-1";
  return "relative mb-4 min-h-0 flex-1";
}

function articleClass(chatLayout: ChatLayout, surface: CardSurface, view: CardView): string {
  if (chatLayout !== "page") return "scroll-mt-6";
  if (surface === "card" && view === "terminal") {
    return "h-[calc(100dvh-var(--strip-h,0px)-var(--tabs-h,0px))] min-h-[520px] scroll-mt-[calc(var(--strip-h,0px)+var(--tabs-h,0px))] pt-3 pb-0";
  }
  return "flex-1 scroll-mt-[calc(var(--strip-h,0px)+var(--tabs-h,0px)+1rem)] pt-3 pb-0";
}

const TITLE_TEXT = "text-[16px] leading-snug font-bold tracking-[-0.01em]";

const VIEW_TABS: { key: CardView; label: string }[] = [
  { key: "chat", label: "채팅" },
  { key: "terminal", label: "터미널" },
  { key: "history", label: "이전 대화" },
];

const ACTION_PILL =
  "shrink-0 rounded-full px-2 py-1 text-[11px] leading-none font-semibold text-muted shadow-[inset_0_0_0_1px_var(--hair)] hover:text-fg";

const ARTIFACT_LABEL: Record<Artifact["kind"], string> = {
  html: "HTML",
  markdown: "MD",
  file: "FILE",
  artifact: "ARTIFACT",
  pr: "PR",
  figma: "FIGMA",
  notion: "NOTION",
};

type PrTone = "open" | "merged" | "muted";

const PR_TONE: Record<PrTone, string> = {
  open: "bg-pr/10 text-pr hover:bg-pr hover:text-st-ink",
  merged: "bg-pr text-st-ink hover:opacity-85",
  muted: "text-muted shadow-[inset_0_0_0_1px_var(--hair)] hover:text-fg",
};

const PR_STATE_LABEL = { OPEN: "열림", MERGED: "머지됨", CLOSED: "닫힘" } as const;

interface PrChip {
  url: string;
  label: string;
  state: string | null;
  tone: PrTone;
}

function collectPullRequests(agent: AgentCard, worktreePr: PullRequestInfo | null): PrChip[] {
  const chips: PrChip[] = [];
  if (worktreePr?.kind === "found") {
    chips.push({
      url: worktreePr.url,
      label: `#${worktreePr.number}`,
      state: worktreePr.isDraft ? "초안" : PR_STATE_LABEL[worktreePr.state],
      tone: worktreePr.state === "MERGED" ? "merged" : worktreePr.state === "OPEN" && !worktreePr.isDraft ? "open" : "muted",
    });
  }
  for (const artifact of agent.artifacts) {
    if (artifact.kind !== "pr" || chips.some((chip) => chip.url.startsWith(artifact.target))) continue;
    chips.push({ url: artifact.target, label: artifact.label, state: null, tone: "open" });
  }
  return chips;
}

interface RestButtonProps {
  agent: AgentCard;
  rest: RestKind | null;
  onRest: (kind: RestKind | null) => void;
}

function RestButton({ agent, rest, onRest }: RestButtonProps) {
  const [menuAt, setMenuAt] = useState<MenuPoint | null>(null);
  const choices = restChoices([agent], () => rest);
  if (choices.length === 0) return null;
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
          const box = event.currentTarget.getBoundingClientRect();
          setMenuAt({ x: box.left, y: box.bottom + 4 });
        }}
        className={ACTION_PILL}
        title="이 세션을 쉬는 중이나 잠자는 중으로 바꿔요. 세션 상태가 바뀌면 풀려요"
      >
        {rest ? "되돌리기" : "정리"}
      </button>
      {menuAt && (
        <ContextMenu at={menuAt} label="세션 상태 바꾸기" onClose={() => setMenuAt(null)}>
          {choices.map((choice) => (
            <MenuItem
              key={choice.kind ?? "clear"}
              onSelect={() => {
                setMenuAt(null);
                onRest(choice.kind);
              }}
            >
              {choice.label}
            </MenuItem>
          ))}
        </ContextMenu>
      )}
    </>
  );
}

interface AgentCardViewProps {
  agent: AgentCard;
  now: number;
  progress: CardProgress | null;
  /** The worktree the session runs in; its PR and its PRD / Jira / Figma links show in the header. */
  worktree: WorktreeSummary | null;
  /** The 쉬는 중 / 잠자는 중 mark a person set on this session, if any. */
  rest: RestKind | null;
  chatLayout: ChatLayout;
  surface?: CardSurface;
  onRest: (kind: RestKind | null) => void;
  onAction: (action: ActionRequest) => Promise<void>;
  /** Shown right above the chat, inside the card: a bot's earlier conversations, so its chat reads as one thread. */
  chatLead?: React.ReactNode;
  /**
   * Only the state and the chat / terminal switch in the header. A bot's chat reads as one thread across its
   * conversations, so the title and actions of the conversation it is on now stay out of it.
   */
  minimalHeader?: boolean;
  /** With minimalHeader: shown just before the chat / terminal switch. */
  headerAside?: React.ReactNode;
}

export function AgentCardView({
  agent,
  now,
  progress,
  worktree,
  rest,
  chatLayout,
  surface = "card",
  onRest,
  onAction,
  chatLead = null,
  minimalHeader = false,
  headerAside = null,
}: AgentCardViewProps) {
  const terminalHandle = agent.terminalHandle;
  const cardRef = useRef<HTMLElement>(null);
  const terminalRequest = useTerminalRequest(terminalHandle);
  const isShell = agent.agentType === "shell";
  const [picked, setPicked] = useCardView(agent.id);
  const requestedView: CardView = terminalRequest > 0 || isShell ? "terminal" : "chat";
  const view: CardView = isShell ? "terminal" : picked && picked.request === terminalRequest ? picked.view : requestedView;
  const pick = (next: CardView) => {
    setPicked({ view: next, request: terminalRequest });
    if (next === "terminal" && chatLayout === "page") requestAnimationFrame(() => cardRef.current?.scrollIntoView({ block: "start" }));
  };
  useEffect(() => {
    if (terminalRequest > 0) cardRef.current?.scrollIntoView({ block: "nearest" });
  }, [terminalRequest]);
  const jumpRequest = useJumpRequest(agent.id);
  const stopFollowing = useRef<(() => void) | null>(null);
  useEffect(() => {
    const card = cardRef.current;
    if (jumpRequest === 0 || !card) return;
    consumeJump(agent.id);
    stopFollowing.current?.();
    stopFollowing.current = followJumpTarget(card);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow a jump only when a new one arrives
  }, [jumpRequest]);
  useEffect(() => () => stopFollowing.current?.(), []);
  const openUrl = (target: string) => onAction({ type: "open-artifact", target });
  const pullRequests = collectPullRequests(agent, worktree?.pullRequest ?? null);
  const files = agent.artifacts.filter((artifact) => artifact.kind !== "pr");
  const showWorktree = showsWorktreeName(agent, worktree);
  const look = SURFACE[chatLayout === "page" && surface === "card" ? "page" : surface];
  const hasComposer = Boolean(terminalHandle) && !isShell;
  const fallbackTitle = agent.prompt?.replace(/\s+/g, " ").slice(0, 80) ?? (agent.agentType === "shell" ? "터미널" : "제목 없음");
  const bookmark = agent.session
    ? bookmarkTarget(agent.session.id, agent.session.title ?? fallbackTitle, agent.worktreePath, agent.session.bookmark)
    : null;

  const viewTabs = isShell ? null : (
            <div role="tablist" aria-label="카드 화면" className="ml-auto flex rounded-full bg-tint-2 p-0.5">
              {VIEW_TABS.filter((tab) => (tab.key !== "history" || agent.session) && !(minimalHeader && tab.key === "history")).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  data-card-view={tab.key}
                  data-continue={tab.key === "terminal" ? "" : undefined}
                  aria-selected={view === tab.key}
                  disabled={tab.key === "terminal" && !terminalHandle}
                  onClick={() => pick(tab.key)}
                  className={`rounded-full py-1 leading-none font-semibold disabled:opacity-40 ${minimalHeader ? "px-2.5 text-[12px]" : "px-3"} ${
                    view === tab.key ? "bg-bg text-fg shadow-[0_0_0_1px_var(--hair)]" : "text-muted hover:text-fg"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
  );

  const filesFooter =
    files.length > 0 ? (
      <footer className="flex flex-wrap items-center gap-1.5">
        {files.map((artifact, index) => (
          <button
            key={artifact.target}
            type="button"
            data-open-artifact={index === 0 ? "" : undefined}
            title={`${artifact.target}\n클릭: ${artifact.target.startsWith("/") ? "오른쪽 패널에서" : "기본 앱으로"} 열기`}
            onClick={() => onAction({ type: "open-artifact", target: artifact.target })}
            className="flex max-w-64 items-center gap-1.5 rounded-full bg-tint-2 px-3 py-1 text-[13px] hover:bg-fg hover:text-bg"
          >
            <span className="font-mono text-[10px] opacity-60">{ARTIFACT_LABEL[artifact.kind]}</span>
            <span className="truncate">{artifact.label}</span>
          </button>
        ))}
      </footer>
    ) : null;

  return (
    <article
      ref={cardRef}
      data-card
      data-card-id={agent.id}
      tabIndex={0}
      className={`flex flex-col gap-4 ${look.box} outline-none focus-visible:shadow-[0_0_0_2px_var(--fg)] ${articleClass(chatLayout, surface, view)}`}
    >
      <header
        className={`flex flex-col gap-2 ${
          chatLayout === "page"
            ? `sticky top-[calc(var(--strip-h,0px)+var(--tabs-h,0px))] z-10 -mt-3 pt-3 pb-3 shadow-[0_12px_16px_-12px_var(--hair)] ${look.bar}`
            : ""
        }`}
      >
        {minimalHeader ? (
          <div className="relative flex items-center gap-2.5">
            <StateBadge agent={agent} />
            <span className="text-[12px] text-muted">
              {formatElapsed(agent.stateSince, now)}
              {agent.state === "working" ? " 경과" : " 전"}
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] leading-none">
              <SourceLinks agent={agent} worktree={worktree} onAction={onAction} />
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              {headerAside}
              {viewTabs}
            </div>
          </div>
        ) : (
          <>
        <div className="flex items-center gap-2.5">
          <StateBadge agent={agent} />
          {agent.session ? (
            <SessionTitle
              key={agent.session.id}
              target={{ kind: "session", sessionId: agent.session.id }}
              title={agent.session.title}
              titleSource={agent.session.titleSource}
              fallback={fallbackTitle}
              textClassName={TITLE_TEXT}
            />
          ) : isShell && terminalHandle ? (
            <SessionTitle
              key={terminalHandle}
              target={{ kind: "terminal", terminalHandle }}
              title={agent.title}
              titleSource={agent.title ? "custom" : "none"}
              fallback={fallbackTitle}
              textClassName={TITLE_TEXT}
            />
          ) : (
            <p className={`min-w-0 flex-1 truncate ${TITLE_TEXT}`}>{fallbackTitle}</p>
          )}
          {agent.unread && <span className="size-2 shrink-0 rounded-full bg-accent" title="새 결과" />}
          <span className="shrink-0 text-[12px] text-muted">
            {formatElapsed(agent.stateSince, now)}
            {agent.state === "working" ? " 경과" : " 전"}
          </span>
          <RestButton agent={agent} rest={rest} onRest={onRest} />
          {agent.session && (
            <AttachToTodo
              target={{
                sessionId: agent.session.id,
                title: agent.session.title ?? fallbackTitle,
                repo: agent.repo,
                worktreePath: agent.worktreePath,
              }}
            />
          )}
          {isShell && <WatchTerminal agent={agent} />}
          {bookmark ? (
            <BookmarkStar target={bookmark} />
          ) : (
            <span className="shrink-0 text-[17px] leading-none text-faint" title="세션 기록을 찾지 못해 북마크할 수 없어요">
              ☆
            </span>
          )}
        </div>
        {bookmark && chatLayout === "box" && <BookmarkMemo target={bookmark} />}
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] leading-none">
          <span className="rounded-md bg-tint-2 px-2 py-1 font-semibold" title="프로젝트">
            {agent.repo}
          </span>
          {showWorktree && (
            <span className="rounded-md px-2 py-1 font-semibold shadow-[inset_0_0_0_1px_var(--hair)]" title="worktree">
              {agent.worktreeName}
            </span>
          )}
          {agent.branch && (
            <span className="max-w-72 truncate rounded-md bg-now/10 px-2 py-1 font-mono text-now" title="브랜치">
              ⎇ {agent.branch}
            </span>
          )}
          {pullRequests.map((pr) => (
            <button
              key={pr.url}
              type="button"
              onClick={() => openUrl(pr.url)}
              title={pr.url}
              className={`rounded-md px-2 py-1 font-semibold ${PR_TONE[pr.tone]}`}
            >
              PR {pr.label}
              {pr.state ? ` · ${pr.state}` : ""} ↗
            </button>
          ))}
          <SourceLinks agent={agent} worktree={worktree} onAction={onAction} />
          {agent.backgroundRunning && (
            <span
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-now shadow-[inset_0_0_0_1px_var(--hair)]"
              title="에이전트는 답을 끝냈고, 백그라운드에서 돌려 둔 명령이 아직 실행 중이에요"
            >
              <span className="size-1.5 animate-pulse rounded-full bg-current" />
              백그라운드 실행 중
            </span>
          )}
          <span data-card-meta className="text-muted tabular-nums">
            {agent.agentType ?? "agent"}
            {!hasComposer && (
              <>
                {agent.model && <span title="이 세션이 쓰는 모델"> · {agent.model}</span>}
                {agent.effort && <span title="이 세션이 생각을 얼마나 깊게 하는지 (effort)"> · {agent.effort}</span>}
                {agent.context && <span title={contextLabel(agent.context).title}> · 컨텍스트 {contextLabel(agent.context).text}</span>}
              </>
            )}
            {agent.toolName && agent.state === "working" ? ` · ${agent.toolName}` : ""}
          </span>
          {viewTabs}
        </div>
          </>
        )}
      </header>

      <SubagentRuns runs={agent.subagents} />

      {bookmark && chatLayout === "page" && <BookmarkMemo target={bookmark} />}

      {progress && (
        <div className="flex flex-col gap-1.5">
          <p className="flex min-w-0 items-baseline gap-2 text-[12px] text-muted">
            <span className="min-w-0 truncate">
              <span className="font-mono">{progress.taskId}</span> · {progress.title}
            </span>
            {progress.roundDoc && (
              <button
                type="button"
                onClick={() => progress.roundDoc && openUrl(progress.roundDoc)}
                title="답을 기다리는 질문 라운드의 문서를 열어요"
                className="ml-auto shrink-0 font-semibold text-ask underline decoration-faint underline-offset-[3px] hover:decoration-current"
              >
                문서 열기
              </button>
            )}
          </p>
          <Stepper steps={progress.steps} size="compact" />
        </div>
      )}

      {view === "chat" && chatLead}
      {view === "chat" &&
        (agent.session ? (
          <ChatView
            key={`chat-${agent.session.id}`}
            sessionId={agent.session.id}
            terminalHandle={isShell ? null : terminalHandle}
            working={agent.state === "working"}
            layout={chatLayout}
            liveQuestion={agent.permission?.toolName === ASK_USER_QUESTION && terminalHandle !== null}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {agent.prompt && <p className="line-clamp-2 text-[14px] leading-relaxed text-muted">“{agent.prompt}”</p>}
            <MessageView message={agent.lastMessage} />
            {!agent.prompt && !agent.lastMessage && agent.agentType === "claude" && (
              <p className="text-[13px] text-muted">
                아직 대화 기록을 찾지 못했어요. 터미널에서 다른 대화로 옮겨 갔다면 다음 입력부터 여기에 보여요.
              </p>
            )}
          </div>
        ))}

      {view === "history" && agent.session && <TurnList key={`conversation-${agent.session.id}`} sessionId={agent.session.id} />}

      {view === "terminal" && terminalHandle && (
        <div className={terminalBoxClass(chatLayout, surface)}>
          <div className={chatLayout === "page" ? "absolute inset-0" : "h-full"}>
            {isShell ? (
              <ShellMultiplexer agent={agent} onAction={onAction} onOpenLink={(target) => void openUrl(target)} />
            ) : (
              <RunnerTerminal
                key={terminalHandle}
                sessionId={terminalHandle}
                cwd={agent.worktreePath}
                onOpenLink={(target) => void openUrl(target)}
              />
            )}
          </div>
        </div>
      )}

      {view !== "terminal" && agent.state === "blocked" && !agent.permission && terminalHandle && !isShell && (
        <div data-jump-focus className="flex flex-col gap-2 rounded-[10px] bg-tint-2 px-3 py-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1">터미널 화면에서 입력을 기다리고 있어요. 여기서 바로 고르거나 터미널을 열어 답할 수 있어요.</p>
            <button
              type="button"
              onClick={() => pick("terminal")}
              className="shrink-0 font-semibold underline decoration-faint underline-offset-[3px] hover:decoration-current"
            >
              터미널 열기
            </button>
          </div>
          <TerminalTail sessionId={terminalHandle} />
          <TerminalMenuControls terminalHandle={terminalHandle} />
        </div>
      )}

      {agent.orchestration && terminalHandle && <OrchestrationPanel agentId={agent.id} terminalHandle={terminalHandle} worktreePath={agent.worktreePath} orchestration={agent.orchestration} />}

      {agent.permission && terminalHandle && (
        <div data-jump-focus data-waiting-ask className="rounded-[10px] transition-shadow data-[jumped]:shadow-[0_0_0_3px_var(--st-ask)]">
          <PermissionPrompt
            key={agent.permission.id}
            terminalHandle={terminalHandle}
            permission={agent.permission}
            sessionId={agent.session?.id ?? null}
            permissionMode={agent.permissionMode}
          />
        </div>
      )}

      {chatLayout === "page" && filesFooter}

      {terminalHandle && !isShell && view !== "terminal" && (
        <div
          className={`flex flex-col gap-1.5 ${
            chatLayout === "page" ? `sticky bottom-0 z-10 mt-auto pt-3 pb-4 shadow-[0_-12px_16px_-12px_var(--hair)] ${look.bar}` : ""
          }`}
        >
          {view === "chat" && <NewMessagesButton sessionId={agent.session?.id ?? null} />}
          <AskWaitingNotice
            sessionId={agent.session?.id ?? null}
            asking={agent.permission ? (agent.permission.toolName === ASK_USER_QUESTION ? "question" : "tool") : null}
            onJump={(index) => jumpToWaiting(cardRef.current, index)}
          />
          <QuickReply
            terminalHandle={terminalHandle}
            working={agent.state === "working"}
            cwd={agent.worktreePath}
            currentSessionId={agent.session?.id ?? null}
          />
          <div className="flex flex-wrap items-center gap-2 px-1">
            <span className="inline-flex items-center">
              <ModelPicker terminalHandle={terminalHandle} model={agent.model} />
              <EffortPicker terminalHandle={terminalHandle} effort={agent.effort} />
            </span>
            <PermissionModeBadge mode={agent.permissionMode} />
            {agent.context && (
              <span data-context-percent className="text-[12px] text-muted tabular-nums" title={contextLabel(agent.context).title}>
                컨텍스트 {contextLabel(agent.context).text}
              </span>
            )}
          </div>
        </div>
      )}

      {chatLayout === "box" && filesFooter}
    </article>
  );
}
