"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { boardQueryOptions } from "@/client/entities/board";
import { contentSearchQueryOptions, fileKeys, FileIcon, fileReadQueryOptions, filesHref, runFileOperation } from "@/client/entities/files";
import {
  AskPanel,
  AskPanelContext,
  attach,
  openTab,
  setTarget,
  usePanelTabs,
  type AskPick,
  type PanelAttachment,
  type ScreenContent,
} from "@/client/features/ask-about-diff";
import type { LineSelection } from "@/client/features/edit-file";
import { gitGraphKeys, gitGraphQueryOptions, postStage, workingDiffQueryOptions, workingTreeQueryOptions } from "@/client/entities/git-graph";
import type { GraphCommit, WorkingFile } from "@/common/gitGraph/types";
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
import { screenSource, type ScreenSource } from "../model/screenSource";

/** What the activity bar shows: a sidebar beside the tabs, or the git graph over the whole window. */
export type ExplorerView = "files" | "search" | "changes" | "graph";

interface ExplorerWindowProps {
  worktreePath: string;
  initialView: ExplorerView;
  /** Wraps the window in what the changes sidebar and reading tabs share; `wanted` turns true the first time the changes show. */
  wrapReading: (children: React.ReactNode, wanted: boolean) => React.ReactNode;
  /** The '변경' sidebar. */
  renderChangesSide: (actions: ChangesActions) => React.ReactNode;
  /** One part of '변경 읽기', opened from the sidebar as a tab. */
  renderReadingItem: (key: string) => React.ReactNode;
  /** The worktree's git graph, shown when the activity bar picks it. */
  renderGraph: (actions: GraphActions) => React.ReactNode;
}

export interface ChangesActions {
  workingFiles: readonly WorkingFile[];
  /** The plain staged · unstaged · untracked list. */
  classic: React.ReactNode;
  /** A file relative to the worktree. */
  onOpenDiff: (file: string) => void;
  onOpenItem: (key: string, title: string) => void;
  /** Paths relative to the worktree. */
  onStage: (paths: string[], action: "stage" | "unstage") => void;
}

export interface GraphActions {
  /** Opens a changed file, relative to the worktree, beside its diff where it can be edited. */
  onOpenDiff: (file: string) => void;
  /** Moves this window to another worktree of the repo. */
  onChangeBase: (worktreePath: string) => void;
  /** The commit picked in the graph; the agent panel attaches it as what is on screen. */
  selected: string | null;
  onSelect: (sha: string | null) => void;
  /** Puts a commit on the agent panel's next message and opens the panel. */
  onAskCommit: (commit: GraphCommit) => void;
}

const ACTIVITIES: { view: ExplorerView; label: string; icon: React.ReactNode }[] = [
  { view: "files", label: "파일", icon: ACTION_ICONS.files },
  { view: "search", label: "검색", icon: ACTION_ICONS.search },
  { view: "changes", label: "변경", icon: ACTION_ICONS.diff },
  { view: "graph", label: "깃 그래프", icon: ACTION_ICONS.graph },
];

const SIDE_MIN = 200;
const PANEL_MIN = 280;

/** What the agent panel asks about: whole lines of a file, as the unified-diff body questions carry. */
function linesPick(file: string, selection: LineSelection): AskPick {
  return {
    anchor: { kind: "lines", file, startLine: selection.startLine, endLine: selection.endLine },
    context: { label: file, planItem: null, intents: [], diff: selection.text.split("\n").map((line) => ` ${line}`).join("\n") },
  };
}
const MAIN_MIN = 420;

function writeUrl(view: ExplorerView) {
  const url = new URL(window.location.href);
  url.searchParams.set("view", view);
  window.history.replaceState(null, "", url);
}

/** One worktree in a VS Code-like window: an activity bar, its sidebar, and tabs on the right. */
export function ExplorerWindow({ worktreePath, initialView, wrapReading, renderChangesSide, renderReadingItem, renderGraph }: ExplorerWindowProps) {
  const [view, setViewState] = useState(initialView);
  const [readingWanted, setReadingWanted] = useState(initialView === "changes");
  const [searchFocus, setSearchFocus] = useState(0);
  const [changesOnly, setChangesOnly] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelFocus, setPanelFocus] = useState(0);
  const [panelTabs, updatePanelTabs] = usePanelTabs(worktreePath);
  /** One attachment per file: a new drag in the same file replaces it, a drag in another file adds one. */
  const addPick = (next: AskPick) => updatePanelTabs((state) => attach(state, { kind: "lines", pick: next }));
  const [graphSelected, setGraphSelected] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchCase, setSearchCase] = useState(false);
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
  const graph = useInfiniteQuery({ ...gitGraphQueryOptions(worktreePath), enabled: view === "graph" });
  const graphCommits = graph.data?.pages.flatMap((page) => page.commits) ?? [];
  const headSha = graph.data?.pages[0]?.headSha ?? null;
  /** A drag in an editor waits in the panel, opened or not; an empty selection keeps the last pick, as a browser agent does. */
  const selectLines = (file: string) => (selection: LineSelection | null) => {
    if (selection) addPick(linesPick(relativeTo(worktreePath, file), selection));
  };
  const openPanel = () => {
    setPanelOpen(true);
    setPanelFocus((value) => value + 1);
  };
  const attachToPanel = (attachment: PanelAttachment) => {
    updatePanelTabs((state) => attach(state, attachment));
    openPanel();
  };
  const askControl = {
    pick: (next: AskPick) => attachToPanel({ kind: "lines", pick: next }),
    /** A '질문 N' link: the tab already showing that conversation, else a new tab with it. */
    focus: (threadId: string) => {
      updatePanelTabs((state) => {
        const showing = state.tabs.find((tab) => tab.target.kind === "ask" && tab.target.threadId === threadId);
        return showing ? { ...state, activeId: showing.id } : setTarget(openTab(state, crypto.randomUUID()), { kind: "ask", threadId });
      });
      openPanel();
    },
  };
  /** A whole file as an attachment; `file` is relative to the worktree. */
  const loadFilePick = async (file: string): Promise<AskPick> => {
    const { content } = await queryClient.fetchQuery({ ...fileReadQueryOptions(`${worktreePath}/${file}`, 0), staleTime: 0 });
    if (content.kind !== "text" && content.kind !== "markdown") throw new Error("글자로 읽을 수 없는 파일은 물을 수 없어요");
    const lines = content.source.replace(/\n$/, "").split("\n");
    return linesPick(file, { startLine: 1, endLine: lines.length, text: lines.join("\n") });
  };
  const commitAttachment = (commit: GraphCommit): PanelAttachment => ({
    kind: "commit",
    sha: commit.sha,
    subject: commit.subject,
    refs: commit.refs.filter((ref) => ref.kind !== "head").map((ref) => ref.name),
  });
  /** What the view in front of the reader puts on the next message, read only when the message is sent. */
  const screenContent = (source: ScreenSource | null): ScreenContent | null => {
    if (!source) return null;
    switch (source.kind) {
      case "file":
        return {
          key: `lines:${source.file}`,
          label: baseName(source.file),
          detail: source.file,
          load: async () => ({ kind: "lines", pick: await loadFilePick(source.file) }),
        };
      case "diff": {
        const title = `${source.file} 바뀐 부분`;
        return {
          key: `item:${title}`,
          label: `${baseName(source.file)} (변경)`,
          detail: source.file,
          load: async () => ({ kind: "item", title, body: await queryClient.fetchQuery(workingDiffQueryOptions(worktreePath, source.file)) }),
        };
      }
      case "item":
        return { key: `item:${source.title}`, label: source.title, detail: null, load: async () => ({ kind: "item", title: source.title, body: "" }) };
      case "commit": {
        const attachment = commitAttachment(source.commit);
        return { key: `commit:${source.commit.sha}`, label: `${source.commit.sha.slice(0, 7)} ${source.commit.subject}`, detail: null, load: async () => attachment };
      }
      case "search":
        return {
          key: "search",
          label: `검색 "${source.query}"`,
          detail: null,
          load: async () => {
            const result = await queryClient.fetchQuery(contentSearchQueryOptions(worktreePath, source.query, searchCase));
            return { kind: "search", query: source.query, files: result.files.map((file) => relativeTo(worktreePath, file.path)) };
          },
        };
    }
  };
  const screen = screenContent(
    screenSource({
      view,
      worktreePath,
      activeTab,
      graph: { selected: graphCommits.find((commit) => commit.sha === graphSelected) ?? null, head: graphCommits.find((commit) => commit.sha === headSha) ?? null },
      searchQuery,
    }),
  );
  const askFile = async (path: string) => {
    try {
      askControl.pick(await loadFilePick(relativeTo(worktreePath, path)));
    } catch (error) {
      toastError("ask-file", error, { path });
    }
  };

  useCloseShortcut();

  const setView = (next: ExplorerView) => {
    setViewState(next);
    if (next === "changes") setReadingWanted(true);
    writeUrl(next);
  };

  const closeTab = (tab: ExplorerTab) => {
    if (tab.dirty && !window.confirm(`${baseName(tab.path)}에 저장하지 않은 변경이 있어요. 닫으면 변경이 사라져요.`)) return;
    close(tab.id);
  };
  useCloseLayer(activeTab !== null, () => activeTab && closeTab(activeTab));

  /** The tabs are hidden behind the git graph, so opening one there moves to the view that shows them. */
  const openFile = (path: string, preview: boolean) => {
    open({ kind: "file", path }, { preview });
    if (view === "graph") setView("files");
  };
  const openDiff = (path: string, preview: boolean) => {
    open({ kind: "diff", path }, { preview });
    if (view === "graph") setView("changes");
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey) return;
      if (event.code === "KeyE") {
        event.preventDefault();
        if (event.shiftKey) updatePanelTabs((state) => openTab(state, crypto.randomUUID()));
        setPanelOpen(true);
        setPanelFocus((value) => value + 1);
      } else if (event.code === "KeyP" && !event.shiftKey) {
        event.preventDefault();
        setQuickOpen(true);
      } else if (event.code === "KeyF" && event.shiftKey) {
        event.preventDefault();
        setViewState("search");
        setSearchFocus((value) => value + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // Registered once; the panel tabs writer only calls a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const sidebar =
    view === "files" ? (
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
        onAskFile={(path) => void askFile(path)}
      />
    ) : view === "search" ? (
      <SearchPanel
        root={worktreePath}
        focusKey={searchFocus}
        query={searchQuery}
        onQuery={setSearchQuery}
        caseSensitive={searchCase}
        onCaseSensitive={setSearchCase}
        onOpen={(path, line, preview) => {
          open({ kind: "file", path }, { preview });
          setJump({ tabId: `file:${path}`, line });
        }}
      />
    ) : (
      renderChangesSide({
        workingFiles,
        classic: <ChangeList root={worktreePath} files={workingFiles} onOpenDiff={(path) => openDiff(path, true)} onStage={(paths, action) => void stage(paths, action)} />,
        onOpenDiff: (file) => openDiff(`${worktreePath}/${file}`, true),
        onOpenItem: (key, title) => open({ kind: "reading", path: key, title }, { preview: false }),
        onStage: (paths, action) => void stage(paths, action),
      })
    );

  return wrapReading(
    <AskPanelContext value={askControl}>
    <div className="flex h-dvh flex-col bg-bg text-fg">
      <header className="flex items-center gap-3 border-b border-hair px-3 py-1.5">
        <p className="min-w-0 truncate text-[13px]">
          <span className="font-semibold">{worktree ? `${worktree.repo} · ${worktree.name}` : baseName(worktreePath)}</span>
          {worktree?.branch && worktree.branch !== worktree.name && <span className="ml-2 font-mono text-[12px] text-muted">{worktree.branch}</span>}
        </p>
        <button
          type="button"
          aria-pressed={panelOpen}
          title="에이전트 패널 (⌘E)"
          onClick={() => (panelOpen ? setPanelOpen(false) : openPanel())}
          className={`ml-auto shrink-0 rounded-md px-2.5 py-1 text-[12px] font-semibold ${panelOpen ? "bg-fg text-bg" : "text-muted hover:bg-tint hover:text-fg"}`}
        >
          에이전트
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="보기" className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-hair bg-tint py-2">
          {ACTIVITIES.map((activity) => (
            <button
              key={activity.view}
              type="button"
              aria-label={activity.label}
              aria-pressed={view === activity.view}
              title={activity.label}
              onClick={() => setView(activity.view)}
              className={`relative grid size-9 place-items-center rounded-md ${view === activity.view ? "bg-bg text-fg" : "text-muted hover:text-fg"}`}
            >
              {activity.icon}
              {activity.view === "changes" && git.count > 0 && (
                <span className="absolute -right-0.5 -bottom-0.5 rounded-full bg-ask px-1 text-[10px] leading-[14px] font-semibold text-st-ink">{git.count}</span>
              )}
            </button>
          ))}
        </nav>
        {view === "graph" ? (
          <main className="min-w-0 flex-1">
            {renderGraph({
              onOpenDiff: (file) => openDiff(`${worktreePath}/${file}`, false),
              onChangeBase: (next) => window.location.assign(filesHref(next)),
              selected: graphSelected,
              onSelect: setGraphSelected,
              onAskCommit: (commit) => attachToPanel(commitAttachment(commit)),
            })}
          </main>
        ) : (
          <>
            <aside className="relative flex w-[var(--explorer-side-w,280px)] shrink-0 flex-col border-r border-hair">
              <div className="min-h-0 flex-1">{sidebar}</div>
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
                    {tab.kind === "reading" ? (
                      <span className="truncate font-semibold">{tab.title}</span>
                    ) : (
                      <>
                        <FileIcon name={baseName(tab.path)} />
                        <span className={`truncate ${tab.preview ? "italic" : ""} ${git.files.get(tab.path)?.tone === "deleted" ? "line-through" : ""}`}>
                          {baseName(tab.path)}
                          {tab.kind === "diff" && <span className="text-muted"> (변경)</span>}
                        </span>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label={`${tab.title ?? baseName(tab.path)} 닫기`}
                      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
                        event.stopPropagation();
                        closeTab(tab);
                      }}
                      className="grid size-4 shrink-0 place-items-center rounded hover:bg-tint-2"
                    >
                      {tab.dirty ? <span aria-label="저장 안 함" className="size-2 rounded-full bg-fg group-hover:hidden" /> : null}
                      <span className={tab.dirty ? "hidden group-hover:inline" : "invisible group-hover:visible"}>×</span>
                    </button>
                  </div>
                ))}
              </div>
              <div className="relative min-h-0 flex-1">
                {tabs.length === 0 && <p className="p-8 text-[13px] text-muted">왼쪽에서 파일이나 항목을 고르면 여기에 열려요.</p>}
                {tabs.map((tab) => (
                  <div key={tab.id} role="tabpanel" aria-hidden={tab.id !== active} className={`absolute inset-0 ${tab.id === active ? "" : "invisible"}`}>
                    {tab.kind === "reading" ? (
                      <div className="h-full overflow-auto px-5 pt-6 pb-24 md:px-10">{renderReadingItem(tab.path)}</div>
                    ) : tab.kind === "file" ? (
                      <EditorTab
                        tabId={tab.id}
                        file={tab.path}
                        root={worktreePath}
                        active={tab.id === active}
                        line={jump?.tabId === tab.id ? jump.line : null}
                        onSelectLines={selectLines(tab.path)}
                      />
                    ) : (
                      <DiffEditorTab tabId={tab.id} file={tab.path} root={worktreePath} active={tab.id === active} onSelectLines={selectLines(tab.path)} />
                    )}
                  </div>
                ))}
              </div>
            </main>
          </>
        )}
        {panelOpen && (
          <aside className="relative flex w-[var(--agent-panel-w,360px)] shrink-0 flex-col border-l border-hair">
            <ResizeHandle
              cssVar="--agent-panel-w"
              storageKey="agent-control:agent-panel-width"
              edge="left"
              defaultWidth={() => 360}
              min={PANEL_MIN}
              max={() => window.innerWidth - MAIN_MIN}
              label="에이전트 패널 크기 조절"
              className="absolute inset-y-0 -left-1"
            />
            <AskPanel
              worktreePath={worktreePath}
              sessions={agents.filter((agent) => agent.worktreePath === worktreePath && agent.terminalHandle !== null && !agent.shell)}
              tabs={panelTabs}
              onTabs={updatePanelTabs}
              screen={screen}
              focusKey={panelFocus}
              onClose={() => setPanelOpen(false)}
            />
          </aside>
        )}
      </div>
      {quickOpen && <QuickOpenDialog root={worktreePath} onChoose={openFile} onClose={() => setQuickOpen(false)} />}
    </div>
    </AskPanelContext>,
    readingWanted,
  );
}
