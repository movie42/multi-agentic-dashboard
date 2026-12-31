"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { isAsking, type AskThread } from "@/common/bots/ask";
import { askAboutPassage, botAsksQueryOptions, botKeys, draftAskConclusion, followUpAsk, sendAskConclusion } from "@/client/entities/runner";
import { ChatStepAddon } from "@/client/shared/lib/chatStepAddon";
import { formatClock } from "@/client/shared/lib/format";
import { pasteMarkdown } from "@/client/shared/lib/pasteMarkdown";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { Markdown } from "@/client/shared/ui/Markdown";
import { PendingButton } from "@/client/shared/ui/PendingButton";

/** A passage the person dragged over, waiting for their question. */
interface Passage {
  segmentId: string;
  messageId: string;
  quote: string;
}

interface Offer extends Passage {
  x: number;
  y: number;
}

/** An answer the pointer rests on, offered whole; the spot is the answer's top right corner inside the layer. */
interface Hover extends Passage {
  top: number;
  right: number;
}

const WHOLE_ANSWER_CHARS = 1000;

const FOLD_MARK = "shrink-0 text-faint transition-transform";
const SMALL_BUTTON = "rounded-full bg-fg px-3 py-1 text-[12px] leading-none font-semibold text-bg hover:opacity-85 disabled:opacity-40";
const QUIET_BUTTON = "text-[12px] font-semibold text-muted underline decoration-faint underline-offset-[3px] hover:text-fg";
const FIELD = "w-full resize-y rounded-[10px] bg-tint px-3 py-2 text-[13px] outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

/** The answer under the pointer, as a passage of its whole text placed against the layer. */
function hoverIn(layer: HTMLElement, target: EventTarget, liveSegmentId: string | null): Hover | null {
  const message = target instanceof Element ? target.closest<HTMLElement>('[data-step-kind="text"]') : null;
  if (!message || !layer.contains(message) || !message.dataset.step) return null;
  const segmentId = message.closest<HTMLElement>("[data-segment]")?.dataset.segment ?? liveSegmentId;
  const quote = message.firstElementChild?.textContent?.trim().slice(0, WHOLE_ANSWER_CHARS) ?? "";
  if (!segmentId || !quote) return null;
  const box = message.getBoundingClientRect();
  const frame = layer.getBoundingClientRect();
  return { segmentId, messageId: message.dataset.step, quote, top: box.top - frame.top, right: frame.right - box.right };
}

/** The passage the current selection covers, if it lies inside one chat message of this layer. */
function passageIn(layer: HTMLElement, liveSegmentId: string | null): Offer | null {
  const selection = window.getSelection();
  const quote = selection?.toString().trim() ?? "";
  const anchor = selection?.anchorNode ?? null;
  const start = anchor instanceof Element ? anchor : (anchor?.parentElement ?? null);
  const message = start?.closest<HTMLElement>("[data-step]") ?? null;
  if (!quote || !message || !layer.contains(message) || !message.dataset.step) return null;
  const segmentId = message.closest<HTMLElement>("[data-segment]")?.dataset.segment ?? liveSegmentId;
  if (!segmentId) return null;
  const rect = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).getBoundingClientRect?.() : undefined;
  return { segmentId, messageId: message.dataset.step, quote, x: rect?.left ?? 0, y: rect?.bottom ?? 0 };
}

interface AskLayerProps {
  botId: string;
  /** The conversation the bot is on now; messages outside any past conversation belong to it. */
  liveSegmentId: string | null;
  /**
   * The layer holds the live session card and reaches down to the window's bottom edge, so the card's answer box
   * stays on that edge: the page drops its bottom padding while this layer is on it.
   */
  fillsWindow?: boolean;
  children: React.ReactNode;
}

/**
 * Side questions on a bot's chat: dragging over a message offers 물어보기, and every thread hangs folded under the
 * message it asked about. Threads run apart from the bot's conversation until a conclusion is sent over.
 */
export function AskLayer({ botId, liveSegmentId, fillsWindow = false, children }: AskLayerProps) {
  const threads = useQuery(botAsksQueryOptions(botId)).data ?? [];
  const layerRef = useRef<HTMLDivElement>(null);
  const offerRef = useRef<HTMLButtonElement>(null);
  const hoverRef = useRef<HTMLButtonElement>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [asking, setAsking] = useState<Passage | null>(null);

  useLayoutEffect(() => {
    // The offer sits where the selection ends; a class cannot know that spot, so it is handed over as variables.
    offerRef.current?.style.setProperty("--offer-x", `${offer?.x ?? 0}px`);
    offerRef.current?.style.setProperty("--offer-y", `${(offer?.y ?? 0) + 6}px`);
  }, [offer]);

  useLayoutEffect(() => {
    hoverRef.current?.style.setProperty("--hover-top", `${hover?.top ?? 0}px`);
    hoverRef.current?.style.setProperty("--hover-right", `${hover?.right ?? 0}px`);
  }, [hover]);

  const onMouseUp = () => {
    const layer = layerRef.current;
    setOffer(layer ? passageIn(layer, liveSegmentId) : null);
  };

  const onMouseOver = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Node && hoverRef.current?.contains(event.target)) return;
    const layer = layerRef.current;
    const next = layer ? hoverIn(layer, event.target, liveSegmentId) : null;
    setHover((current) => (current?.messageId === next?.messageId ? current : next));
  };

  const askAbout = (passage: Passage) => {
    setAsking({ segmentId: passage.segmentId, messageId: passage.messageId, quote: passage.quote });
    setOffer(null);
    setHover(null);
    window.getSelection()?.removeAllRanges();
  };

  const addon = (stepId: string) => {
    const mine = threads.filter((thread) => thread.messageId === stepId);
    const composing = asking?.messageId === stepId ? asking : null;
    if (mine.length === 0 && !composing) return null;
    return (
      <div className="flex flex-col gap-0.5">
        {mine.map((thread) => (
          <BubbleThread key={thread.id} botId={botId} thread={thread} />
        ))}
        {composing && <AskComposer botId={botId} passage={composing} onDone={() => setAsking(null)} />}
      </div>
    );
  };

  return (
    <div
      ref={layerRef}
      onMouseUp={onMouseUp}
      onMouseOver={onMouseOver}
      onMouseLeave={() => setHover(null)}
      data-fills-window={fillsWindow ? "" : undefined}
      className={`relative ${fillsWindow ? "flex flex-1 flex-col" : ""}`}
    >
      <ChatStepAddon.Provider value={addon}>{children}</ChatStepAddon.Provider>
      {hover && !offer && asking?.messageId !== hover.messageId && (
        <button
          ref={hoverRef}
          type="button"
          title="이 답 전체를 따로 물어봐요. 글 일부를 드래그하면 그 대목만 물어볼 수 있어요."
          onClick={() => askAbout(hover)}
          className="absolute top-(--hover-top) right-(--hover-right) z-20 -translate-y-full rounded-full bg-bg px-3 py-1.5 text-[13px] leading-none font-semibold text-fg shadow-[inset_0_0_0_1.5px_var(--fg),0_4px_12px_-4px_var(--faint)] hover:bg-fg hover:text-bg"
        >
          이 답 물어보기
        </button>
      )}
      {offer && (
        <button
          ref={offerRef}
          type="button"
          onMouseDown={(event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault()}
          onClick={() => askAbout(offer)}
          className="fixed top-(--offer-y) left-(--offer-x) z-30 rounded-full bg-fg px-4 py-2 text-[14px] leading-none font-semibold text-bg shadow-[0_0_0_3px_var(--bg),0_8px_20px_-6px_var(--faint)] hover:opacity-85"
        >
          이 대목 물어보기
        </button>
      )}
    </div>
  );
}

function useStoreThread(botId: string) {
  const queryClient = useQueryClient();
  return (thread: AskThread) =>
    queryClient.setQueryData(botKeys.asks(botId), (current: AskThread[] | undefined) => {
      const list = current ?? [];
      return list.some((each) => each.id === thread.id) ? list.map((each) => (each.id === thread.id ? thread : each)) : [...list, thread];
    });
}

interface AskComposerProps {
  botId: string;
  passage: Passage;
  onDone: () => void;
}

function AskComposer({ botId, passage, onDone }: AskComposerProps) {
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const store = useStoreThread(botId);

  const ask = async () => {
    setError(null);
    try {
      store(await askAboutPassage(botId, { ...passage, question: question.trim() }));
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <div className="ml-4 flex flex-col gap-1.5 py-1">
      <p className="line-clamp-3 text-[12px] text-muted">{`“${passage.quote}”`}</p>
      <textarea
        aria-label="꼬리질문"
        rows={2}
        value={question}
        autoFocus
        placeholder="이 대목에 대해 묻기"
        onPaste={pasteMarkdown}
        onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setQuestion(event.target.value)}
        className={FIELD}
      />
      <div className="flex items-center gap-3">
        <PendingButton onRun={ask} disabled={!question.trim()} pendingLabel="묻는 중" className={SMALL_BUTTON}>
          묻기
        </PendingButton>
        <button type="button" onClick={onDone} className={QUIET_BUTTON}>
          취소
        </button>
        {error && <span className="text-[12px] text-accent">{error}</span>}
      </div>
    </div>
  );
}

interface BubbleThreadProps {
  botId: string;
  thread: AskThread;
}

/** One side thread folded under its message: the passage, each question and answer, a follow-up, and sending its conclusion. */
function BubbleThread({ botId, thread }: BubbleThreadProps) {
  const [followUp, setFollowUp] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const store = useStoreThread(botId);
  const waiting = isAsking(thread);

  const attempt = (work: () => Promise<void>) => async () => {
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };
  const ask = attempt(async () => {
    store(await followUpAsk(botId, thread.id, followUp.trim()));
    setFollowUp("");
  });
  const prepare = attempt(async () => {
    const drafted = await draftAskConclusion(botId, thread.id);
    store(drafted);
    setDraft(drafted.conclusion ?? "");
  });
  const send = attempt(async () => {
    store(await sendAskConclusion(botId, thread.id, draft ?? ""));
    setDraft(null);
  });

  return (
    <details className="group/ask" open={waiting || undefined}>
      <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-[13px] hover:[&>span:last-child]:underline">
        <span aria-hidden className={`${FOLD_MARK} group-open/ask:rotate-90`}>›</span>
        <span className="shrink-0 rounded-full bg-prompt px-2 py-0.5 text-[11px] leading-none font-semibold text-prompt-ink">
          {thread.turns.length > 1 ? `꼬리질문 ${thread.turns.length}` : "꼬리질문"}
        </span>
        <span className="min-w-0 truncate text-fg decoration-faint underline-offset-[3px]">
          {thread.turns[0]?.question ?? ""}
          {waiting && <span className="text-now"> · 답 기다리는 중</span>}
          {thread.sentAt !== null && <span className="text-muted">{` · 본 대화로 보냄 ${formatClock(thread.sentAt)}`}</span>}
        </span>
      </summary>
      <div className="mt-1 mb-2 ml-4 flex flex-col gap-2 text-[13px]">
        <p className="line-clamp-3 text-[12px] text-muted">{`“${thread.quote}”`}</p>
        {thread.turns.map((turn) => (
          <div key={turn.askedAt} className="flex flex-col gap-1">
            <p className="font-semibold whitespace-pre-wrap">{turn.question}</p>
            {turn.answer !== null ? (
              <Markdown text={turn.answer} />
            ) : turn.error !== null ? (
              <p className="text-accent">{`답을 받지 못했어요: ${turn.error}`}</p>
            ) : (
              <p className="text-now">답 기다리는 중…</p>
            )}
          </div>
        ))}
        {thread.sentAt !== null && thread.conclusion && <p className="text-muted">{`보낸 결론: ${thread.conclusion}`}</p>}
        {draft !== null ? (
          <div className="flex flex-col gap-1.5">
            <textarea aria-label="보낼 결론" rows={3} value={draft} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value)} className={FIELD} />
            <div className="flex items-center gap-3">
              <PendingButton onRun={send} disabled={!draft.trim()} pendingLabel="보내는 중" className={SMALL_BUTTON}>
                보내기
              </PendingButton>
              <button type="button" onClick={() => setDraft(null)} className={QUIET_BUTTON}>
                취소
              </button>
            </div>
          </div>
        ) : (
          !waiting && (
            <div className="flex flex-col gap-1.5">
              <textarea
                aria-label="이어서 묻기"
                rows={1}
                value={followUp}
                placeholder="이어서 묻기"
                onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setFollowUp(event.target.value)}
                className={FIELD}
              />
              <div className="flex items-center gap-3">
                <PendingButton onRun={ask} disabled={!followUp.trim()} pendingLabel="묻는 중" className={SMALL_BUTTON}>
                  이어서 묻기
                </PendingButton>
                {thread.sentAt === null && (
                  <PendingButton onRun={prepare} pendingLabel="결론 쓰는 중" className={QUIET_BUTTON}>
                    본 대화로 보내기
                  </PendingButton>
                )}
              </div>
            </div>
          )
        )}
        {error && <p className="text-[12px] text-accent">{error}</p>}
      </div>
    </details>
  );
}
