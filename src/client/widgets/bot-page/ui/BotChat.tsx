"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { ActivityStep } from "@/common/sessions/types";
import { botAsksQueryOptions, botsQueryOptions, botThreadQueryOptions, botWorkersQueryOptions, wakeBot } from "@/client/entities/runner";
import { ChatTurnLens, type ChatTurnView } from "@/client/shared/lib/chatTurnLens";
import { ChatWorkerLabel } from "@/client/shared/lib/chatWorkerLabel";
import { pasteMarkdown } from "@/client/shared/lib/pasteMarkdown";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { PendingButton } from "@/client/shared/ui/PendingButton";
import { AskIndex } from "./AskIndex";
import { AskLayer } from "./AskLayer";
import { pastOf, type ThreadSlots } from "./BotPage";
import { ThreadLead, type RenderSteps, type ThreadFocus } from "./ThreadLead";
import { ThreadSearch } from "./ThreadSearch";
import { GENERAL_TOPIC, TopicBar, TurnChips, TurnHead } from "./TopicChips";
import { turnTopics, type Topic, type TurnTopics } from "../model/topics";
import { topicUnitClass } from "./topicToneClass";
import { todaysPast, useTodayTopics, useTopicSources } from "../model/useChatTopics";

interface BotChatProps {
  /** Which sia. */
  botId: string;
  /** Her own session; null while she is asleep. */
  session: AgentCard | null;
  worktrees: WorktreeSummary[];
  now: number;
  renderSession: (agent: AgentCard, thread: ThreadSlots) => React.ReactNode;
  renderSteps: RenderSteps;
  /** In the right panel: a head row stays on top and the chat scrolls under it. */
  inPanel?: boolean;
  /** In the panel: moves to her full screen. */
  onFullScreen?: () => void;
  /** In a panel of its own, off the canvas: closes it. */
  onClose?: () => void;
}

const HEAD_BUTTON = "rounded-full px-2.5 py-1 text-[12px] font-semibold text-muted shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint hover:text-fg";

/**
 * 시아's conversation: the earlier conversations, the live one with its box to answer in, the keyword
 * chips and the search. Her full screen shows it as its 대화 tab; the right panel shows it alone.
 */
export function BotChat({ botId, session, worktrees, now, renderSession, renderSteps, inPanel = false, onFullScreen, onClose }: BotChatProps) {
  const botsQuery = useQuery(botsQueryOptions());
  const thread = useQuery(botThreadQueryOptions(botId));
  const workers = useQuery(botWorkersQueryOptions(botId)).data ?? [];
  const asks = useQuery(botAsksQueryOptions(botId)).data ?? [];
  const labelOf = (sessionId: string) => workers.find((worker) => worker.sessionId === sessionId)?.label ?? null;
  const liveId = session?.session?.id ?? null;
  const { past, liveStartedAt } = pastOf(thread.data ?? [], liveId);
  const [activeTopic, setActiveTopic] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<ThreadFocus | null>(null);
  const sources = useTopicSources(workers);
  const today = todaysPast(past, now);
  const todayTopics = useTodayTopics(sources, today, liveId);
  const bot = botsQuery.data?.find((each) => each.id === botId) ?? null;
  const name = bot?.name ?? botId;
  const boardProjects = [...new Set(worktrees.map((worktree) => worktree.projectPath))];
  const projects = bot && bot.scopeProjects.length > 0 ? bot.scopeProjects : boardProjects;
  const lead = (
    <ThreadLead
      past={past}
      minShown={activeTopic === null ? 1 : today.length}
      focus={focus}
      liveStartedAt={session ? liveStartedAt : null}
      now={now}
      renderSteps={renderSteps}
    />
  );
  const goTo = (target: ThreadFocus) => {
    setQuery("");
    setActiveTopic(null);
    if (target.segmentId !== liveId) {
      setFocus({ segmentId: target.segmentId, messageId: target.messageId });
      return;
    }
    requestAnimationFrame(() => markMessage(target.messageId));
  };

  const askIndex = <AskIndex threads={asks} onPick={goTo} />;

  const chat = (
    <div className={`flex flex-1 flex-col [--tabs-h:3rem] ${inPanel ? "min-h-0 overflow-y-auto" : ""}`} data-scroll={inPanel ? "" : undefined}>
      <div className={`sticky top-0 z-20 flex h-(--tabs-h) items-center gap-3 bg-bg ${inPanel ? "shrink-0 px-4" : ""}`}>
        <ThreadSearch botId={botId} botName={name} now={now} query={query} onQuery={setQuery} label="대화 찾기" accept={() => true} onPick={goTo} overlay />
        <TopicBar topics={todayTopics.topics} generalTurns={todayTopics.generalTurns} active={activeTopic} onPick={setActiveTopic} />
        {!session && askIndex}
      </div>
      <ChatTurnLens.Provider value={(steps) => topicView(steps, turnTopics(steps, sources, todayTopics.vocabulary), activeTopic, setActiveTopic)}>
        <AskLayer botId={botId} liveSegmentId={liveId} fillsWindow={session !== null}>
          {session ? (
            renderSession(session, { chatLead: lead, minimalHeader: true, headerAside: askIndex })
          ) : (
            <div className={inPanel ? "flex flex-col gap-6 px-4 pb-4" : "contents"}>
              {lead}
              <WakeBox botId={botId} name={name} projects={projects} />
            </div>
          )}
        </AskLayer>
      </ChatTurnLens.Provider>
    </div>
  );

  return (
    <ChatWorkerLabel.Provider value={labelOf}>
      {inPanel ? (
        <div className="flex h-full min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b border-hair px-4 py-2">
            <span className="flex size-6 items-center justify-center rounded-full bg-accent text-[12px] font-bold text-accent-ink">S</span>
            <span className="text-[14px] font-bold">{name}</span>
            <span className="ml-auto flex items-center gap-1.5">
              {onFullScreen && (
                <button type="button" onClick={onFullScreen} className={HEAD_BUTTON}>
                  전체 화면
                </button>
              )}
              {onClose && (
                <button type="button" onClick={onClose} aria-label="시아 패널 닫기" className="rounded-md px-2 py-1 text-[14px] text-muted hover:bg-tint hover:text-fg">
                  ×
                </button>
              )}
            </span>
          </div>
          {chat}
        </div>
      ) : (
        chat
      )}
    </ChatWorkerLabel.Provider>
  );
}

function sameKeys(a: Topic[] | undefined, b: Topic[]): boolean {
  return a !== undefined && a.length === b.length && a.every((topic, index) => topic.key === b[index]?.key);
}

/** Each run of turns in a row under the same keywords, keyed by the first turn's lead; turns under 기타 stay out. */
function keywordRuns(turns: TurnTopics[]): { leadId: string; turns: TurnTopics[] }[] {
  return turns.reduce<{ leadId: string; turns: TurnTopics[] }[]>((runs, turn, index) => {
    if (turn.keywords.length === 0) return runs;
    const last = runs.at(-1);
    const joins = last !== undefined && turns[index - 1] === last.turns.at(-1) && sameKeys(last.turns.at(-1)?.keywords, turn.keywords);
    return joins ? [...runs.slice(0, -1), { ...last, turns: [...last.turns, turn] }] : [...runs, { leadId: turn.leadId, turns: [turn] }];
  }, []);
}

/**
 * One conversation seen through the keyword filter. With every keyword shown, each run of turns under one keyword
 * is boxed in its keyword's colour with its chips on top, and turns under 기타 stay loose; with one picked, only its
 * turns stay, each drawn as one unit of a message and its answer, headed by the work it was about. The bot's
 * set_topic calls only label turns, so their rows stay out of the chat.
 */
function topicView(steps: ActivityStep[], turns: TurnTopics[], active: string | null, onPick: (key: string) => void): ChatTurnView {
  const labels = new Set(steps.flatMap((step) => (step.kind === "tool" && (step.refs?.topic || step.refs?.keyword) ? [step.id] : [])));
  const inTopic = (turn: TurnTopics) => active === null || (active === GENERAL_TOPIC ? turn.keywords.length === 0 : turn.keywords.some((keyword) => keyword.key === active));
  const shown = turns.filter(inTopic);
  const keep = new Set(shown.flatMap((turn) => turn.stepIds.filter((id) => !labels.has(id))));
  if (active !== null) {
    const heads = new Map(shown.flatMap((turn) => (turn.topics.length > 0 ? [[turn.leadId, <TurnHead key={turn.leadId} topics={turn.topics} />] as const] : [])));
    const unitOf = new Map(shown.flatMap((turn) => turn.stepIds.map((id) => [id, turn.leadId] as const)));
    const unitClass = active === GENERAL_TOPIC ? undefined : new Map(shown.map((turn) => [turn.leadId, topicUnitClass(active)] as const));
    return { keep, heads, unitOf, unitClass };
  }
  const runs = keywordRuns(turns);
  const heads = new Map(runs.map((run) => [run.leadId, <TurnChips key={run.leadId} topics={run.turns[0]?.keywords ?? []} active={active} onPick={onPick} />] as const));
  const unitOf = new Map(runs.flatMap((run) => run.turns.flatMap((turn) => turn.stepIds.map((id) => [id, run.leadId] as const))));
  const unitClass = new Map(runs.flatMap((run) => (run.turns[0]?.keywords[0] ? [[run.leadId, topicUnitClass(run.turns[0].keywords[0].key)] as const] : [])));
  return { keep, heads, unitOf, unitClass };
}

/** Scrolls the live chat to a message a search found and marks it for a moment. */
function markMessage(messageId: string): void {
  const row = document.querySelector<HTMLElement>(`[data-chat-steps] [data-step="${CSS.escape(messageId)}"]`);
  if (!row) return;
  row.scrollIntoView({ block: "center" });
  row.setAttribute("data-found", "");
  setTimeout(() => row.removeAttribute("data-found"), 3000);
}

interface WakeBoxProps {
  botId: string;
  name: string;
  projects: string[];
}

/** While sia is asleep the chat ends in this box; what is typed wakes her and she carries on from the last conversation. */
function WakeBox({ botId, name, projects }: WakeBoxProps) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    const prompt = draft.trim();
    if (!prompt) return;
    setError(null);
    try {
      await wakeBot(botId, { prompt, projects });
      setDraft("");
    } catch (failure) {
      setError(errorMessage(failure));
      throw failure;
    }
  };

  return (
    <section className="flex flex-col gap-2">
      <textarea
        aria-label={`${name}에게 말 걸기`}
        value={draft}
        rows={3}
        placeholder={`${name}에게 말 걸기`}
        onPaste={pasteMarkdown}
        onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value)}
        onKeyDown={(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send().catch(() => undefined);
          }
        }}
        className="w-full max-w-3xl resize-y rounded-[12px] bg-tint px-4 py-3 text-[14px] outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--faint)]"
      />
      <div className="flex items-center gap-3">
        <PendingButton
          onRun={send}
          disabled={!draft.trim() || projects.length === 0}
          pendingLabel="보내는 중"
          className="rounded-full bg-fg px-4 py-1.5 text-[13px] leading-none font-semibold text-bg hover:opacity-85 disabled:opacity-40"
        >
          보내기
        </PendingButton>
        <span className="text-[12px] text-muted">⌘ Enter</span>
        {error && <span className="text-[12px] text-accent">{error}</span>}
      </div>
    </section>
  );
}
