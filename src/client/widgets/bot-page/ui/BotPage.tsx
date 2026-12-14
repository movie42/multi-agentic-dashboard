"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { BotSegment } from "@/common/bots/thread";
import type { BotDefinition } from "@/common/bots/types";
import { botKeys, botsQueryOptions, botThreadQueryOptions, botWorkersQueryOptions, fetchTotalLimit, removeBot, saveBot } from "@/client/entities/runner";
import { useState } from "react";
import { siaStatus, useRestOverrides, type SiaStatus } from "@/client/entities/agent";
import { ChatWorkerLabel } from "@/client/shared/lib/chatWorkerLabel";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { useSiaPick } from "../model/siaPick";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { AskLayer } from "./AskLayer";
import { DelegatedWork } from "./DelegatedWork";
import { BotChat } from "./BotChat";
import { BotSettings } from "./BotSettings";
import { NewSiaForm } from "./NewSiaForm";
import { TotalLimitField } from "./TotalLimitField";
import { PastSessions } from "./PastSessions";
import { SiaName } from "./SiaName";
import type { RenderSteps } from "./ThreadLead";

type BotTab = "chat" | "work" | "sessions" | "settings";

const TABS: readonly { key: BotTab; label: string }[] = [
  { key: "chat", label: "대화" },
  { key: "work", label: "맡긴 일" },
  { key: "sessions", label: "지난 세션" },
  { key: "settings", label: "설정" },
];

const LIST_DOT: Record<SiaStatus["state"], string> = {
  working: "animate-pulse bg-now",
  "needs-me": "bg-ask",
  idle: "bg-faint",
};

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
  /** The sessions each sia handed work to, herself left out. */
  membersOf: (botId: string) => AgentCard[];
  onJumpToAgent: (agent: AgentCard) => void;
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

export function BotPage({ sessionOf, membersOf, onJumpToAgent, worktrees, now, renderSession, renderSteps }: BotPageProps) {
  const { restOf } = useRestOverrides();
  const botsQuery = useQuery(botsQueryOptions());
  const queryClient = useQueryClient();
  const [tabKeys, writeTab] = useStoredList("agent-control:bot-tab");
  const [picked, writePicked] = useSiaPick();
  const [making, setMaking] = useState(false);
  const tab: BotTab = TABS.find((each) => each.key === tabKeys[0])?.key ?? "chat";
  const bots = botsQuery.data ?? [];
  const bot = bots.find((each) => each.id === picked) ?? bots[0] ?? null;
  const botId = bot?.id ?? "";
  const session = sessionOf(botId);
  const thread = useQuery(botThreadQueryOptions(botId));
  const workers = useQuery(botWorkersQueryOptions(botId)).data ?? [];
  const labelOf = (sessionId: string) => workers.find((worker) => worker.sessionId === sessionId)?.label ?? null;
  const liveId = session?.session?.id ?? null;
  const { past } = pastOf(thread.data ?? [], liveId);
  const projects = [...new Set(worktrees.map((worktree) => worktree.projectPath))];
  const watchProjects = projects.map((path) => ({ path, name: worktrees.find((worktree) => worktree.projectPath === path)?.repo ?? path }));

  const save = async (next: BotDefinition) => {
    const saved = await saveBot(next);
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => (current ?? []).map((each) => (each.id === saved.id ? saved : each)));
  };

  const handleRemove = async () => {
    await removeBot(botId);
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => (current ?? []).filter((each) => each.id !== botId));
    writePicked(null);
  };

  const handleCreated = (made: BotDefinition) => {
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => [...(current ?? []), made]);
    writePicked(made.id);
    setMaking(false);
  };

  return (
    <ChatWorkerLabel.Provider value={labelOf}>
      <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(200px,240px)_minmax(0,1fr)]">
        <div role="group" aria-label="시아 목록" className="flex flex-col gap-1 self-start text-[14px] md:sticky md:top-6">
          {bots.map((each) => {
            const own = sessionOf(each.id);
            const members = membersOf(each.id);
            const status = siaStatus({ bot: own, members: own ? [own, ...members] : members }, restOf);
            const picked = each.id === botId;
            return (
              <button
                key={each.id}
                type="button"
                aria-label={each.name}
                aria-pressed={picked}
                onClick={() => writePicked(each.id)}
                className={`flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left ${picked ? "bg-tint" : "hover:bg-tint"}`}
              >
                <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${own ? LIST_DOT[status.state] : "bg-hair"}`} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2">
                    <span className={`truncate ${picked ? "font-semibold" : ""}`}>{each.name}</span>
                    {status.waiting > 0 && (
                      <span className="ml-auto shrink-0 rounded-full bg-ask px-1.5 text-[11px] leading-5 font-bold text-bg">{`내 차례 ${status.waiting}`}</span>
                    )}
                  </span>
                  <span className="flex items-center gap-1.5 text-[12px] text-muted">
                    <span className="truncate">{own ? (status.doing ?? "쉬는 중") : "잠듦"}</span>
                    {status.delegated > 0 && <span className="ml-auto shrink-0">{`맡긴 일 ${status.delegated}`}</span>}
                  </span>
                </span>
              </button>
            );
          })}
          <button type="button" onClick={() => setMaking(true)} className="mt-1 rounded-md px-2.5 py-2 text-left font-semibold text-muted hover:bg-tint hover:text-fg">
            + 새 시아
          </button>
        </div>
        <div className="flex min-w-0 flex-col gap-16">
          {making && <NewSiaForm projects={watchProjects} onCreated={handleCreated} onCancel={() => setMaking(false)} />}
          {bot === null ? (
            botsQuery.isSuccess && <p className="text-[14px] text-muted">아직 시아가 없어요. 왼쪽 메뉴의 시아나 + 새 시아로 만들어요.</p>
          ) : (
            <BotScreen
              key={bot.id}
              bot={bot}
              tab={tab}
              onTab={(next) => writeTab(next === "chat" ? [] : [next])}
              session={session}
              past={past}
              threadError={thread.error}
              botsError={botsQuery.error}
              worktrees={worktrees}
              watchProjects={watchProjects}
              now={now}
              renderSession={renderSession}
              renderSteps={renderSteps}
              onSave={save}
              onRemove={handleRemove}
              members={membersOf(bot.id)}
              onJumpToAgent={onJumpToAgent}
            />
          )}
        </div>
      </div>
    </ChatWorkerLabel.Provider>
  );
}

interface BotScreenProps {
  bot: BotDefinition;
  tab: BotTab;
  onTab: (tab: BotTab) => void;
  session: AgentCard | null;
  past: BotSegment[];
  threadError: Error | null;
  botsError: Error | null;
  worktrees: WorktreeSummary[];
  watchProjects: { path: string; name: string }[];
  now: number;
  renderSession: BotPageProps["renderSession"];
  renderSteps: RenderSteps;
  onSave: (next: BotDefinition) => Promise<void>;
  onRemove: () => Promise<void>;
  members: AgentCard[];
  onJumpToAgent: (agent: AgentCard) => void;
}

/** One sia's screen: her name, then her chat, past sessions or settings. */
function BotScreen({ bot, tab, onTab, session, past, threadError, botsError, worktrees, watchProjects, now, renderSession, renderSteps, onSave, onRemove, members, onJumpToAgent }: BotScreenProps) {
  const botId = bot.id;
  const name = bot.name;
  return (
    <>
      <header className="flex flex-col gap-4">
        <SiaName name={name} onRename={(next) => onSave({ ...bot, name: next })} />
        <div role="tablist" aria-label={`${name} 화면`} className="flex self-start rounded-full bg-tint-2 p-0.5 text-[13px]">
          {TABS.map((each) => (
            <button
              key={each.key}
              type="button"
              role="tab"
              aria-selected={tab === each.key}
              onClick={() => onTab(each.key)}
              className={`rounded-full px-3 py-1 leading-none font-semibold ${
                tab === each.key ? "bg-bg text-fg shadow-[0_0_0_1px_var(--hair)]" : "text-muted hover:text-fg"
              }`}
            >
              {each.key === "work" && members.length > 0 ? `${each.label} ${members.length}` : each.label}
            </button>
          ))}
        </div>
      </header>

      {tab === "chat" && <BotChat key={botId} botId={botId} session={session} worktrees={worktrees} now={now} renderSession={renderSession} renderSteps={renderSteps} />}

      {tab === "work" && <DelegatedWork members={members} onJumpToAgent={onJumpToAgent} />}

      {tab === "sessions" && (
        <>
          {threadError && <p className="text-[13px] text-accent">{`지난 세션을 읽지 못했어요: ${errorMessage(threadError)}`}</p>}
          <AskLayer botId={botId} liveSegmentId={null}>
            <PastSessions botId={botId} botName={name} past={past} now={now} renderSteps={renderSteps} />
          </AskLayer>
        </>
      )}

      {tab === "settings" && (
        <>
          {botsError && <p className="text-[13px] text-accent">{`봇 설정을 읽지 못했어요: ${errorMessage(botsError)}`}</p>}
          <SavedTotalLimit />
          <BotSettings bot={bot} projects={watchProjects} onSave={onSave} onRemove={onRemove} />
        </>
      )}
    </>
  );
}

/** The app-wide limit, drawn once the daemon has said what is saved. */
function SavedTotalLimit() {
  const limit = useQuery({ queryKey: [...botKeys.all, "limits"], queryFn: fetchTotalLimit });
  return limit.isSuccess ? <TotalLimitField initial={limit.data} /> : null;
}
