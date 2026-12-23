export interface PlaceGroup {
  repo: string;
  worktrees: { worktreeId: string; name: string }[];
}

export function findPlaces(projects: PlaceGroup[], query: string): PlaceGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return projects;
  return projects.flatMap((project) => {
    if (project.repo.toLowerCase().includes(needle)) return [project];
    const worktrees = project.worktrees.filter((worktree) => worktree.name.toLowerCase().includes(needle));
    return worktrees.length > 0 ? [{ ...project, worktrees }] : [];
  });
}

export function reposNamed(repos: readonly string[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const exact = repos.filter((repo) => repo.toLowerCase() === needle);
  return exact.length > 0 ? exact : repos.filter((repo) => repo.toLowerCase().includes(needle));
}
