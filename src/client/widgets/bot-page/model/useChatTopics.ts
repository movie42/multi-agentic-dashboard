import { useQueries, useQuery } from "@tanstack/react-query";
import type { BotSegment, WorkerName } from "@/common/bots/thread";
import { chatQueryOptions } from "@/client/entities/session";
import { todoBoardQueryOptions } from "@/client/entities/todo";
import { pastChatQueryOptions } from "../api/threadQueries";
import { turnTopics, type TopicSources } from "./topics";
import type { TopicCount } from "../ui/TopicChips";

/** The cards and workers the chat's topics are named after. */
export function useTopicSources(workers: readonly WorkerName[]): TopicSources {
  const cards = useQuery(todoBoardQueryOptions()).data?.cards ?? [];
  return { cards: cards.map((card) => ({ id: card.id, title: card.title, jiraKeys: card.jira.map((jira) => jira.key), sessionIds: card.sessionIds })), workers };
}

export function startOfDay(now: number): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

/** Earlier conversations that reached into today. */
export function todaysPast(past: readonly BotSegment[], now: number): BotSegment[] {
  const start = startOfDay(now);
  return past.filter((segment) => segment.endedAt >= start);
}

export interface ChatTopics {
  topics: TopicCount[];
  generalTurns: number;
}

/** Every topic in today's conversations and the live one, by how many turns it has, most first. */
export function useTodayTopics(sources: TopicSources, today: readonly BotSegment[], liveId: string | null): ChatTopics {
  const pastChats = useQueries({ queries: today.map((segment) => pastChatQueryOptions(segment.id)) });
  const live = useQuery({ ...chatQueryOptions(liveId ?? ""), enabled: liveId !== null });
  const turns = [...pastChats.map((chat) => chat.data ?? []), live.data ?? []].flatMap((steps) => turnTopics(steps, sources));
  const counts = new Map<string, TopicCount>();
  turns.forEach((turn) =>
    turn.topics.forEach((topic) => counts.set(topic.key, { topic, turns: (counts.get(topic.key)?.turns ?? 0) + 1 })),
  );
  return { topics: [...counts.values()].sort((a, b) => b.turns - a.turns), generalTurns: turns.filter((turn) => turn.topics.length === 0).length };
}
