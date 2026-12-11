"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { boardQueryOptions } from "@/client/entities/board";
import { fileKeys, FileIcon, filesHref, runFileOperation } from "@/client/entities/files";
import { gitGraphKeys, postStage, workingTreeQueryOptions } from "@/client/entities/git-graph";
import { gitDecorations, hasDirtyTabUnder, QuickOpenDialog, useExplorerTabs, type ExplorerTab } from "@/client/features/browse-files";
import { useCloseLayer, useCloseShortcut } from "@/client/shared/lib/closeLayers";
import { baseName, parentOf, relativeTo } from "@/client/shared/lib/paths";
import { toastError } from "@/client/shared/model/toastStore";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { ResizeHandle } from "@/client/shared/ui/ResizeHandle";
import { ChangeList } from "./ChangeList";
import { DiffEditorTab } from "./DiffEditorTab";
import { EditorTab } from "./EditorTab";
import { FileTree, type TreeEdit } from "./FileTree";
import { SearchPanel } from "./SearchPanel";

export type ExplorerView = "files" | "changes";
/** 커밋 안 한 변경 (against HEAD) or 브랜치 전체 (since the branch left its root). */
export type ChangeRange = "working" | "branch";

interface ExplorerWindowProps {
  worktreePath: string;
  initialView: ExplorerView;
  initialRange: ChangeRange;
  /** The '변경 읽기' screen for a range; it shows `fileOrder` as its '파일 순서' reading. */
  renderChanges: (range: ChangeRange, fileOrder: React.ReactNode) => React.ReactNode;
  /** The worktree's git graph, shown as the window's first tab. */
  renderGraph: (actions: GraphActions) => React.ReactNode;
}

export interface GraphActions {
  /** Opens a changed file, relative to the worktree, beside its diff where it can be edited. */
  onOpenDiff: (file: string) => void;
  /** Moves this window to another worktree of the repo. */
  onChangeBase: (worktreePath: string) => void;
}

const SIDE_MIN = 200;
const MAIN_MIN = 420;

function writeUrl(view: ExplorerView, range: ChangeRange) {
  const url = new URL(window.location.href);
  url.searchParams.set("view", view);
  url.searchParams.set("range", range);
  window.history.replaceState(null, "", url);
}

/** One worktree in a VS Code-like window: files and their changes on the left, tabs on the right. */
export function ExplorerWindow({ worktreePath, initialView, initialRange, renderChanges, renderGraph }: ExplorerWindowProps) {
  const [view, setViewState] = useState(initialView);
  const [range, setRangeState] = useState(initialRange);
  const [side, setSide] = useState<"tree" | "search">("tree");
  const [searchFocus, setSearchFocus] = useState(0);
  const [changesOnly, setChangesOnly] = useState(initialView === "changes");
  const [quickOpen, setQuickOpen] = useState(false);
  const [jump, setJump] = useState<{ tabId: string; line: number } | null>(null);
  const { tabs, active, open, activate, close } = useExplorerTabs();
  const queryClient = useQueryClient();
  const working = useQuery(workingTreeQueryOptions(worktreePath));
  const board = useQuery(boardQueryOptions());
  const worktree = board.data?.worktrees.find((item) => item.path === worktreePath) ?? null;
  const agents = board.data?.agents ?? [];
  const workingFiles = working.data?.files ?? [];
  const git = gitDecorations(worktreePath, workingFiles);
  const changedPaths = [...new Set(workingFiles.map((file) => file.path))];
  const activeTab = tabs.find((tab) => tab.id === active) ?? null;

  useCloseShortcut();

  const setView = (next: ExplorerView) => {
    setViewState(next);
    writeUrl(next, range);
  };
  const setRange = (next: ChangeRange) => {
    setRangeState(next);
    writeUrl(view, next);
  };

  useEffect(() => {
    const previous = useExplorerTabs.getState().active;
    open({ kind: "graph", path: worktreePath }, { preview: false });
    if (previous) activate(previous);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store actions are stable
  }, [worktreePath]);

  const closeTab = (tab: ExplorerTab) => {
    if (tab.kind === "graph") return;
    if (tab.dirty && !window.confirm(`${baseName(tab.path)}에 저장하지 않은 변경이 있어요. 닫으면 변경이 사라져요.`)) return;
    close(tab.id);
  };
  useCloseLayer(activeTab !== null, () => activeTab && closeTab(activeTab));

  const openFile = (path: string, preview: boolean) => {
    open({ kind: "file", path }, { preview });
    setView("files");
  };
  const openDiff = (path: string, preview: boolean) => {
    open({ kind: "diff", path }, { preview });
    setView("files");
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey) return;
      if (event.code === "KeyP" && !event.shiftKey) {
        event.preventDefault();
        setQuickOpen(true);
      } else if (event.code === "KeyF" && event.shiftKey) {
        event.preventDefault();
        setViewState("files");
        setSide("search");
        setSearchFocus((value) => value + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const anyDirty = tabs.some((tab) => tab.dirty);
  useEffect(() => {
    if (!anyDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyDirty]);

  const refreshDir = (dir: string) => {
    void queryClient.invalidateQueries({ queryKey: fileKeys.list(dir) });
    void queryClient.invalidateQueries({ queryKey: gitGraphKeys.working(worktreePath) });
  };

  const commitEdit = async (edit: TreeEdit, name: string): Promise<boolean> => {
    if (name.includes("/") && edit.kind === "rename") {
      toastError("rename", new Error("이름에 / 를 넣을 수 없어요"));
      return false;
    }
    if (edit.kind === "rename" && hasDirtyTabUnder(tabs, edit.path)) {
      toastError("rename", new Error("저장하지 않은 탭이 있어요. 저장하거나 닫은 뒤 이름을 바꿔 주세요"));
      return false;
    }
    const parent = edit.kind === "rename" ? parentOf(edit.path) : edit.parent;
    const target = `${parent}/${name}`;
    const result = await runFileOperation(
      edit.kind === "rename" ? { op: "rename", from: edit.path, to: target } : { op: edit.kind === "new-dir" ? "create-dir" : "create-file", path: target },
    ).catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }));
    if (!result.ok) {
      toastError("file-operation", new Error(result.error), { target });
      return false;
    }
    refreshDir(parent);
    refreshDir(parentOf(target));
    if (edit.kind === "rename") useExplorerTabs.getState().renamed(edit.path, target);
    if (edit.kind === "new-file") openFile(target, false);
    return true;
  };

  const remove = async (path: string, isDir: boolean) => {
    if (path === worktreePath) return;
    if (!window.confirm(`${relativeTo(worktreePath, path)}${isDir ? " 폴더와 그 안의 파일을" : " 파일을"} 지울까요? 휴지통으로 가지 않고 바로 지워져요.`)) return;
    const result = await runFileOperation({ op: "remove", path }).catch((error: unknown) => ({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error),
    }));
    if (!result.ok) {
      toastError("file-operation", new Error(result.error), { path });
      return;
    }
    useExplorerTabs.getState().removed(path);
    refreshDir(parentOf(path));
  };

  const stage = async (paths: string[], action: "stage" | "unstage") => {
    try {
      await postStage({ worktreePath, action, files: paths });
    } catch (error) {
      toastError("git-stage", error);
    }
    void queryClient.invalidateQueries({ queryKey: gitGraphKeys.working(worktreePath) });
  };

  const sideTab = (key: "tree" | "search", label: string) => (
    <button
      type="button"
      aria-pressed={side === key}
      onClick={() => setSide(key)}
      className={`border-b-2 px-2 py-1.5 text-[12px] font-semibold ${side === key ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-dvh flex-col bg-bg text-fg">
      <header className="flex items-center gap-3 border-b border-hair px-3 py-1.5">
        <div className="flex rounded-full bg-tint p-0.5 text-[12px] font-semibold">
          {(["files", "changes"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 leading-none ${view === key ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
            >
              {key === "files" ? "파일" : "변경"}
              {key === "changes" && git.count > 0 && <span className="rounded-full bg-ask px-1.5 text-[10px] text-st-ink">{git.count}</span>}
            </button>
          ))}
        </div>
        <p className="min-w-0 truncate text-[13px]">
          <span className="font-semibold">{worktree ? `${worktree.repo} · ${worktree.name}` : baseName(worktreePath)}</span>
          {worktree?.branch && worktree.branch !== worktree.name && <span className="ml-2 font-mono text-[12px] text-muted">{worktree.branch}</span>}
        </p>
        <span className="ml-auto shrink-0 text-[11px] text-muted">⌘P 파일 이름 · ⌘⇧F 내용 검색</span>
      </header>
      {view === "changes" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-hair px-4 py-1.5 text-[12px]">
            <span className="text-muted">범위</span>
            <div className="flex rounded-full bg-tint p-0.5 font-semibold">
              {(["working", "branch"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={range === key}
                  onClick={() => setRange(key)}
                  className={`rounded-full px-2.5 py-0.5 leading-none ${range === key ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
                >
                  {key === "working" ? "커밋 안 한 변경" : "브랜치 전체"}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-5 pt-6 pb-24 md:px-10">
            {renderChanges(
              range,
              <ChangeList root={worktreePath} files={workingFiles} onOpenDiff={(path) => openDiff(path, false)} onStage={(paths, action) => void stage(paths, action)} />,
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="relative flex w-[var(--explorer-side-w,280px)] shrink-0 flex-col border-r border-hair">
            <div className="flex gap-1 border-b border-hair px-2">
              {sideTab("tree", "탐색기")}
              {sideTab("search", "검색")}
            </div>
            <div className="min-h-0 flex-1">
              {side === "tree" ? (
                <FileTree
                  root={worktreePath}
                  activeFile={activeTab?.path ?? null}
                  agents={agents}
                  git={git}
                  changedPaths={changedPaths}
                  changesOnly={changesOnly}
                  onChangesOnly={setChangesOnly}
                  onOpen={openFile}
                  onOpenDiff={openDiff}
                  onStage={(path, action) => void stage([relativeTo(worktreePath, path)], action)}
                  onCommitEdit={commitEdit}
                  onRemove={(path, isDir) => void remove(path, isDir)}
                />
              ) : (
                <SearchPanel
                  root={worktreePath}
                  focusKey={searchFocus}
                  onOpen={(path, line, preview) => {
                    open({ kind: "file", path }, { preview });
                    setJump({ tabId: `file:${path}`, line });
                  }}
                />
              )}
            </div>
            <ResizeHandle
              cssVar="--explorer-side-w"
              storageKey="agent-control:explorer-side-width"
              edge="right"
              defaultWidth={() => 280}
              min={SIDE_MIN}
              max={() => window.innerWidth - MAIN_MIN}
              label="사이드바 크기 조절"
              className="absolute inset-y-0 -right-1"
            />
          </aside>
          <main className="flex min-w-0 flex-1 flex-col">
            <div role="tablist" className="flex shrink-0 overflow-x-auto border-b border-hair bg-tint">
              {tabs.map((tab) => (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={tab.id === active}
                  tabIndex={0}
                  title={tab.path}
                  onClick={() => activate(tab.id)}
                  onDoubleClick={() => open({ kind: tab.kind, path: tab.path }, { preview: false })}
                  onAuxClick={(event: React.MouseEvent<HTMLDivElement>) => event.button === 1 && closeTab(tab)}
                  className={`group flex max-w-60 shrink-0 cursor-pointer items-center gap-1.5 border-r border-hair px-3 py-1.5 text-[12px] ${
                    tab.id === active ? "bg-bg text-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  {tab.kind === "graph" ? (
                    <>
                      <span className="[&_svg]:size-3.5">{ACTION_ICONS.graph}</span>
                      <span className="font-semibold">깃 그래프</span>
                    </>
                  ) : (
                    <>
                  <FileIcon name={baseName(tab.path)} />
                  <span className={`truncate ${tab.preview ? "italic" : ""} ${git.files.get(tab.path)?.tone === "deleted" ? "line-through" : ""}`}>
                    {baseName(tab.path)}
                    {tab.kind === "diff" && <span className="text-muted"> (변경)</span>}
                  </span>
                  <button
                    type="button"
                    aria-label={`${baseName(tab.path)} 닫기`}
                    onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
                      event.stopPropagation();
                      closeTab(tab);
                    }}
                    className="grid size-4 shrink-0 place-items-center rounded hover:bg-tint-2"
                  >
                    {tab.dirty ? (
                      <span aria-label="저장 안 함" className="size-2 rounded-full bg-fg group-hover:hidden" />
                    ) : null}
                    <span className={tab.dirty ? "hidden group-hover:inline" : "invisible group-hover:visible"}>×</span>
                  </button>
                    </>
                  )}
                </div>
              ))}
            </div>
            <div className="relative min-h-0 flex-1">
              {tabs.map((tab) => (
                <div key={tab.id} className={`absolute inset-0 ${tab.id === active ? "" : "invisible"}`}>
                  {tab.kind === "graph" ? (
                    renderGraph({
                      onOpenDiff: (file) => openDiff(`${worktreePath}/${file}`, false),
                      onChangeBase: (next) => window.location.assign(filesHref(next)),
                    })
                  ) : tab.kind === "file" ? (
                    <EditorTab
                      tabId={tab.id}
                      file={tab.path}
                      root={worktreePath}
                      active={tab.id === active}
                      line={jump?.tabId === tab.id ? jump.line : null}
                    />
                  ) : (
                    <DiffEditorTab tabId={tab.id} file={tab.path} root={worktreePath} active={tab.id === active} />
                  )}
                </div>
              ))}
            </div>
          </main>
        </div>
      )}
      {quickOpen && <QuickOpenDialog root={worktreePath} onChoose={openFile} onClose={() => setQuickOpen(false)} />}
    </div>
  );
}
