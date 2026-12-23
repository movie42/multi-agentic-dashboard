import path from "node:path";
import type { AgentCard, AgentState, Artifact, SubagentRun, WorktreeSummary } from "@/common/board/types";
import type { RunnerSession } from "@/common/runner/types";
import type { SessionBookmark, SessionRef } from "@/common/sessions/types";
import type { FeatureSummary, JiraIssueInfo, PullRequestInfo } from "@/common/workflow/types";
import type { GitWorktree } from "@/server/projects/gitWorktrees";
import type { Project } from "@/server/projects/ProjectRegistry";
import type { WorktreeMetaEntry } from "@/server/projects/WorktreeMeta";
import type { WorktreeFlowTasks } from "@/server/workflow/flowTasks";

export interface BoardWorktree extends GitWorktree {
  project: Project;
  meta: WorktreeMetaEntry;
}

/**
 * Where an app conductor's card sits: it runs outside every project, so it gets a place of its own
 * with no repo, which keeps it out of every project view and in the 전체 view.
 */
export function appConductorPlace(cwd: string): BoardWorktree {
  return { path: cwd, branch: null, isMain: false, project: { path: cwd, name: "", kind: "folder" }, meta: { displayName: "시아" } };
}

export function worktreeName(worktree: BoardWorktree): string {
  return worktree.meta.displayName ?? worktree.branch ?? path.basename(worktree.path);
}

export function worktreeOfCwd<T extends { path: string }>(cwd: string, worktrees: readonly T[]): T | null {
  return (
    worktrees
      .filter((worktree) => cwd === worktree.path || cwd.startsWith(`${worktree.path}/`))
      .sort((a, b) => b.path.length - a.path.length)[0] ?? null
  );
}

export function stateOf(session: RunnerSession): AgentState {
  if (session.status === "working") return "working";
  if (session.status === "waiting") return "blocked";
  return session.prompted ? "done" : "idle";
}

/** A session nobody touched for this long leaves 내 차례 · 쉬는 중 for 잠자는 중. */
export const DORMANT_AFTER_MS = 2 * 60 * 60 * 1000;

export function isDormant(session: RunnerSession, now: number): boolean {
  const state = stateOf(session);
  if (state === "working" || state === "blocked") return false;
  return now - session.updatedAt > DORMANT_AFTER_MS;
}

function finishedAtOf(session: RunnerSession, lastReplyAt: number | null | undefined): number | null {
  if (stateOf(session) !== "done" || lastReplyAt === null) return null;
  return Math.min(lastReplyAt ?? session.updatedAt, session.updatedAt);
}

export interface WorktreeSummaryInput {
  worktree: BoardWorktree;
  livePaths: ReadonlySet<string>;
  flow: WorktreeFlowTasks;
  pullRequest: PullRequestInfo;
  jira: JiraIssueInfo;
  lastActivityAt: number | null;
}

export function buildWorktreeSummary({ worktree, livePaths, flow, pullRequest, jira, lastActivityAt }: WorktreeSummaryInput): WorktreeSummary {
  const parent = worktree.meta.parentPath;
  return {
    worktreeId: worktree.path,
    repo: worktree.project.name,
    name: worktreeName(worktree),
    branch: worktree.branch,
    path: worktree.path,
    projectPath: worktree.project.path,
    isMain: worktree.isMain,
    parentWorktreeId: parent && parent !== worktree.path && livePaths.has(parent) ? parent : null,
    unread: false,
    lastActivityAt,
    flowTasks: flow.current,
    otherFlowTasks: flow.other,
    pullRequest,
    jira,
    featureId: null,
  };
}

export interface AgentCardInput {
  session: RunnerSession;
  worktree: BoardWorktree;
  prompt: string | null;
  lastMessage: string | null;
  lastReplyAt?: number | null;
  sessionRef: SessionRef | null;
  bookmarks: ReadonlyMap<string, SessionBookmark>;
  artifacts: Artifact[];
  subagents: SubagentRun[];
  /** The name a person gave this terminal; only shells take one. */
  alias?: string | null;
  now: number;
}

export function buildAgentCard({ session, worktree, prompt, lastMessage, lastReplyAt, sessionRef, bookmarks, artifacts, subagents, alias = null, now }: AgentCardInput): AgentCard {
  return {
    id: session.id,
    worktreeId: worktree.path,
    repo: worktree.project.name,
    worktreeName: worktreeName(worktree),
    branch: worktree.branch,
    worktreePath: worktree.path,
    agentType: session.kind,
    state: stateOf(session),
    prompt,
    // A Claude session named before its first message keeps that name until it is renamed in its transcript.
    title: session.kind === "shell" ? (alias ?? session.title ?? null) : sessionRef?.titleSource === "custom" ? null : alias,
    session: sessionRef ? { ...sessionRef, bookmark: bookmarks.get(sessionRef.id) ?? null } : null,
    lastMessage,
    toolName: null,
    backgroundRunning: false,
    interrupted: session.interrupted,
    dormant: isDormant(session, now),
    stateSince: session.updatedAt,
    updatedAt: session.updatedAt,
    finishedAt: finishedAtOf(session, lastReplyAt),
    unread: false,
    terminalHandle: session.id,
    artifacts,
    parentId: session.orchestration?.parentId ?? null,
    model: session.model,
    context: session.context,
    effort: session.effort,
    permissionMode: session.permissionMode,
    permission: session.permission,
    orchestration: session.orchestration,
    subagents,
    shell: session.shell ?? null,
    handoff: session.handoff ?? null,
    handedOverFrom: session.handedOverFrom ?? null,
  };
}

export function withFeatureRepos(features: FeatureSummary[], repoOfPath: ReadonlyMap<string, string>): FeatureSummary[] {
  return features.map((feature) => {
    const paths = [feature.repoPath, ...feature.rows.map((row) => row.worktree)];
    const repo = paths.map((target) => (target ? repoOfPath.get(target) : undefined)).find(Boolean) ?? null;
    return { ...feature, repo };
  });
}
