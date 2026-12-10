"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { BoardSnapshot } from "@/common/board/types";
import { boardKeys, boardQueryOptions } from "@/client/entities/board";
import { useRunnerSessions } from "@/client/entities/runner";
import { hiddenIdsOf, useShellGroupStore } from "@/client/features/shell-multiplexer";

export function useBoard(initialBoard: BoardSnapshot | null = null) {
  const queryClient = useQueryClient();
  const runner = useRunnerSessions();
  const groups = useShellGroupStore((state) => state.groups);
  useEffect(() => {
    void useShellGroupStore.persist.rehydrate();
  }, []);
  useEffect(() => {
    if (runner.state === "online") void queryClient.invalidateQueries({ queryKey: boardKeys.all });
  }, [runner, queryClient]);
  // A shell split into a group lives inside its lead's card, so the board leaves it out everywhere.
  // Structural sharing keeps the selected snapshot's identity while nothing changes.
  const hidden = hiddenIdsOf(groups);
  return useQuery({
    ...boardQueryOptions(),
    initialData: initialBoard ?? undefined,
    select: (snapshot) => (hidden.size === 0 ? snapshot : { ...snapshot, agents: snapshot.agents.filter((agent) => !hidden.has(agent.id)) }),
  });
}
