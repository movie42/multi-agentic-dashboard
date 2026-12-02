"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { BotSegment } from "@/common/bots/thread";
import { SIA_BOT_ID, type BotDefinition } from "@/common/bots/types";
import { botKeys, botsQueryOptions, botThreadQueryOptions, botWorkersQueryOptions, saveBot } from "@/client/entities/runner";
import { ChatWorkerLabel } from "@/client/shared/lib/chatWorkerLabel";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { AskLayer } from "./AskLayer";
import { BotChat } from "./BotChat";
import { BotSettings } from "./BotSettings";
import { PastSessions } from "./PastSessions";
import type { RenderSteps } from "./ThreadLead";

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
  /** Sits in the card header just before the chat / terminal switch, such as the 꼬리질문 button. */
  headerAside: React.ReactNode;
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
export function pastOf(segments: BotSegment[], liveId: string | null): { past: BotSegment[]; liveStartedAt: number | null } {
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
  const { past } = pastOf(thread.data ?? [], liveId);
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

      {tab === "chat" && <BotChat session={session} worktrees={worktrees} now={now} renderSession={renderSession} renderSteps={renderSteps} />}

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
