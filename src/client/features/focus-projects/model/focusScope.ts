export interface FocusPlace {
  repo: string;
  worktreeId: string;
}

export interface FocusScope {
  active: boolean;
  includes: (place: FocusPlace) => boolean;
  /** A project with any part in focus: itself or one of its worktrees. */
  includesRepo: (repo: string) => boolean;
}

/** Focused projects and focused worktrees add up; nothing focused lets everything in. */
export function focusScope(repos: string[], worktrees: FocusPlace[]): FocusScope {
  const active = repos.length > 0 || worktrees.length > 0;
  const worktreeIds = new Set(worktrees.map((worktree) => worktree.worktreeId));
  const touchedRepos = new Set([...repos, ...worktrees.map((worktree) => worktree.repo)]);
  return {
    active,
    includes: (place) => !active || repos.includes(place.repo) || worktreeIds.has(place.worktreeId),
    includesRepo: (repo) => !active || touchedRepos.has(repo),
  };
}
