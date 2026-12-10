"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { BotSegment } from "@/common/bots/thread";
import { SIA_BOT_ID, type BotDefinition } from "@/common/bots/types";
import { botKeys, botsQueryOptions, botThreadQueryOptions, botWorkersQueryOptions, fetchTotalLimit, removeBot, saveBot } from "@/client/entities/runner";
import { useState } from "react";
import { ChatWorkerLabel } from "@/client/shared/lib/chatWorkerLabel";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { AskLayer } from "./AskLayer";
import { BotChat } from "./BotChat";
import { BotSettings } from "./BotSettings";
import { NewSiaForm } from "./NewSiaForm";
import { TotalLimitField } from "./TotalLimitField";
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
  /** Each sia's own session; null while she is asleep. */
  sessionOf: (botId: string) => AgentCard | null;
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

export function BotPage({ sessionOf, worktrees, now, renderSession, renderSteps }: BotPageProps) {
  const botsQuery = useQuery(botsQueryOptions());
  const queryClient = useQueryClient();
  const [tabKeys, writeTab] = useStoredList("agent-control:bot-tab");
  const [pickedKeys, writePicked] = useStoredList("agent-control:bot-picked");
  const [making, setMaking] = useState(false);
  const tab: BotTab = TABS.find((each) => each.key === tabKeys[0])?.key ?? "chat";
  const bots = botsQuery.data ?? [];
  const botId = bots.find((each) => each.id === pickedKeys[0])?.id ?? bots.find((each) => each.isDefault)?.id ?? SIA_BOT_ID;
  const session = sessionOf(botId);
  const thread = useQuery(botThreadQueryOptions(botId));
  const workers = useQuery(botWorkersQueryOptions(botId)).data ?? [];
  const labelOf = (sessionId: string) => workers.find((worker) => worker.sessionId === sessionId)?.label ?? null;
  const liveId = session?.session?.id ?? null;
  const { past } = pastOf(thread.data ?? [], liveId);
  const bot = bots.find((each) => each.id === botId) ?? null;
  const name = bot?.name ?? botId;
  const projects = [...new Set(worktrees.map((worktree) => worktree.projectPath))];
  const watchProjects = projects.map((path) => ({ path, name: worktrees.find((worktree) => worktree.projectPath === path)?.repo ?? path }));

  const save = async (next: BotDefinition) => {
    const saved = await saveBot(next);
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => (current ?? []).map((each) => (each.id === saved.id ? saved : each)));
  };

  const handleRemove = async () => {
    await removeBot(botId);
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => (current ?? []).filter((each) => each.id !== botId));
    writePicked([]);
  };

  const handleCreated = (made: BotDefinition) => {
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => [...(current ?? []), made]);
    writePicked([made.id]);
    setMaking(false);
  };

  return (
    <ChatWorkerLabel.Provider value={labelOf}>
      <div role="group" aria-label="시아 목록" className="flex flex-wrap items-center gap-1.5 text-[13px]">
        {bots.map((each) => (
          <button
            key={each.id}
            type="button"
            aria-pressed={each.id === botId}
            onClick={() => writePicked([each.id])}
            className={`rounded-full px-3 py-1 font-semibold ${each.id === botId ? "bg-fg text-bg" : "bg-tint text-muted hover:text-fg"}`}
          >
            {each.name}
          </button>
        ))}
        <button type="button" onClick={() => setMaking(true)} className="rounded-full px-3 py-1 font-semibold text-muted shadow-[inset_0_0_0_1px_var(--hair)] hover:text-fg">
          + 새 시아
        </button>
      </div>
      {making && <NewSiaForm projects={watchProjects} onCreated={handleCreated} onCancel={() => setMaking(false)} />}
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

      {tab === "chat" && <BotChat key={botId} botId={botId} session={session} worktrees={worktrees} now={now} renderSession={renderSession} renderSteps={renderSteps} />}

      {tab === "sessions" && (
        <>
          {thread.error && <p className="text-[13px] text-accent">{`지난 세션을 읽지 못했어요: ${errorMessage(thread.error)}`}</p>}
          <AskLayer botId={botId} liveSegmentId={null}>
            <PastSessions botId={botId} botName={name} past={past} now={now} renderSteps={renderSteps} />
          </AskLayer>
        </>
      )}

      {tab === "settings" && (
        <>
          {botsQuery.error && <p className="text-[13px] text-accent">{`봇 설정을 읽지 못했어요: ${errorMessage(botsQuery.error)}`}</p>}
          <SavedTotalLimit />
          {bot && <BotSettings key={bot.id} bot={bot} projects={watchProjects} onSave={save} {...(bot.isDefault ? {} : { onRemove: handleRemove })} />}
        </>
      )}
    </ChatWorkerLabel.Provider>
  );
}

/** The app-wide limit, drawn once the daemon has said what is saved. */
function SavedTotalLimit() {
  const limit = useQuery({ queryKey: [...botKeys.all, "limits"], queryFn: fetchTotalLimit });
  return limit.isSuccess ? <TotalLimitField initial={limit.data} /> : null;
}
