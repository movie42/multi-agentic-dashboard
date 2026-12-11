"use client";

import { startTransition, use, useActionState, useState } from "react";
import { postAction } from "@/client/shared/api/actions";
import { formatClock } from "@/client/shared/lib/format";
import { toastError } from "@/client/shared/model/toastStore";
import { appendDictation, DictationButton } from "@/client/shared/ui/DictationButton";
import { visibleAnswer } from "@/common/intentDiff/fixMark";
import type { AskAnchor, AskAttachment, AskFix, AskThread } from "@/common/intentDiff/types";
import type { AskPick } from "../model/askPanel";
import { AskBoardContext, type AskBoard } from "../model/useAskBoard";
import { AnswerMarkdown } from "./AnswerMarkdown";

const REVIEW_QUESTION = "이 코드를 리뷰해 줘. 버그, 놓친 경우, 더 단순하게 쓸 수 있는 곳을 짚어 줘.";
const PREVIEW_LINES = 4;

interface AskPanelProps {
  /** The lines dragged in editors, one per file in drag order; all of them go with the next question. */
  picks: AskPick[];
  /** Takes one file's lines off the next question. */
  onRemovePick: (file: string) => void;
  /** Empties the attachments once a question took them. */
  onClearPicks: () => void;
  /** The conversation to show, from a '질문 N' link elsewhere in the window. */
  focusId: string | null;
  /** The open file, relative to the worktree; attached when nothing is dragged. Null when no file tab is active. */
  currentFile: string | null;
  /** Reads a whole file into an attachment, when the open file is sent. */
  loadFile: (file: string) => Promise<AskPick>;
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
  return thread.turns[0]?.question ?? thread.label;
}

/** Turns saved before attachments carry no anchors; the first one was always about the thread's lines. */
function anchorsOf(thread: AskThread, index: number): AskAnchor[] {
  return thread.turns[index]?.anchors ?? (index === 0 ? [thread.anchor] : []);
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

/**
 * The window's one place for asking an agent, like a browser agent's chat panel: conversations are not tied to a file,
 * and whatever code is in front of the reader now rides along with the next message.
 */
export function AskPanel({ picks, onRemovePick, onClearPicks, focusId, currentFile, loadFile, onClose }: AskPanelProps) {
  const board = use(AskBoardContext);
  // undefined follows the newest conversation; null is a new one not started yet.
  const [chosen, setChosen] = useState<string | null | undefined>(focusId ?? undefined);
  const [seenFocus, setSeenFocus] = useState(focusId);
  if (focusId !== seenFocus) {
    setSeenFocus(focusId);
    if (focusId) setChosen(focusId);
  }
  const [listOpen, setListOpen] = useState(false);
  const [removedFile, setRemovedFile] = useState<string | null>(null);
  if (!board) return null;

  const threads = board.threads.toSorted((left, right) => right.updatedAt - left.updatedAt);
  const activeId = chosen === undefined ? (threads[0]?.id ?? null) : chosen;
  const active = threads.find((thread) => thread.id === activeId) ?? null;
  const fileAttached = picks.length === 0 && currentFile !== null && removedFile !== currentFile;

  const send = async (question: string) => {
    const attachments = picks.length > 0 ? picks : fileAttached && currentFile ? [await loadFile(currentFile)] : [];
    if (active) {
      await board.ask({ question, threadId: active.id, attachments }, () => onClearPicks());
      return;
    }
    const [first] = attachments;
    if (!first) throw new Error("붙일 코드가 없어요. 편집기에서 줄을 드래그하거나 파일을 열어 주세요.");
    const writerSessionId = board.writerOf(first.anchor.file, first.anchor.startLine, first.anchor.endLine);
    await board.ask({ question, attachments, writerSessionId, fresh: false }, (thread) => {
      setChosen(thread.id);
      onClearPicks();
    });
  };

  const carry = async (thread: AskThread, fixes: AskFix[]) => {
    try {
      await board.ask({ ...carryOver(thread, fixes), writerSessionId: null, fresh: true }, (started) => setChosen(started.id));
    } catch (error) {
      toastError("ask carry", error, { threadId: thread.id });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative flex items-center gap-1 border-b border-hair px-2 py-1.5">
        <button
          type="button"
          aria-label="대화 목록"
          aria-expanded={listOpen}
          disabled={threads.length === 0}
          onClick={() => setListOpen(!listOpen)}
          className="flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold hover:bg-tint disabled:hover:bg-transparent"
        >
          <span className="truncate">{active ? titleOf(active) : "새 대화"}</span>
          {threads.length > 0 && (
            <span aria-hidden className="text-[10px] text-muted">
              ▾
            </span>
          )}
        </button>
        <span className="flex-1" />
        <button
          type="button"
          aria-label="새 대화"
          title="새 대화"
          onClick={() => {
            setChosen(null);
            setListOpen(false);
          }}
          className="rounded-md px-2 py-1 text-[13px] leading-none text-muted hover:bg-tint hover:text-fg"
        >
          ✎
        </button>
        <button
          type="button"
          aria-label="에이전트 패널 닫기"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-[16px] leading-none text-muted hover:bg-tint hover:text-fg"
        >
          ×
        </button>
        {listOpen && (
          <div
            role="menu"
            aria-label="대화"
            className="absolute inset-x-2 top-full z-20 mt-1 flex max-h-80 flex-col overflow-y-auto rounded-lg border border-hair bg-bg p-1 shadow-lg"
          >
            {threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setChosen(thread.id);
                  setListOpen(false);
                }}
                className={`flex flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-tint ${thread.id === activeId ? "bg-tint" : ""}`}
              >
                <span className="line-clamp-1 text-[12px] font-semibold">{titleOf(thread)}</span>
                <span className="text-[11px] text-muted">
                  {rangeText(thread.anchor)} · {formatClock(thread.updatedAt)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3">
        {active ? (
          <Conversation thread={active} board={board} onCarry={(fixes) => void carry(active, fixes)} />
        ) : (
          <p className="m-auto text-center text-[12px] text-muted">코드에 대해 무엇이든 물어보세요.</p>
        )}
      </div>
      <Composer
        key={activeId ?? "new"}
        attachments={
          picks.length > 0
            ? picks.map((pick) => ({
                label: rangeText(pick.anchor),
                path: pick.anchor.file,
                preview: pick.context.diff,
                onRemove: () => onRemovePick(pick.anchor.file),
              }))
            : fileAttached && currentFile
              ? [
                  {
                    label: baseName(currentFile),
                    path: currentFile,
                    preview: null,
                    onRemove: () => setRemovedFile(currentFile),
                  },
                ]
              : []
        }
        onSend={send}
      />
    </div>
  );
}

interface ConversationProps {
  thread: AskThread;
  board: AskBoard;
  /** Opens a new conversation that picks up these fixes. */
  onCarry: (fixes: AskFix[]) => void;
}

function Conversation({ thread, board, onCarry }: ConversationProps) {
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
        const attached = anchorsOf(thread, index);
        return (
          <div key={turn.askedAt} className="flex flex-col gap-1.5">
            <div className="flex max-w-[90%] flex-col items-end gap-1 self-end">
              {attached.length > 0 && (
                <div className="flex flex-wrap justify-end gap-1">
                  {attached.map((anchor) => (
                    <span key={`${anchor.file}:${anchor.startLine}`} className="rounded bg-tint px-1.5 py-0.5 font-mono text-[11px] text-muted">
                      {rangeText(anchor)}
                    </span>
                  ))}
                </div>
              )}
              <p className="rounded-xl bg-tint-2 px-3 py-1.5 text-[13px] whitespace-pre-wrap">{turn.question}</p>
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
                {live.text ? <AnswerMarkdown text={visibleAnswer(live.text)} live /> : <p className="text-[12px] text-muted">세션 기록을 읽는 중…</p>}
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
          <button type="button" onClick={continueInTerminal} className="text-muted underline decoration-faint underline-offset-[3px] hover:text-fg">
            터미널에서 이어 가기
          </button>
        </div>
      )}
    </div>
  );
}

interface Attachment {
  label: string;
  path: string;
  /** The dragged lines; null for a whole open file. */
  preview: string | null;
  onRemove: () => void;
}

interface ComposerProps {
  attachments: Attachment[];
  onSend: (question: string) => Promise<void>;
}

function Composer({ attachments, onSend }: ComposerProps) {
  const [text, setText] = useState("");
  const [failure, dispatch, pending] = useActionState(async (_previous: string | null, question: string): Promise<string | null> => {
    try {
      await onSend(question);
      return null;
    } catch (error) {
      toastError("ask", error);
      return error instanceof Error ? error.message : String(error);
    }
  }, null);
  const submit = (question: string) => {
    if (!question || pending) return;
    if (question === text.trim()) setText("");
    startTransition(() => dispatch(question));
  };

  return (
    <div className="flex flex-col gap-2 border-t border-hair p-2.5">
      {attachments.length > 0 ? (
        <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
          {attachments.map((attachment) => (
            <div key={attachment.path} className="flex flex-col gap-1 rounded-lg border border-hair px-2.5 py-1.5">
              <div className="flex items-center gap-2 text-[12px]">
                <span className="font-mono font-semibold">{attachment.label}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{attachment.path}</span>
                <button type="button" aria-label={`${attachment.label} 빼기`} onClick={attachment.onRemove} className="text-muted hover:text-fg">
                  ×
                </button>
              </div>
              {attachment.preview && (
                <pre className="max-h-20 overflow-hidden font-mono text-[11px] leading-[1.5] text-muted">
                  {attachment.preview.split("\n").slice(0, PREVIEW_LINES).join("\n")}
                </pre>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="px-1 text-[12px] text-muted">편집기에서 줄을 드래그하거나 파일을 열면 여기에 붙어요.</p>
      )}
      <textarea
        aria-label="에이전트에게 묻기"
        value={text}
        onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setText(event.target.value)}
        onKeyDown={(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit(text.trim());
        }}
        rows={3}
        placeholder="에이전트에게 물어보세요 (⌘↵ 보내기)"
        className="w-full resize-none rounded-md bg-transparent px-1 py-1 font-sans text-[13px] leading-[1.5] outline-none"
      />
      {failure && !pending && <p className="px-1 text-[12px] text-accent">{failure}</p>}
      <div className="flex items-center gap-2 text-[12px]">
        <button
          type="button"
          disabled={attachments.length === 0 || pending}
          onClick={() => submit(REVIEW_QUESTION)}
          className="rounded-full border border-hair px-2.5 py-0.5 text-muted hover:text-fg disabled:opacity-40"
        >
          리뷰해 줘
        </button>
        <span className="flex-1" />
        <DictationButton onText={(spoken) => setText(appendDictation(text, spoken))} />
        <button
          type="button"
          onClick={() => submit(text.trim())}
          disabled={!text.trim() || pending}
          className="rounded-full bg-fg px-3 py-1 font-semibold text-bg disabled:opacity-40"
        >
          {pending ? "보내는 중…" : "보내기"}
        </button>
      </div>
    </div>
  );
}
