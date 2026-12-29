"use client";

import { startTransition, use, useActionState, useEffect, useRef, useState } from "react";
import { StateBadge } from "@/client/entities/agent";
import { postAction } from "@/client/shared/api/actions";
import { formatClock, plainMessage } from "@/client/shared/lib/format";
import { toastError } from "@/client/shared/model/toastStore";
import { restoreUnsent } from "@/client/shared/lib/restoreUnsent";
import { appendDictation, DictationButton } from "@/client/shared/ui/DictationButton";
import type { AgentCard } from "@/common/board/types";
import { visibleAnswer } from "@/common/intentDiff/fixMark";
import type { AskAnchor, AskAttachment, AskFix, AskThread } from "@/common/intentDiff/types";
import { askPayload, attachmentKey, attachmentLabel, questionParts, sessionMessage, type PanelAttachment } from "../model/panelAttachment";
import { claimLaunches, clearAttachments, closeTab, detach, openTab, setTabTarget, setTarget, type PanelTab, type PanelTabs, type PanelTarget } from "../model/panelTabs";
import { AskBoardContext, type AskBoard } from "../model/useAskBoard";
import { AnswerMarkdown } from "./AnswerMarkdown";
import { SessionConversation } from "./SessionConversation";

const REVIEW_QUESTION = "이 코드를 리뷰해 줘. 버그, 놓친 경우, 더 단순하게 쓸 수 있는 곳을 짚어 줘.";
const PREVIEW_LINES = 4;
const NEW_SESSION = "new-session";
const ASK = "ask";

/** What the window shows now; it rides along with the next message unless the tab carries its own attachments. */
export interface ScreenContent {
  /** Same key as the attachment it loads, so a pick of the same thing hides it. */
  key: string;
  label: string;
  detail: string | null;
  load: () => Promise<PanelAttachment>;
}

interface AskPanelProps {
  /** Null for an agent that works on something other than a folder: no new session, review or terminal there. */
  worktreePath: string | null;
  /** Sessions it can send to, each with a terminal to type into. */
  sessions: AgentCard[];
  tabs: PanelTabs;
  onTabs: (update: (tabs: PanelTabs) => PanelTabs) => void;
  screen: ScreenContent | null;
  /** Changes each time the input should take the cursor (⌘E). */
  focusKey: number;
  onClose: () => void;
}

function baseName(file: string): string {
  return file.split("/").pop() ?? file;
}

function rangeText(anchor: AskAnchor): string {
  const name = baseName(anchor.file);
  return anchor.startLine === anchor.endLine ? `${name}:${anchor.startLine}` : `${name}:${anchor.startLine}–${anchor.endLine}`;
}

function titleOf(thread: AskThread): string {
  const [first] = thread.turns;
  return first ? questionParts(first.question).text : thread.label;
}

/** Turns saved before attachments carry no anchors; the first one was always about the thread's lines. */
function anchorsOf(thread: AskThread, index: number): AskAnchor[] {
  return thread.turns[index]?.anchors ?? (index === 0 && thread.anchor ? [thread.anchor] : []);
}

function fixLabel(fix: AskFix): string {
  return fix.done ? "고침" : "고칠 것";
}

/**
 * What a new conversation needs to pick up where a long or lost one stopped: the agreed fixes, and every piece of
 * code the old one was about. The new session reads the files itself, so the code goes as locations only.
 */
function carryOver(thread: AskThread, fixes: AskFix[]): { question: string; attachments: AskAttachment[] } {
  const seen = new Set<string>();
  const anchors = thread.turns
    .flatMap((_turn, index) => anchorsOf(thread, index))
    .filter((anchor) => {
      const key = `${anchor.file}:${anchor.startLine}-${anchor.endLine}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return {
    question: [
      "이전 대화에서 고치기로 합의한 것을 이어서 진행해요.",
      "",
      ...fixes.map((fix, index) => `${index + 1}. [${fixLabel(fix)}] ${fix.text}`),
      "",
      "붙인 위치는 이전 대화에서 본 코드예요. 남은 것부터 이어서 도와줘.",
    ].join("\n"),
    attachments: anchors.map((anchor) => ({ anchor, context: { label: anchor.file, planItem: null, intents: [], diff: "" } })),
  };
}

function sessionTitle(agent: AgentCard): string {
  const text = agent.session?.title ?? agent.prompt ?? plainMessage(agent.lastMessage);
  return text ? text.slice(0, 40) : agent.id;
}

function tabTitle(tab: PanelTab, threads: AskThread[], sessions: AgentCard[]): string {
  const { target } = tab;
  if (target.kind === "session") {
    const agent = sessions.find((item) => item.id === target.agentId);
    return agent ? sessionTitle(agent) : "끝난 세션";
  }
  if (target.kind === "new-session" || target.kind === "launching") return "새 세션";
  const thread = target.threadId ? threads.find((item) => item.id === target.threadId) : null;
  return thread ? titleOf(thread) : "새 대화";
}

function targetValue(target: PanelTarget): string {
  return target.kind === "session" ? target.agentId : target.kind === "new-session" || target.kind === "launching" ? NEW_SESSION : ASK;
}

/**
 * The window's one place for talking to an agent, like a browser agent's side panel: conversations sit in tabs,
 * each tab sends either to an ask conversation or to a running session, and what is on screen rides along.
 */
export function AskPanel({ worktreePath, sessions, tabs: storedTabs, onTabs: writeTabs, screen, focusKey, onClose }: AskPanelProps) {
  const board = use(AskBoardContext);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [dismissedScreen, setDismissedScreen] = useState<string | null>(null);
  // Once a launched session shows up, its tab talks to it; the stored tabs learn that with the next change.
  const tabs = claimLaunches(storedTabs, sessions);
  const onTabs = (update: (state: PanelTabs) => PanelTabs) => writeTabs((state) => update(claimLaunches(state, sessions)));

  if (!board) return null;

  const threads = board.threads.toSorted((left, right) => right.updatedAt - left.updatedAt);
  const tab = tabs.tabs.find((item) => item.id === tabs.activeId) ?? tabs.tabs[0];
  if (!tab) return null;
  const { target } = tab;
  const changeDraft = (change: (current: string) => string) => setDrafts((all) => ({ ...all, [tab.id]: change(all[tab.id] ?? "") }));
  const thread = target.kind === "ask" && target.threadId ? (threads.find((item) => item.id === target.threadId) ?? null) : null;
  const agent = target.kind === "session" ? (sessions.find((item) => item.id === target.agentId) ?? null) : null;
  const waitingForLaunch = target.kind === "launching";
  const threadMissing = target.kind === "ask" && target.threadId !== null && thread === null;
  const sessionGone = target.kind === "session" && agent === null;
  const screenShown =
    screen !== null && tab.attachments.length === 0 && screen.key !== dismissedScreen;

  const showThread = (threadId: string | null) => onTabs((state) => setTarget(state, { kind: "ask", threadId }));

  const send = async (question: string) => {
    const attachments = [...tab.attachments, ...(screenShown ? [await screen.load()] : [])];
    if (target.kind === "session") {
      if (!agent?.terminalHandle) throw new Error("이 세션의 터미널을 찾지 못했어요. 보낼 곳을 다시 골라 주세요.");
      await postAction({ type: "send-prompt", terminalHandle: agent.terminalHandle, text: sessionMessage(question, attachments) });
      onTabs(clearAttachments);
      return;
    }
    if (target.kind === "new-session" && worktreePath !== null) {
      const baseline = sessions.map((item) => item.id);
      const prompt = sessionMessage(question, attachments);
      await postAction({ type: "launch-agent", worktreePath, prompt });
      onTabs((state) => clearAttachments(setTabTarget(state, tab.id, { kind: "launching", baseline, prompt })));
      return;
    }
    const payload = askPayload(question, attachments);
    if (thread) {
      await board.ask({ question: payload.question, threadId: thread.id, attachments: payload.code }, () => onTabs(clearAttachments));
      return;
    }
    const [first] = payload.code;
    const writerSessionId = first ? board.writerOf(first.anchor.file, first.anchor.startLine, first.anchor.endLine) : null;
    await board.ask({ question: payload.question, attachments: payload.code, writerSessionId, fresh: false }, (started) => {
      onTabs((state) => clearAttachments(setTarget(state, { kind: "ask", threadId: started.id })));
    });
  };

  const carry = async (from: AskThread, fixes: AskFix[]) => {
    try {
      await board.ask({ ...carryOver(from, fixes), writerSessionId: null, fresh: true }, (started) => showThread(started.id));
    } catch (error) {
      toastError("ask carry", error, { threadId: from.id });
    }
  };

  const chips: Chip[] = [
    ...tab.attachments.map((attachment) => {
      const key = attachmentKey(attachment);
      return {
        key,
        label: attachmentLabel(attachment),
        detail: attachment.kind === "lines" ? attachment.pick.anchor.file : null,
        preview: attachment.kind === "lines" ? attachment.pick.context.diff : null,
        onRemove: () => onTabs((state) => detach(state, key)),
      };
    }),
    ...(screenShown
      ? [{ key: screen.key, label: screen.label, detail: screen.detail, preview: null, onRemove: () => setDismissedScreen(screen.key) }]
      : []),
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative flex items-center gap-1 border-b border-hair px-1.5 py-1">
        <div role="tablist" aria-label="대화 탭" className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
          {tabs.tabs.map((item) => {
            const title = tabTitle(item, threads, sessions);
            const selected = item.id === tab.id;
            return (
              <div
                key={item.id}
                className={`group flex max-w-40 shrink-0 items-center rounded-md text-[12px] ${selected ? "bg-tint font-semibold text-fg" : "text-muted hover:bg-tint hover:text-fg"}`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onTabs((state) => ({ ...state, activeId: item.id }))}
                  className="min-w-0 truncate py-1 pr-1 pl-2 text-left"
                >
                  {title}
                </button>
                <button
                  type="button"
                  aria-label={`${title} 탭 닫기`}
                  onClick={() => onTabs((state) => closeTab(state, item.id, crypto.randomUUID()))}
                  className={`px-1 leading-none text-muted hover:text-fg ${selected ? "" : "invisible group-hover:visible"}`}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          aria-label="새 탭"
          title="새 탭 (⌘⇧E)"
          onClick={() => onTabs((state) => openTab(state, crypto.randomUUID()))}
          className="rounded-md px-2 py-1 text-[13px] leading-none text-muted hover:bg-tint hover:text-fg"
        >
          ✎
        </button>
        <button
          type="button"
          aria-label="대화 기록"
          aria-expanded={historyOpen}
          disabled={threads.length === 0}
          onClick={() => setHistoryOpen(!historyOpen)}
          className="rounded-md px-2 py-1 text-[12px] leading-none text-muted hover:bg-tint hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent"
        >
          ☰
        </button>
        <button
          type="button"
          aria-label="에이전트 패널 닫기"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-[16px] leading-none text-muted hover:bg-tint hover:text-fg"
        >
          ×
        </button>
        {historyOpen && (
          <div
            role="menu"
            aria-label="대화"
            className="absolute inset-x-2 top-full z-20 mt-1 flex max-h-80 flex-col overflow-y-auto rounded-lg border border-hair bg-bg p-1 shadow-lg"
          >
            {threads.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  showThread(item.id);
                  setHistoryOpen(false);
                }}
                className={`flex flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-tint ${item.id === thread?.id ? "bg-tint" : ""}`}
              >
                <span className="line-clamp-1 text-[12px] font-semibold">{titleOf(item)}</span>
                <span className="text-[11px] text-muted">
                  {item.anchor ? `${rangeText(item.anchor)} · ` : ""}
                  {formatClock(item.updatedAt)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3">
        {waitingForLaunch ? (
          <p className="m-auto text-center text-[12px] text-muted">새 세션이 뜨기를 기다리는 중이에요. 뜨면 이 탭에서 바로 이어 가요.</p>
        ) : agent ? (
          <SessionConversation key={agent.id} agent={agent} />
        ) : threadMissing ? (
          <p className="m-auto text-center text-[12px] text-muted">대화를 불러오는 중이에요. 계속 안 보이면 새 탭을 열어 주세요.</p>
        ) : target.kind === "session" ? (
          <p className="m-auto text-center text-[12px] text-muted">이 세션은 끝났어요. 아래에서 보낼 곳을 다시 골라 주세요.</p>
        ) : thread ? (
          <Conversation thread={thread} board={board} aboutCode={worktreePath !== null} onCarry={(fixes) => void carry(thread, fixes)} />
        ) : (
          <p className="m-auto text-center text-[12px] text-muted">
            {target.kind === "new-session" ? "첫 요청을 보내면 이 워크트리에서 새 세션이 떠요." : "무엇이든 물어보세요. 지금 보는 화면이 저절로 붙어요."}
          </p>
        )}
      </div>
      <Composer
        key={tab.id}
        text={drafts[tab.id] ?? ""}
        onText={changeDraft}
        chips={chips}
        focusKey={focusKey}
        disabled={waitingForLaunch || threadMissing || sessionGone}
        placeholder={
          target.kind === "ask"
            ? "에이전트에게 물어보세요 (↵ 보내기 · ⇧↵ 줄 바꿈)"
            : agent?.state === "working"
              ? "작업 중이에요 · 보내면 다음 차례로 줄 서요"
              : target.kind === "new-session"
                ? "새 세션에 줄 첫 요청 (↵ 보내기)"
                : "세션에게 말하기 (↵ 보내기 · ⇧↵ 줄 바꿈)"
        }
        targetPicker={
          <span className="flex min-w-0 items-center gap-1.5">
            <select
              aria-label="보낼 곳"
              value={targetValue(target)}
              onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                const value = event.target.value;
                onTabs((state) =>
                  setTarget(
                    state,
                    value === ASK ? { kind: "ask", threadId: null } : value === NEW_SESSION ? { kind: "new-session" } : { kind: "session", agentId: value },
                  ),
                );
              }}
              className="max-w-44 min-w-28 truncate rounded-md bg-tint px-1.5 py-0.5 text-[12px] outline-none"
            >
              <option value={ASK}>{worktreePath === null ? "에이전트" : "질문"}</option>
              {sessions.map((item) => (
                <option key={item.id} value={item.id}>
                  세션 · {sessionTitle(item)}
                </option>
              ))}
              {target.kind === "session" && !agent && <option value={target.agentId}>끝난 세션</option>}
              {worktreePath !== null && <option value={NEW_SESSION}>새 세션 시작</option>}
            </select>
            {agent && <StateBadge agent={agent} />}
          </span>
        }
        reviewable={worktreePath !== null}
        onSend={send}
      />
    </div>
  );
}

interface ConversationProps {
  thread: AskThread;
  board: AskBoard;
  aboutCode: boolean;
  /** Opens a new conversation that picks up these fixes. */
  onCarry: (fixes: AskFix[]) => void;
}

function Conversation({ thread, board, aboutCode, onCarry }: ConversationProps) {
  const live = board.live[thread.id];
  const last = thread.turns.at(-1);
  const waiting = last?.answer === null && last.error === null;
  const fixes = thread.turns.findLast((turn) => turn.fixes !== undefined)?.fixes ?? [];
  const continueInTerminal = () => {
    postAction({
      type: "resume-session",
      sessionId: thread.sessionId,
      cwd: thread.cwd,
      title: `질문 · ${thread.label}`,
    }).catch((failure: unknown) => toastError("ask resume", failure));
  };
  return (
    <div className="flex flex-col gap-4">
      {thread.turns.map((turn, index) => {
        const { text, screens } = questionParts(turn.question);
        const attached = [
          ...anchorsOf(thread, index).map((anchor) => ({ key: `${anchor.file}:${anchor.startLine}`, label: rangeText(anchor) })),
          ...screens.map((label) => ({ key: label, label })),
        ];
        return (
          <div key={turn.askedAt} className="flex flex-col gap-1.5">
            <div className="flex max-w-[90%] flex-col items-end gap-1 self-end">
              {attached.length > 0 && (
                <div className="flex flex-wrap justify-end gap-1">
                  {attached.map(({ key, label }) => (
                    <span key={key} className="rounded bg-tint px-1.5 py-0.5 font-mono text-[11px] text-muted">
                      {label}
                    </span>
                  ))}
                </div>
              )}
              <p className="rounded-xl bg-tint-2 px-3 py-1.5 text-[13px] whitespace-pre-wrap">{text}</p>
            </div>
            {turn.answer !== null ? (
              <>
                <AnswerMarkdown text={turn.answer} />
                {turn.fixes && turn.fixes.length > 0 && (
                  <ul aria-label="고치기로 한 것" className="flex flex-col gap-1 rounded-lg border border-hair px-2.5 py-2 text-[12px]">
                    {turn.fixes.map((fix) => (
                      <li key={fix.text} className="flex items-start gap-2">
                        <span
                          className={`shrink-0 rounded px-1.5 py-px text-[11px] font-semibold ${fix.done ? "bg-tint-2 text-fg" : "bg-tint text-muted"}`}
                        >
                          {fixLabel(fix)}
                        </span>
                        <span>{fix.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : turn.error !== null ? (
              <p className="text-[12px] text-accent">답을 받지 못했어요: {turn.error}</p>
            ) : index === thread.turns.length - 1 && live ? (
              <div className="text-[13px] leading-[1.6]">
                {live.tools.length > 0 && <p className="mb-1 font-mono text-[11px] text-muted">{live.tools.at(-1)}</p>}
                {live.text ? <AnswerMarkdown text={visibleAnswer(live.text)} live /> : <p className="text-[12px] text-muted">{aboutCode ? "세션 기록을 읽는 중…" : "화면을 보는 중…"}</p>}
              </div>
            ) : (
              <p className="text-[12px] text-muted">
                답을 기다리는 중이에요.{" "}
                <button type="button" onClick={board.reload} className="underline decoration-faint underline-offset-[3px] hover:text-fg">
                  다시 읽기
                </button>
              </p>
            )}
          </div>
        );
      })}
      {!waiting && (
        <div className="flex flex-wrap gap-3 text-[12px]">
          {fixes.length > 0 && (
            <button type="button" onClick={() => onCarry(fixes)} className="rounded-full border border-hair px-2.5 py-0.5 text-muted hover:text-fg">
              표시 들고 새 대화
            </button>
          )}
          {aboutCode && (
            <button type="button" onClick={continueInTerminal} className="text-muted underline decoration-faint underline-offset-[3px] hover:text-fg">
              터미널에서 이어 가기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface Chip {
  key: string;
  label: string;
  /** The full path or a second line under the label; null when the label says it all. */
  detail: string | null;
  /** The picked lines; null for anything else. */
  preview: string | null;
  onRemove: () => void;
}

interface ComposerProps {
  text: string;
  onText: (change: (current: string) => string) => void;
  chips: Chip[];
  focusKey: number;
  disabled: boolean;
  placeholder: string;
  targetPicker: React.ReactNode;
  /** Whether what is attached can be code to review. */
  reviewable: boolean;
  onSend: (question: string) => Promise<void>;
}

interface Submission {
  question: string;
  typed: boolean;
}

function Composer({ text, onText, chips, focusKey, disabled, placeholder, targetPicker, reviewable, onSend }: ComposerProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [failure, dispatch, pending] = useActionState(async (_previous: string | null, { question, typed }: Submission): Promise<string | null> => {
    try {
      await onSend(question);
      return null;
    } catch (error) {
      if (typed) onText((current) => restoreUnsent(current, question));
      toastError("ask", error);
      return error instanceof Error ? error.message : String(error);
    }
  }, null);
  const submit = (question: string) => {
    if (!question || pending || disabled) return;
    const typed = question === text.trim();
    if (typed) onText(() => "");
    startTransition(() => dispatch({ question, typed }));
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, [focusKey]);

  return (
    <div className="flex flex-col gap-2 border-t border-hair p-2.5">
      {chips.length > 0 && (
        <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
          {chips.map((chip) => (
            <div key={chip.key} className="flex flex-col gap-1 rounded-lg border border-hair px-2.5 py-1.5">
              <div className="flex items-center gap-2 text-[12px]">
                <span className="truncate font-mono font-semibold">{chip.label}</span>
                {chip.detail && <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{chip.detail}</span>}
                <button type="button" aria-label={`${chip.label} 빼기`} onClick={chip.onRemove} className="ml-auto text-muted hover:text-fg">
                  ×
                </button>
              </div>
              {chip.preview && (
                <pre className="max-h-20 overflow-hidden font-mono text-[11px] leading-[1.5] text-muted">
                  {chip.preview.split("\n").slice(0, PREVIEW_LINES).join("\n")}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
      <textarea
        ref={inputRef}
        aria-label="에이전트에게 묻기"
        value={text}
        disabled={disabled}
        onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => onText(() => event.target.value)}
        onKeyDown={(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit(text.trim());
        }}
        rows={3}
        placeholder={placeholder}
        className="w-full resize-none rounded-md bg-transparent px-1 py-1 font-sans text-[13px] leading-[1.5] outline-none"
      />
      {failure && !pending && <p className="px-1 text-[12px] text-accent">{failure}</p>}
      <div className="flex items-center gap-2 text-[12px]">
        {targetPicker}
        {reviewable && (
          <button
            type="button"
            disabled={chips.length === 0 || pending || disabled}
            onClick={() => submit(REVIEW_QUESTION)}
            className="shrink-0 rounded-full border border-hair px-2.5 py-0.5 text-muted hover:text-fg disabled:opacity-40"
          >
            리뷰해 줘
          </button>
        )}
        <span className="flex-1" />
        <DictationButton onText={(spoken) => onText((current) => appendDictation(current, spoken))} />
        <button
          type="button"
          onClick={() => submit(text.trim())}
          disabled={!text.trim() || pending || disabled}
          className="shrink-0 rounded-full bg-fg px-3 py-1 font-semibold text-bg disabled:opacity-40"
        >
          {pending ? "보내는 중…" : "보내기"}
        </button>
      </div>
    </div>
  );
}
