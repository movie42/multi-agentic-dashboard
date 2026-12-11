"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BOARD_POLL_MS, boardQueryOptions } from "@/client/entities/board";
import { gitGraphKeys, gitGraphQueryOptions, postSwitchBranch, postSyncBranch, workingTreeQueryOptions } from "@/client/entities/git-graph";
import { toastError, useToastStore } from "@/client/shared/model/toastStore";
import type { MenuPoint } from "@/client/shared/ui/ContextMenu";
import { Spinner } from "@/client/shared/ui/Spinner";
import type { GraphCommit, GraphRef } from "@/common/gitGraph/types";
import { doubleClickAction, rowDoubleClickAction, type DoubleClickAction } from "../model/doubleClick";
import { layoutGraph } from "../model/layout";
import { AgentComposer } from "./AgentComposer";
import { CommitDetail } from "./CommitDetail";
import { GraphMenu } from "./GraphMenu";
import { GraphRow, graphWidth, WORKING_SHA } from "./GraphRow";
import { WorkingTreeDetail } from "./WorkingTreeDetail";

const BOARD_REFRESH_MS = 15_000;
const GRAPH_REFRESH_WHILE_WORKING_MS = 10_000;

const baseName = (worktreePath: string) => worktreePath.split("/").filter(Boolean).at(-1) ?? worktreePath;

interface GitGraphViewProps {
  worktreePath: string;
  /** The viewer picked another worktree of the repo from the graph. */
  onChangeBase: (worktreePath: string) => void;
  /** Opens a changed file, given relative to the worktree, where it can be edited next to its diff. */
  onOpenDiff: (file: string) => void;
}

const syncMessage = (remoteBranch: string, result: { branch: string; updated: boolean; worktreePath: string | null }) =>
  !result.updated
    ? `${result.branch}은(는) 이미 ${remoteBranch}와 같아요`
    : result.worktreePath === null
      ? `${result.branch}을(를) ${remoteBranch}까지 옮겼어요 (체크아웃한 워크트리 없음)`
      : `${result.branch}을(를) ${remoteBranch}까지 fast-forward했어요`;

export function GitGraphView({ worktreePath, onChangeBase, onOpenDiff }: GitGraphViewProps) {
  const queryClient = useQueryClient();
  const [composerOpen, setComposerOpen] = useState(false);
  const [attached, setAttached] = useState<GraphCommit[]>([]);
  const board = useQuery({ ...boardQueryOptions(), refetchInterval: composerOpen ? BOARD_POLL_MS : BOARD_REFRESH_MS });
  const here = (board.data?.agents ?? []).filter((agent) => agent.worktreePath === worktreePath);
  const workingCount = here.filter((agent) => agent.state === "working").length;
  const graph = useInfiniteQuery({
    ...gitGraphQueryOptions(worktreePath),
    refetchInterval: workingCount > 0 ? GRAPH_REFRESH_WHILE_WORKING_MS : false,
  });
  const workingTree = useQuery(workingTreeQueryOptions(worktreePath));
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ at: MenuPoint; commit: GraphCommit } | null>(null);
  const runAction = useMutation({
    mutationFn: async (action: DoubleClickAction): Promise<string> => {
      if (action.kind === "sync") return syncMessage(action.remoteBranch, await postSyncBranch({ worktreePath, remoteBranch: action.remoteBranch }));
      const branch = await postSwitchBranch({ kind: "local", worktreePath, branch: action.branch });
      return `이 워크트리를 ${branch}(으)로 전환했어요`;
    },
    onSuccess: (message) => useToastStore.getState().show(message),
    onError: (error) => toastError("git-graph-double-click", error),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: gitGraphKeys.graph(worktreePath) });
      void queryClient.invalidateQueries({ queryKey: gitGraphKeys.working(worktreePath) });
    },
  });
  const askAbout = (commit: GraphCommit) => {
    setAttached((current) => (current.some((each) => each.sha === commit.sha) ? current : [...current, commit]));
    setComposerOpen(true);
  };

  if (graph.isPending) return <p className="text-[14px] text-muted">커밋을 읽는 중…</p>;
  if (graph.isError) return <p className="text-[14px] text-accent">{graph.error.message}</p>;

  const [first] = graph.data.pages;
  const commits = graph.data.pages.flatMap((page) => page.commits);
  const workingFiles = workingTree.data?.files ?? [];
  const changedCount = new Set(workingFiles.map((file) => file.path)).size;
  const trackedChanges = workingTree.data
    ? new Set(workingFiles.filter((file) => file.state !== "untracked").map((file) => file.path)).size
    : (first?.dirtyCount ?? 0);
  const headSha = first?.headSha ?? null;
  const workingRow: GraphCommit | null =
    changedCount > 0
      ? { sha: WORKING_SHA, parents: headSha ? [headSha] : [], author: "", time: 0, subject: "", refs: [] }
      : null;
  const rows = workingRow ? [workingRow, ...commits] : commits;
  const layout = layoutGraph(rows);
  const width = graphWidth(layout.laneCount);
  const checkedOut = first?.checkedOut ?? {};
  const localBranches = new Set(commits.flatMap((commit) => commit.refs.filter((ref) => ref.kind === "branch").map((ref) => ref.name)));
  const worktrees = first?.worktrees ?? [];
  const worktreesAt = (sha: string) =>
    worktrees
      .filter((worktree) => worktree.headSha === sha)
      .map((worktree) => ({ path: worktree.path, name: baseName(worktree.path), isBase: worktree.path === worktreePath }));
  const merged = first?.merged ?? {};
  const jumpTo = (sha: string) => {
    setSelected(sha);
    document.querySelector(`[data-sha="${sha}"]`)?.scrollIntoView({ block: "center" });
  };
  const refresh = () => queryClient.invalidateQueries({ queryKey: gitGraphKeys.graph(worktreePath) });

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-4 pt-3 pb-2">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <label className="flex items-baseline gap-1.5 text-[12px] text-muted">
          기준 워크트리
          <select
            value={worktreePath}
            onChange={(event: React.ChangeEvent<HTMLSelectElement>) => onChangeBase(event.target.value)}
            className="rounded-md bg-tint px-2 py-0.5 text-[13px] font-semibold text-fg outline-none"
          >
            {worktrees.every((worktree) => worktree.path !== worktreePath) && <option value={worktreePath}>{baseName(worktreePath)}</option>}
            {worktrees.map((worktree) => (
              <option key={worktree.path} value={worktree.path}>
                {baseName(worktree.path)}
                {worktree.branch && worktree.branch !== baseName(worktree.path) ? ` · ${worktree.branch}` : ""}
              </option>
            ))}
          </select>
        </label>
        <span className="font-mono text-[13px]">
          {first?.currentBranch ? `● ${first.currentBranch}` : `HEAD 분리됨 · ${first?.headSha?.slice(0, 7) ?? "커밋 없음"}`}
        </span>
        {changedCount > 0 && <span className="text-[12px] text-ask">커밋 안 한 변경 {changedCount}개</span>}
        {workingCount > 0 && <span className="text-[12px] text-now">작업 중인 세션 {workingCount}</span>}
        <span className="ml-auto flex items-center gap-3 text-[12px] text-muted">
          {runAction.isPending ? (
            <span className="inline-flex items-center gap-1.5 text-fg">
              <Spinner />
              {runAction.variables.kind === "sync" ? `${runAction.variables.remoteBranch} 동기화 중…` : `${runAction.variables.branch}(으)로 전환 중…`}
            </span>
          ) : (
            <span>브랜치를 더블 클릭하면 origin과 동기화하거나 전환해요 · 우클릭하면 메뉴</span>
          )}
          <button
            type="button"
            aria-pressed={composerOpen}
            onClick={() => setComposerOpen(!composerOpen)}
            className={`rounded-full px-2.5 py-0.5 ${composerOpen ? "bg-fg text-bg" : "border border-hair text-fg hover:bg-tint"}`}
          >
            에이전트에게 말하기
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={graph.isFetching}
            className="inline-flex items-center gap-1.5 rounded-full border border-hair px-2.5 py-0.5 text-fg hover:bg-tint disabled:text-muted"
          >
            {graph.isFetching && <Spinner />}
            새로고침
          </button>
        </span>
      </header>

      <div className={`grid min-h-0 flex-1 gap-0 ${selected ? "grid-cols-[minmax(0,1fr)_380px]" : "grid-cols-1"}`}>
        <div role="grid" aria-label="커밋 그래프" className="min-h-0 overflow-auto pb-10">
          {rows.length === 0 && <p className="text-[14px] text-muted">커밋이 없어요.</p>}
          {rows.map((commit, index) => {
            const row = layout.rows[index];
            if (!row) return null;
            return (
              <GraphRow
                key={commit.sha}
                commit={commit}
                layout={row}
                width={width}
                isHead={commit.sha === first?.headSha}
                selected={commit.sha === selected}
                menuOpen={menu?.commit.sha === commit.sha}
                checkedOut={checkedOut}
                worktreePath={worktreePath}
                onSelect={() => setSelected(commit.sha === selected ? null : commit.sha)}
                onMenu={(event) => {
                  if (commit !== workingRow) setMenu({ at: { x: event.clientX, y: event.clientY }, commit });
                }}
                workingCount={commit === workingRow ? changedCount : undefined}
                worktreesHere={commit === workingRow ? [] : worktreesAt(commit.sha)}
                onPickWorktree={onChangeBase}
                merged={merged}
                onJump={jumpTo}
                onDoubleClick={(decoration: GraphRef | null) => {
                  if (commit === workingRow || runAction.isPending) return;
                  const context = { checkedOut };
                  const action = decoration ? doubleClickAction(decoration, context) : rowDoubleClickAction(commit.refs, context);
                  if (action) runAction.mutate(action);
                }}
              />
            );
          })}
          {graph.hasNextPage && (
            <button
              type="button"
              onClick={() => void graph.fetchNextPage()}
              disabled={graph.isFetchingNextPage}
              className="mt-3 ml-3 inline-flex items-center gap-1.5 rounded-full border border-hair px-3 py-1 text-[13px] hover:bg-tint disabled:text-muted"
            >
              {graph.isFetchingNextPage && <Spinner />}
              커밋 더 보기
            </button>
          )}
        </div>
        {selected === WORKING_SHA && (
          <WorkingTreeDetail worktreePath={worktreePath} files={workingFiles} onClose={() => setSelected(null)} onOpenDiff={onOpenDiff} />
        )}
        {selected && selected !== WORKING_SHA && (
          <CommitDetail key={selected} worktreePath={worktreePath} sha={selected} onClose={() => setSelected(null)} onSelectParent={setSelected} />
        )}
      </div>

      {composerOpen && (
        <AgentComposer
          worktreePath={worktreePath}
          sessions={here.filter((agent) => agent.terminalHandle !== null)}
          attached={attached}
          onDetach={(sha) => setAttached(attached.filter((commit) => commit.sha !== sha))}
          onClose={() => setComposerOpen(false)}
        />
      )}

      {menu && (
        <GraphMenu
          at={menu.at}
          commit={menu.commit}
          context={{ worktreePath, checkedOut, localBranches, dirtyCount: trackedChanges, workingCount }}
          onClose={() => setMenu(null)}
          onAskAgent={() => askAbout(menu.commit)}
          onSync={(remoteBranch) => runAction.mutate({ kind: "sync", remoteBranch })}
          onSwitched={(branch) => {
            useToastStore.getState().show(`이 워크트리를 ${branch}(으)로 전환했어요`);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
