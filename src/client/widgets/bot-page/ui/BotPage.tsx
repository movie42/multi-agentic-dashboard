"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { BotSegment, ThreadSearchHit } from "@/common/bots/thread";
import type { ActivityStep } from "@/common/sessions/types";
import { SIA_BOT_ID, type BotDefinition } from "@/common/bots/types";
import { botKeys, botsQueryOptions, botThreadQueryOptions, botWorkersQueryOptions, saveBot, wakeBot } from "@/client/entities/runner";
import { ChatTurnLens, type ChatTurnView } from "@/client/shared/lib/chatTurnLens";
import { ChatWorkerLabel } from "@/client/shared/lib/chatWorkerLabel";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { PendingButton } from "@/client/shared/ui/PendingButton";
import { AskLayer } from "./AskLayer";
import { BotSettings } from "./BotSettings";
import { PastSessions } from "./PastSessions";
import { ThreadLead, type RenderSteps, type ThreadFocus } from "./ThreadLead";
import { ThreadSearch } from "./ThreadSearch";
import { GENERAL_TOPIC, TopicBar, TurnChips, TurnHead } from "./TopicChips";
import { turnTopics, type Topic, type TurnTopics } from "../model/topics";
import { todaysPast, useTodayTopics, useTopicSources } from "../model/useChatTopics";

type BotTab = "chat" | "sessions" | "settings";

const TABS: readonly { key: BotTab; label: string }[] = [
  { key: "chat", label: "대화" },
  { key: "sessions", label: "지난 세션" },
  { key: "settings", label: "설정" },
];

/** What the bot's live chat card is drawn with: the earlier conversations above its chat. */
export interface ThreadSlots {
  chatLead: React.ReactNode;
  /** The card header keeps only the state and the chat / terminal switch. */
  minimalHeader: true;
}

interface BotPageProps {
  /** sia's own session; null while she is asleep. */
  session: AgentCard | null;
  worktrees: WorktreeSummary[];
  /** When the board was last read; dates in the thread are named against it. */
  now: number;
  /** Draws a session the way the dashboard draws an open one: its chat and the box to answer in. */
  renderSession: (agent: AgentCard, thread: ThreadSlots) => React.ReactNode;
  renderSteps: RenderSteps;
}

/** The conversations before the live one: every one the bot had, up to the one it is on now. */
function pastOf(segments: BotSegment[], liveId: string | null): { past: BotSegment[]; liveStartedAt: number | null } {
  const live = segments.find((segment) => segment.id === liveId) ?? null;
  const past = segments.filter((segment) => segment.id !== liveId && (live === null || segment.startedAt <= live.startedAt));
  return { past, liveStartedAt: live?.startedAt ?? null };
}

export function BotPage({ session, worktrees, now, renderSession, renderSteps }: BotPageProps) {
  const botsQuery = useQuery(botsQueryOptions());
  const queryClient = useQueryClient();
  const [tabKeys, writeTab] = useStoredList("agent-control:bot-tab");
  const tab: BotTab = TABS.find((each) => each.key === tabKeys[0])?.key ?? "chat";
  const thread = useQuery(botThreadQueryOptions(SIA_BOT_ID));
  const workers = useQuery(botWorkersQueryOptions(SIA_BOT_ID)).data ?? [];
  const labelOf = (sessionId: string) => workers.find((worker) => worker.sessionId === sessionId)?.label ?? null;
  const liveId = session?.session?.id ?? null;
  const { past, liveStartedAt } = pastOf(thread.data ?? [], liveId);
  const [activeTopic, setActiveTopic] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<ThreadFocus | null>(null);
  const sources = useTopicSources(workers);
  const today = todaysPast(past, now);
  const todayTopics = useTodayTopics(sources, today, liveId);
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
  const goTo = (hit: ThreadSearchHit) => {
    setQuery("");
    setActiveTopic(null);
    if (hit.segmentId !== liveId) {
      setFocus({ segmentId: hit.segmentId, messageId: hit.messageId });
      return;
    }
    requestAnimationFrame(() => markMessage(hit.messageId));
  };
  const bot = botsQuery.data?.find((each) => each.id === SIA_BOT_ID) ?? null;
  const name = bot?.name ?? SIA_BOT_ID;
  const projects = [...new Set(worktrees.map((worktree) => worktree.projectPath))];
  const watchProjects = projects.map((path) => ({ path, name: worktrees.find((worktree) => worktree.projectPath === path)?.repo ?? path }));

  const save = async (next: BotDefinition) => {
    const saved = await saveBot(next);
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => (current ?? []).map((each) => (each.id === saved.id ? saved : each)));
  };

  return (
    <ChatWorkerLabel.Provider value={labelOf}>
      <header className="flex flex-col gap-4">
        <h1 className="text-[36px] leading-[1.15] font-bold tracking-[-0.025em]">{name}</h1>
        <div role="tablist" aria-label={`${name} 화면`} className="flex self-start rounded-full bg-tint-2 p-0.5 text-[13px]">
          {TABS.map((each) => (
            <button
              key={each.key}
              type="button"
              role="tab"
              aria-selected={tab === each.key}
              onClick={() => writeTab(each.key === "chat" ? [] : [each.key])}
              className={`rounded-full px-3 py-1 leading-none font-semibold ${
                tab === each.key ? "bg-bg text-fg shadow-[0_0_0_1px_var(--hair)]" : "text-muted hover:text-fg"
              }`}
            >
              {each.label}
            </button>
          ))}
        </div>
      </header>

      {tab === "chat" && (
        <div className="flex flex-1 flex-col [--tabs-h:3rem]">
          <div className="sticky top-0 z-20 flex h-(--tabs-h) items-center gap-3 bg-bg">
            <ThreadSearch
              botId={SIA_BOT_ID}
              botName={name}
              now={now}
              query={query}
              onQuery={setQuery}
              label="대화 찾기"
              accept={() => true}
              onPick={goTo}
              overlay
            />
            <TopicBar topics={todayTopics.topics} generalTurns={todayTopics.generalTurns} active={activeTopic} onPick={setActiveTopic} />
          </div>
          <ChatTurnLens.Provider value={(steps) => topicView(steps, turnTopics(steps, sources, todayTopics.vocabulary), activeTopic, setActiveTopic)}>
            <AskLayer botId={SIA_BOT_ID} liveSegmentId={liveId} fillsWindow={session !== null}>
              {session ? (
                renderSession(session, { chatLead: lead, minimalHeader: true })
              ) : (
                <>
                  {lead}
                  <WakeBox name={name} projects={projects} />
                </>
              )}
            </AskLayer>
          </ChatTurnLens.Provider>
        </div>
      )}

      {tab === "sessions" && (
        <>
          {thread.error && <p className="text-[13px] text-accent">{`지난 세션을 읽지 못했어요: ${errorMessage(thread.error)}`}</p>}
          <AskLayer botId={SIA_BOT_ID} liveSegmentId={null}>
            <PastSessions botId={SIA_BOT_ID} botName={name} past={past} now={now} renderSteps={renderSteps} />
          </AskLayer>
        </>
      )}

      {tab === "settings" && (
        <>
          {botsQuery.error && <p className="text-[13px] text-accent">{`봇 설정을 읽지 못했어요: ${errorMessage(botsQuery.error)}`}</p>}
          {bot && <BotSettings key={bot.id} bot={bot} projects={watchProjects} onSave={save} />}
        </>
      )}
    </ChatWorkerLabel.Provider>
  );
}

function sameKeys(a: Topic[] | undefined, b: Topic[]): boolean {
  return a !== undefined && a.length === b.length && a.every((topic, index) => topic.key === b[index]?.key);
}

/**
 * One conversation seen through the keyword filter. With every keyword shown, chips mark where the keyword
 * changes; with one picked, only its turns stay, each drawn as one unit of a message and its answer, headed by the
 * work it was about. The bot's set_topic calls only label turns, so their rows stay out of the chat.
 */
function topicView(steps: ActivityStep[], turns: TurnTopics[], active: string | null, onPick: (key: string) => void): ChatTurnView {
  const labels = new Set(steps.flatMap((step) => (step.kind === "tool" && (step.refs?.topic || step.refs?.keyword) ? [step.id] : [])));
  const inTopic = (turn: TurnTopics) => active === null || (active === GENERAL_TOPIC ? turn.keywords.length === 0 : turn.keywords.some((keyword) => keyword.key === active));
  const shown = turns.filter(inTopic);
  const keep = new Set(shown.flatMap((turn) => turn.stepIds.filter((id) => !labels.has(id))));
  if (active !== null) {
    const heads = new Map(shown.flatMap((turn) => (turn.topics.length > 0 ? [[turn.leadId, <TurnHead key={turn.leadId} topics={turn.topics} />] as const] : [])));
    const unitOf = new Map(shown.flatMap((turn) => turn.stepIds.map((id) => [id, turn.leadId] as const)));
    return { keep, heads, unitOf };
  }
  const heads = new Map(
    turns.flatMap((turn, index) =>
      turn.keywords.length > 0 && !sameKeys(turns[index - 1]?.keywords, turn.keywords)
        ? [[turn.leadId, <TurnChips key={turn.leadId} topics={turn.keywords} active={active} onPick={onPick} />] as const]
        : [],
    ),
  );
  return { keep, heads };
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
  name: string;
  projects: string[];
}

/** While sia is asleep the chat ends in this box; what is typed wakes her and she carries on from the last conversation. */
function WakeBox({ name, projects }: WakeBoxProps) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    const prompt = draft.trim();
    if (!prompt) return;
    setError(null);
    try {
      await wakeBot(SIA_BOT_ID, { prompt, projects });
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
