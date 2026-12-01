import { queryOptions } from "@tanstack/react-query";
import type { ActivityResponse, ActivityStep } from "@/common/sessions/types";
import { readJson } from "@/client/shared/api/json";

export const threadKeys = {
  past: (segmentId: string) => ["bot-thread", "past", segmentId] as const,
};

async function fetchPast(segmentId: string, signal: AbortSignal): Promise<ActivityStep[]> {
  const response = await fetch(`/api/chat?session=${encodeURIComponent(segmentId)}`, { cache: "no-store", signal });
  const payload = await readJson<ActivityResponse>(response);
  if (!payload.ok) throw new Error(payload.error);
  return payload.steps;
}

/** A finished conversation drawn the way the chat draws it, from its transcript; it does not change, so it is read once. */
export function pastChatQueryOptions(segmentId: string) {
  return queryOptions({
    queryKey: threadKeys.past(segmentId),
    queryFn: ({ signal }) => fetchPast(segmentId, signal),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
