import { useQuery } from "@tanstack/react-query";
import { workingTreeQueryOptions } from "./gitGraphQuery";

/** Files with uncommitted changes in a worktree, each counted once however many index states it has. */
export function useUncommittedCount(worktreePath: string, refetchInterval?: number): number {
  const working = useQuery({ ...workingTreeQueryOptions(worktreePath), ...(refetchInterval ? { refetchInterval } : {}) });
  return new Set((working.data?.files ?? []).map((file) => file.path)).size;
}
