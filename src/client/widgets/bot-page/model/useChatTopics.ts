import { useQueries, useQuery } from "@tanstack/react-query";
import type { BotSegment, WorkerName } from "@/common/bots/thread";
import { chatQueryOptions } from "@/client/entities/session";
import { todoBoardQueryOptions } from "@/client/entities/todo";
import { pastChatQueryOptions } from "../api/threadQueries";
import { keywordVocabulary, turnTopics, type KeywordVocabulary, type TopicSources } from "./topics";
import type { TopicCount } from "../ui/TopicChips";

/** The cards and workers the chat's topics are named after. */
export function useTopicSources(workers: readonly WorkerName[]): TopicSources {
  const cards = useQuery(todoBoardQueryOptions()).data?.cards ?? [];
  return { cards: cards.map((card) => ({ id: card.id, title: card.title, jiraKeys: card.jira.map((jira) => jira.key), sessionIds: card.sessionIds, repo: card.repo })), workers };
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
  /** Every keyword of today's turns with how many turns it has. */
  topics: TopicCount[];
  generalTurns: number;
  /** The keywords sia set today, which name the turns she did not label. */
  vocabulary: KeywordVocabulary;
}

/** Every keyword in today's conversations and the live one, by how many turns it has, most first. */
export function useTodayTopics(sources: TopicSources, today: readonly BotSegment[], liveId: string | null): ChatTopics {
  const pastChats = useQueries({ queries: today.map((segment) => pastChatQueryOptions(segment.id)) });
  const live = useQuery({ ...chatQueryOptions(liveId ?? ""), enabled: liveId !== null });
  const chats = [...pastChats.map((chat) => chat.data ?? []), live.data ?? []];
  const vocabulary = keywordVocabulary(chats, sources);
  const turns = chats.flatMap((steps) => turnTopics(steps, sources, vocabulary));
  const counts = new Map<string, TopicCount>();
  turns.forEach((turn) =>
    turn.keywords.forEach((keyword) => counts.set(keyword.key, { topic: counts.get(keyword.key)?.topic ?? keyword, turns: (counts.get(keyword.key)?.turns ?? 0) + 1 })),
  );
  return { topics: [...counts.values()].sort((a, b) => b.turns - a.turns), generalTurns: turns.filter((turn) => turn.keywords.length === 0).length, vocabulary };
}
