"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { DiffTab } from "@/client/widgets/intent-diff";
import type { ActionRequest } from "@/common/actions/schema";
import type {
  AgentCard,
  BoardSnapshot,
  ProjectSummary,
  WorktreeSummary,
} from "@/common/board/types";
import { buildSteps, roundDocOf } from "@/common/workflow/steps";
import type { FeatureSummary, WorkflowMode } from "@/common/workflow/types";
import { postAction } from "@/client/shared/api/actions";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { toastError } from "@/client/shared/model/toastStore";
import { AgentCardView, ChatSteps, requestJump, type CardProgress, type CardSurface, type ChatLayout } from "@/client/widgets/agent-card";
import { botTeam, foldWorkers, groupAgents, needsInput, openSessionWindow, expectArrival, requestDock, settleArrivals, type FoldedAgents } from "@/client/entities/agent";
import { SIA_BOT_ID } from "@/common/bots/types";
import { InputAlerts } from "@/client/widgets/input-alerts";
import { CommandPalette, openPalette, type PalettePage } from "@/client/widgets/command-palette";
import { RemoveWorktreeHost } from "@/client/features/remove-worktree";
import { ProjectCommandHost } from "@/client/features/run-project-command";
import { FeatureGroup } from "@/client/widgets/feature-group";
import { FocusChips, FocusToggle } from "@/client/features/focus-projects";
import { usePendingLaunchStore } from "@/client/features/launch-agent";
import { boardKeys } from "@/client/entities/board";
import { tokenKeys } from "@/client/entities/tokens";
import { requestTodoCard } from "@/client/entities/todo";
import { OpenSection, SiaLauncher, type LauncherPage } from "@/client/widgets/sia-launcher";
import { ConductorLauncher } from "@/client/features/conduct-sessions";
import { AgentList } from "@/client/widgets/agent-list";
import { SessionsPage } from "@/client/widgets/session-list";
import { SessionTabs } from "@/client/widgets/session-tabs";
import { StageBoard } from "@/client/widgets/stage-board";
import { BotChat, BotPage, closeSiaPanel, openSiaPanel, toggleSiaPanel, useSiaPanelCloseLayer, useSiaPanelOpen, useSiaPanelShortcut, type ThreadSlots } from "@/client/widgets/bot-page";
import { TodoBoardPage } from "@/client/widgets/todo-board";
import { useAttention } from "../model/useAttention";
import { useSessionDock } from "../model/useSessionDock";
import { AllLaunch } from "./AllLaunch";
import { useKeyboardNav } from "@/client/shared/lib/useKeyboardNav";
import { useCloseLayer, useCloseShortcut } from "@/client/shared/lib/closeLayers";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { useBoard } from "../model/useBoard";
import { useRestOverrides, type RestOf } from "@/client/entities/agent";
import { openPageWindow, openWorkspaceWindow, useWorkspacePrefs, useWorktreeOrder, workspaceScopeOf } from "@/client/entities/workspace";
import { WorktreePanel } from "@/client/widgets/worktree-panel";
import { ProjectCanvas, type CanvasPanel, type CanvasScope, type ProjectMenuActions, type SiaTab } from "@/client/widgets/project-graph";
import { openInPanel, useDocViewerStore } from "@/client/features/view-doc";
import { DocPanel, QuickOpen } from "@/client/widgets/doc-panel";
import { useFileExplorerStore } from "@/client/features/browse-files";
import { CanvasColorSync, CanvasItemColorStyle } from "@/client/features/customize-canvas-color";
import { PromptColorSync } from "@/client/features/customize-prompt-color";

interface SectionProps {
  title: string;
  count: number;
  hint: string;
  status: keyof typeof SECTION_DOT;
  strong?: boolean;
  children: React.ReactNode;
}

const SECTION_DOT = {
  ask: "bg-ask",
  now: "bg-now",
  paused: "shadow-[inset_0_0_0_1.5px_var(--accent)]",
  dormant: "outline-1 -outline-offset-1 outline-dashed outline-faint",
  wait: "shadow-[inset_0_0_0_1.5px_var(--faint)]",
} as const;

type LaterGroup = "working" | "paused" | "dormant" | "resting";

const LATER_SECTIONS: { key: LaterGroup; title: string; status: keyof typeof SECTION_DOT; hint: string }[] = [
  { key: "working", title: "에이전트 작업 중", status: "now", hint: "에이전트가 아직 답을 쓰는 중. 오래 돈 순. 줄을 누르면 펼쳐져요" },
  { key: "paused", title: "멈춤", status: "paused", hint: "Esc로 멈춘 세션. 최근 순. 다시 보내면 이어서 일해요" },
  { key: "dormant", title: "잠자는 중", status: "dormant", hint: "2시간 넘게 손대지 않은 세션. 최근 순. 줄을 누르면 펼쳐져요" },
  { key: "resting", title: "쉬는 중", status: "wait", hint: "정리한 것과 쉬는 세션. 줄을 누르면 펼쳐져요" },
];

function Section({
  title,
  count,
  hint,
  status,
  strong = false,
  children,
}: SectionProps) {
  return (
    <section
      className={`grid grid-cols-1 gap-x-6 gap-y-4 pt-4 lg:grid-cols-[176px_minmax(0,1fr)] ${
        strong ? "border-t-2 border-fg" : "border-t border-hair"
      }`}
    >
      <div>
        <h2 className="flex items-center gap-2 text-[14px] leading-[1.7] font-bold">
          <span className={`size-2 rounded-full ${SECTION_DOT[status]}`} />
          {title}
          <span className="font-semibold text-muted">{count}</span>
        </h2>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">{hint}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

type OverviewView = "canvas" | "turn" | "stage";

const VIEW_OPTIONS: { key: OverviewView; label: string }[] = [
  { key: "canvas", label: "Sia Canvas" },
  { key: "turn", label: "차례별" },
  { key: "stage", label: "단계별" },
];

const asView = (value: string | undefined): OverviewView => VIEW_OPTIONS.find((option) => option.key === value)?.key ?? "canvas";

interface ViewToggleProps {
  view: OverviewView;
  onChange: (view: OverviewView) => void;
}

function ViewToggle({ view, onChange }: ViewToggleProps) {
  return (
    <div className="flex rounded-full bg-tint p-0.5 text-[13px] font-semibold">
      {VIEW_OPTIONS.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={view === option.key}
          onClick={() => onChange(option.key)}
          className={`rounded-full px-3.5 py-1.5 leading-none ${view === option.key ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

interface JumpTarget {
  repo: string;
  targets: string[];
}

const FALLBACK_PROJECT: ProjectSummary = { repo: "", autoMode: "company" };

const ALL_SCOPE: CanvasScope = { kind: "all" };

const SEARCH_INPUT_CLASS =
  "w-full max-w-md rounded-full bg-tint px-4 py-1.5 text-[14px] outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

function worktreeMatches(worktree: WorktreeSummary, needle: string) {
  return [
    worktree.repo,
    worktree.name,
    worktree.branch,
    ...worktree.flowTasks.map((task) => `${task.taskId} ${task.title}`),
  ].some((value) => value?.toLowerCase().includes(needle));
}

function agentMatches(
  agent: AgentCard,
  worktree: WorktreeSummary | undefined,
  needle: string,
) {
  if (!needle) return true;
  return (
    (worktree ? worktreeMatches(worktree, needle) : false) ||
    [
      agent.repo,
      agent.worktreeName,
      agent.branch,
      agent.prompt,
      agent.lastMessage,
    ].some((value) => value?.toLowerCase().includes(needle))
  );
}


interface SiaCloseLayerProps {
  onCanvas: boolean;
  fullScreen: boolean;
}

/** Hooks 시아's panel into ⌘W from below the board's loading return, where the canvas is known. */
function SiaCloseLayer(props: SiaCloseLayerProps) {
  useSiaPanelCloseLayer(props);
  return null;
}

export function DashboardLoading() {
  return (
    <main className="flex flex-col items-start gap-4 px-12 py-14 text-[14px] text-muted">
      <p>에이전트 상태를 불러오는 중…</p>
    </main>
  );
}

interface DashboardProps {
  initialBoard?: BoardSnapshot | null;
}

export function Dashboard({ initialBoard = null }: DashboardProps) {
  const boardQuery = useBoard(initialBoard);
  const board = boardQuery.data ?? null;
  const error = boardQuery.error ? errorMessage(boardQuery.error) : null;
  const scope = workspaceScopeOf(useSearchParams());
  const prefs = useWorkspacePrefs(scope);
  // A window opened on one sidebar page shows only that page: no sidebar, and it never moves off it.
  const pageWindow = scope?.kind === "page";
  const rest = useRestOverrides();
  const hasDocTabs = useDocViewerStore((state) => state.tabs.length > 0);
  const treeShown = useFileExplorerStore((state) => state.treeOpen && state.root !== null);
  const docOpen = hasDocTabs || treeShown;
  const [query, setQuery] = useState("");
  const [viewKeys, writeView] = useStoredList("agent-control:overview-view");
  const view = asView(viewKeys[0]);
  const [focusKeys, writeFocus] = useStoredList("agent-control:overview-focus");
  const [jump, setJump] = useState<JumpTarget | null>(null);
  const handledJump = useRef<JumpTarget | null>(null);
  const queryClient = useQueryClient();
  const startPendingLaunch = usePendingLaunchStore((state) => state.start);
  const cancelPendingLaunch = usePendingLaunchStore((state) => state.cancel);

  useEffect(() => {
    if (board) usePendingLaunchStore.getState().settle(board.agents);
  }, [board]);

  const jumpTo = (repo: string, targets: string[], worktreeId?: string) => {
    setJump({ repo, targets });
    if (worktreeId) prefs.selectWorktree(repo, worktreeId);
    else prefs.selectRepo(repo);
  };

  useEffect(() => {
    if (
      !jump ||
      handledJump.current === jump ||
      prefs.selectedRepo !== jump.repo
    )
      return;
    handledJump.current = jump;
    const card = jump.targets
      .map((target) => document.querySelector(`[data-card-id="${CSS.escape(target)}"]`))
      .find((found): found is HTMLElement => found instanceof HTMLElement);
    if (card) {
      card.focus({ preventScroll: true });
      return;
    }
    const element = jump.targets
      .map((target) =>
        document.querySelector<HTMLElement>(
          `[data-jump="${CSS.escape(target)}"]`,
        ),
      )
      .find((found) => found !== null);
    element?.scrollIntoView({ block: "start" });
    element
      ?.querySelector<HTMLElement>("[data-card]")
      ?.focus({ preventScroll: true });
  }, [jump, prefs.selectedRepo]);

  const runAction = async (action: ActionRequest) => {
    if (action.type === "open-artifact" && openInPanel(action.target)) return;
    const pendingId =
      action.type === "launch-agent"
        ? startPendingLaunch(action.worktreePath, board?.agents ?? [])
        : null;
    try {
      await postAction(action);
      if (pendingId) void queryClient.invalidateQueries({ queryKey: boardKeys.all });
    } catch (actionError) {
      if (pendingId) cancelPendingLaunch(pendingId);
      toastError("action", actionError, { type: action.type });
    } finally {
      // A batch close that partly fails still counted the sessions that did close.
      if (action.type === "close-terminal" || action.type === "close-terminals") void queryClient.invalidateQueries({ queryKey: tokenKeys.all });
    }
  };

  const folded = foldWorkers(board?.agents ?? []);
  const needsMeCount = groupAgents(folded.top, rest.restOf).needsMe
    .length;
  const jumpToAgent = (agent: AgentCard) => {
    if (agent.orchestration?.conductor?.bot && !pageWindow) {
      prefs.openBot();
      return;
    }
    if (pageWindow) {
      openSessionWindow(agent.id);
      return;
    }
    requestJump(agent.id);
    jumpTo(agent.repo, [agent.id, agent.worktreeId], agent.worktreeId);
  };
  useAttention(board?.agents ?? null, needsMeCount, folded.foldedIds, jumpToAgent);
  useSessionDock({ main: scope === null, agents: board?.agents ?? null, selectRepo: prefs.selectRepo });
  useKeyboardNav();
  const siaOpen = useSiaPanelOpen();
  useSiaPanelShortcut(() => prefs.showingBot);
  const [conductorIn, setConductorIn] = useState<WorktreeSummary | null>(null);
  useCloseShortcut();
  useCloseLayer(conductorIn !== null, () => setConductorIn(null));
  const arrivingAgents = board?.agents ?? null;
  useEffect(() => {
    if (!arrivingAgents) return;
    for (const id of settleArrivals(arrivingAgents)) requestDock(id);
  }, [arrivingAgents]);

  if (!board) {
    if (!error) return <DashboardLoading />;
    return (
      <main className="flex flex-col items-start gap-4 px-12 py-14 text-[14px] text-muted">
        <p>{`보드를 불러오지 못했습니다: ${error}`}</p>
      </main>
    );
  }

  const now = board.fetchedAt;
  const projectByRepo = new Map(
    board.projects.map((project) => [project.repo, project]),
  );
  const worktreeById = new Map(
    board.worktrees.map((worktree) => [worktree.worktreeId, worktree]),
  );
  const modeOfRepo = (repo: string) =>
    prefs.modeOf(projectByRepo.get(repo) ?? { ...FALLBACK_PROJECT, repo });

  const progressOf = (
    worktree: WorktreeSummary | undefined,
  ): CardProgress | null => {
    const task = worktree?.flowTasks[0];
    if (!worktree || !task) return null;
    return {
      taskId: task.taskId,
      title: task.title,
      steps: buildSteps(modeOfRepo(worktree.repo), task, worktree.pullRequest),
      roundDoc: roundDocOf(task),
    };
  };

  const renderCard = (agent: AgentCard, withProgress: boolean, chatLayout: ChatLayout, surface: CardSurface = "card", thread: ThreadSlots | null = null) => (
    <AgentCardView
      key={agent.id}
      agent={agent}
      now={now}
      progress={
        withProgress ? progressOf(worktreeById.get(agent.worktreeId)) : null
      }
      worktreePr={worktreeById.get(agent.worktreeId)?.pullRequest ?? null}
      rest={rest.restOf(agent)}
      chatLayout={chatLayout}
      surface={surface}
      onRest={(kind) => rest.setRest([agent], kind)}
      onAction={runAction}
      chatLead={thread?.chatLead}
      minimalHeader={thread?.minimalHeader}
      headerAside={thread?.headerAside}
    />
  );

  const withProgressCard = (agent: AgentCard) => renderCard(agent, true, "box");
  const projectViewCard = (agent: AgentCard) => renderCard(agent, false, "page");
  const canvasPanelCard = (agent: AgentCard) => renderCard(agent, false, "page", "flush");

  const focused = new Set(focusKeys.filter((repo) => projectByRepo.has(repo)));
  const toggleFocus = (repo: string) =>
    writeFocus(
      focused.has(repo)
        ? [...focused].filter((item) => item !== repo)
        : [...focused, repo],
    );
  const inFocus = (repo: string) => focused.size === 0 || focused.has(repo);
  const focusedAgents = board.agents.filter((agent) => inFocus(agent.repo));
  const focusedWorktrees = board.worktrees
    .filter((worktree) => inFocus(worktree.repo))
    .sort(
      (a, b) =>
        a.repo.localeCompare(b.repo) ||
        a.name.localeCompare(b.name) ||
        a.worktreeId.localeCompare(b.worktreeId),
    );
  const focusGroups = groupAgents(
    foldWorkers(focusedAgents).top,
    rest.restOf,
  );

  const needle = query.trim().toLowerCase();
  const visibleAgents = focusedAgents.filter((agent) =>
    agentMatches(agent, worktreeById.get(agent.worktreeId), needle),
  );
  const visibleWorktrees = needle
    ? focusedWorktrees.filter(
        (worktree) =>
          worktreeMatches(worktree, needle) ||
          visibleAgents.some(
            (agent) => agent.worktreeId === worktree.worktreeId,
          ),
      )
    : focusedWorktrees;
  const visibleFold = foldWorkers(visibleAgents);
  const visibleGroups = groupAgents(visibleFold.top, rest.restOf);

  const inputAgents = folded.top.filter(needsInput);
  const selectedRepo =
    prefs.selectedRepo && projectByRepo.has(prefs.selectedRepo)
      ? prefs.selectedRepo
      : null;
  const onPage = prefs.showingSessions || prefs.showingTodo || prefs.showingDiff || prefs.showingBot;
  const onAllCanvas = selectedRepo === null && view === "canvas" && !onPage;
  // The canvas carries the document tabs in its own right panel, so the floating one stays away.
  const onCanvas = onAllCanvas || (selectedRepo !== null && prefs.selectedWorktreeId === null && !onPage);
  // App conductors belong to no project, so no focus or search hides them. sia sits above them all and has her own page.
  const canvasAgents = [
    ...visibleAgents,
    ...board.agents.filter((agent) => !agent.repo && agent.orchestration?.conductor && !agent.orchestration.conductor.bot && !visibleAgents.includes(agent)),
  ];
  const sia = botTeam(board.agents, SIA_BOT_ID);
  const siaGroups = groupAgents(sia.members, rest.restOf);
  const botCounts = { needsInput: sia.members.filter(needsInput).length, needsMe: siaGroups.needsMe.length, working: siaGroups.working.length };
  const focusInput = inputAgents.filter((agent) => inFocus(agent.repo));
  const allCounts = { needsInput: focusInput.length, needsMe: focusGroups.needsMe.length, working: focusGroups.working.length };
  // sia's workers sit in projects too, so the menu button counts each session once.
  const countOnce = (...lists: AgentCard[][]) => new Set(lists.flat().map((agent) => agent.id)).size;
  const menuCounts = {
    needsInput: countOnce(focusInput, sia.members.filter(needsInput)),
    needsMe: countOnce(focusGroups.needsMe, siaGroups.needsMe),
    working: countOnce(focusGroups.working, siaGroups.working),
  };
  const noCounts = { needsInput: 0, needsMe: 0, working: 0 };
  const pages: PalettePage[] = [
    {
      key: "all",
      label: "Sia Canvas",
      ...(focused.size > 0 ? { note: `포커스 ${focused.size}` } : {}),
      active: selectedRepo === null && !onPage,
      counts: allCounts,
      run: () => prefs.selectRepo(null),
    },
    { key: "sessions", label: "지난 세션", active: prefs.showingSessions, counts: noCounts, run: prefs.openSessions, openWindow: () => openPageWindow("sessions") },
    { key: "todo", label: "할일", active: prefs.showingTodo, counts: noCounts, run: prefs.openTodo, openWindow: () => openPageWindow("todo") },
    { key: "bot", label: "sia", active: prefs.showingBot, counts: botCounts, run: prefs.openBot },
    { key: "diff", label: "변경", active: prefs.showingDiff, counts: noCounts, run: prefs.openDiff, openWindow: () => openPageWindow("diff") },
  ];
  const siaFloating = siaOpen && !onCanvas && !prefs.showingBot;
  // Off the canvas both panels take the right edge; 시아 covers the document until she is closed.
  const floatingDocOpen = docOpen && !onCanvas && !siaFloating;
  const openSiaFull = () => {
    closeSiaPanel();
    prefs.openBot();
  };
  const siaChat = (
    <BotChat
      session={sia.bot}
      worktrees={board.worktrees}
      now={now}
      inPanel
      onFullScreen={openSiaFull}
      {...(onCanvas ? {} : { onClose: closeSiaPanel })}
      renderSession={(agent, thread) => renderCard(agent, false, "page", "flush", thread)}
      renderSteps={(steps) => <ChatSteps steps={steps} working={false} />}
    />
  );
  const siaTab = { content: siaChat, open: siaOpen, onOpen: openSiaPanel, onClose: closeSiaPanel };
  const launcherPages: LauncherPage[] = [
    { key: "canvas", label: "Sia Canvas", active: !onPage, run: () => prefs.selectRepo(null) },
    { key: "todo", label: "할 일", active: prefs.showingTodo, run: prefs.openTodo },
    { key: "sessions", label: "지난 세션", active: prefs.showingSessions, run: prefs.openSessions },
    { key: "diff", label: "변경", active: prefs.showingDiff, run: prefs.openDiff },
  ];
  // What the quick menu and the 시아 button open lands on a canvas: the one in view, or its project's.
  const showOnCanvas = (repo: string) => {
    if (!onAllCanvas) prefs.selectRepo(repo);
  };
  const openTerminalIn = (worktree: WorktreeSummary) => {
    expectArrival(worktree.path, "shell", board.agents);
    showOnCanvas(worktree.repo);
    void runAction({ type: "open-terminal", worktreePath: worktree.path });
  };
  const newSessionIn = (worktree: WorktreeSummary) => {
    expectArrival(worktree.path, "session", board.agents);
    showOnCanvas(worktree.repo);
    void runAction({ type: "launch-agent", worktreePath: worktree.path, prompt: "" });
  };
  const focusSession = (agent: AgentCard) => {
    showOnCanvas(agent.repo);
    requestDock(agent.id);
  };
  const viewedWorktree = board.worktrees.find((worktree) => worktree.worktreeId === prefs.selectedWorktreeId) ?? null;
  const viewedRepoWorktrees = selectedRepo !== null && !onPage ? board.worktrees.filter((worktree) => worktree.repo === selectedRepo) : null;
  const openTarget = !onPage ? (viewedWorktree ?? (viewedRepoWorktrees?.length === 1 ? viewedRepoWorktrees[0]! : null)) : null;
  const openSection = (close: () => void) => (
    <OpenSection
      worktrees={viewedRepoWorktrees ?? focusedWorktrees}
      target={openTarget}
      onNewSession={newSessionIn}
      onOpenTerminal={openTerminalIn}
      onConductor={setConductorIn}
      onDone={close}
    />
  );
  const openCard = (cardId: string) => {
    requestTodoCard(cardId);
    prefs.openTodo();
  };
  const projectMenu: ProjectMenuActions = {
    open: prefs.selectRepo,
    openWindow: openWorkspaceWindow,
    isFocused: (repo) => focused.has(repo),
    toggleFocus,
    modeLabel: (repo) => (modeOfRepo(repo) === "company" ? "회사" : "개인"),
    toggleMode: (repo) => {
      const project = projectByRepo.get(repo);
      if (project) prefs.toggleMode(project);
    },
    remove: (repo) =>
      void runAction({ type: "remove-project", repo }).then(() => {
        if (prefs.selectedRepo === repo) prefs.selectRepo(null);
        void queryClient.invalidateQueries({ queryKey: boardKeys.all });
      }),
  };

  return (
    <div className={siaFloating ? "md:pr-[var(--canvas-panel-w,440px)]" : floatingDocOpen ? "md:pr-[var(--doc-panel-w,50vw)]" : ""}>
      {siaFloating && (
        <aside aria-label="시아" className="fixed inset-y-0 right-0 z-[45] flex w-[var(--canvas-panel-w,440px)] flex-col border-l border-hair bg-bg">
          {siaChat}
        </aside>
      )}
      {!onCanvas && !siaFloating && <DocPanel agents={board.agents} />}
      <QuickOpen fallbackRoot={board.worktrees.find((worktree) => worktree.worktreeId === prefs.selectedWorktreeId)?.path ?? null} />
      <InputAlerts agents={inputAgents} now={now} docOpen={floatingDocOpen} onOpen={jumpToAgent} />
      <CommandPalette
        board={board}
        pages={pages}
        onSelectRepo={prefs.selectRepo}
        onSelectWorktree={prefs.selectWorktree}
        currentWorktreeId={prefs.selectedWorktreeId}
        onOpenTerminal={openTerminalIn}
        onNewSession={newSessionIn}
        onFocusSession={focusSession}
      />
      {conductorIn && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="지휘자 열기"
          className="fixed inset-0 z-50 flex items-start justify-center bg-fg/20 px-4 pt-[12vh]"
          onMouseDown={() => setConductorIn(null)}
          onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
            if (event.key === "Escape") setConductorIn(null);
          }}
        >
          <div className="w-full max-w-lg rounded-[14px] bg-bg p-4 shadow-[0_24px_64px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]" onMouseDown={(event: React.MouseEvent<HTMLDivElement>) => event.stopPropagation()}>
            <ConductorLauncher
              worktreePath={conductorIn.path}
              scope="worktree"
              scopeName={`${conductorIn.repo} · ${conductorIn.name}`}
              onClose={() => setConductorIn(null)}
              onLaunched={() => {
                showOnCanvas(conductorIn.repo);
                setConductorIn(null);
              }}
            />
          </div>
        </div>
      )}
      <SiaCloseLayer onCanvas={onCanvas} fullScreen={prefs.showingBot} />
      <ProjectCommandHost />
      <RemoveWorktreeHost />
      <PromptColorSync />
      <CanvasColorSync />
      <CanvasItemColorStyle />
      {!pageWindow && (
        <SiaLauncher
          counts={menuCounts}
          siaWorking={sia.bot?.state === "working"}
          pages={launcherPages}
          onTalk={() => (prefs.showingBot ? undefined : toggleSiaPanel())}
          talking={prefs.showingBot || siaOpen}
          onQuickMenu={openPalette}
          openSection={openSection}
          fetchedAt={board.fetchedAt}
          error={error}
          rightInset={onCanvas || siaFloating ? "canvas" : floatingDocOpen ? "doc" : null}
        />
      )}

      <main
        className={
          onCanvas
            ? "flex h-dvh min-w-0 flex-col"
            : `mx-auto flex max-w-[1920px] min-w-0 flex-col px-5 md:px-12 ${
                selectedRepo !== null && !onPage
                  ? "gap-6 pt-8"
                  : `gap-16 pt-14 ${prefs.showingBot ? "min-h-dvh pb-36 has-[[data-fills-window]]:pb-0" : "pb-36"}`
              }`
        }
      >
        {prefs.showingSessions ? (
          <SessionsPage onAction={runAction} />
        ) : prefs.showingTodo ? (
          <TodoBoardPage
            repos={board.projects.map((project) => project.repo)}
            agents={board.agents}
            worktrees={board.worktrees}
            now={board.fetchedAt}
            modeOf={modeOfRepo}
            onAction={runAction}
            onJumpToAgent={jumpToAgent}
          />
        ) : prefs.showingBot ? (
          <BotPage
            session={sia.bot}
            worktrees={board.worktrees}
            now={now}
            renderSession={(agent, thread) => renderCard(agent, false, "page", "card", thread)}
            renderSteps={(steps) => <ChatSteps steps={steps} working={false} />}
          />
        ) : prefs.showingDiff ? (
          <DiffTab worktrees={board.worktrees} />
        ) : onAllCanvas ? (
          <ProjectCanvas
            key=":all"
            scope={ALL_SCOPE}
            worktrees={visibleWorktrees}
            agents={canvasAgents}
            everyAgent={board.agents}
            modeOf={modeOfRepo}
            now={now}
            header={
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h1 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">Sia Canvas</h1>
                  <ViewToggle view={view} onChange={(next) => writeView([next])} />
                </div>
                <input
                  type="search"
                  value={query}
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
                  placeholder="캔버스 거르기 · 프로젝트, 브랜치, 작업, 요청, 답변"
                  className={SEARCH_INPUT_CLASS}
                />
                <FocusChips
                  items={board.projects
                    .map((project) => project.repo)
                    .filter((repo) => focused.has(repo))
                    .map((repo) => ({ key: repo, label: repo }))}
                  onRemove={toggleFocus}
                  onClear={() => writeFocus([])}
                />
              </div>
            }
            renderCard={canvasPanelCard}
            onAction={runAction}
            onOpenWorktree={(worktreeId) => {
              const worktree = worktreeById.get(worktreeId);
              if (worktree) prefs.selectWorktree(worktree.repo, worktreeId);
            }}
            onOpenElsewhere={prefs.selectWorktree}
            onOpenProject={prefs.selectRepo}
            projectMenu={projectMenu}
            sia={{ agent: sia.bot }}
            siaTab={siaTab}
            repos={board.projects.map((project) => project.repo).filter((repo) => inFocus(repo) && (!needle || visibleAgents.some((agent) => agent.repo === repo)))}
            onOpenSia={openSiaPanel}
            onOpenCard={openCard}
            renderPanel={(panel) => <DocPanel agents={board.agents} lead={panel} />}
          />
        ) : selectedRepo === null ? (
          <>
            <header>
              <h1 className="text-[36px] leading-[1.15] font-bold tracking-[-0.025em]">
                전체
              </h1>
              <p className="mt-2.5 text-[13px] text-muted">
                내 차례 {focusGroups.needsMe.length} · 에이전트 작업 중{" "}
                {focusGroups.working.length} · 멈춤 {focusGroups.paused.length} · 잠자는 중{" "}
                {focusGroups.dormant.length} · 쉬는 중 {focusGroups.resting.length} · 프로젝트{" "}
                {focused.size > 0
                  ? `${focused.size}/${board.projects.length}`
                  : board.projects.length}
              </p>
              <FocusChips
                items={board.projects
                  .map((project) => project.repo)
                  .filter((repo) => focused.has(repo))
                  .map((repo) => ({ key: repo, label: repo }))}
                onRemove={toggleFocus}
                onClear={() => writeFocus([])}
              />

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <ViewToggle view={view} onChange={(next) => writeView([next])} />
                <input
                  type="search"
                  value={query}
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                    setQuery(event.target.value)
                  }
                  placeholder="이 화면 거르기 · 프로젝트, 브랜치, 작업, 요청, 답변"
                  className={SEARCH_INPUT_CLASS}
                />
                {needle && (
                  <span className="text-[12px] text-muted">
                    에이전트 {visibleAgents.length} · worktree{" "}
                    {visibleWorktrees.length}
                  </span>
                )}
              </div>
              <div className="mt-4">
                <AllLaunch worktrees={focusedWorktrees} />
              </div>
            </header>

            {view === "stage" ? (
              <StageBoard
                worktrees={visibleWorktrees}
                agents={visibleAgents}
                modeOfRepo={modeOfRepo}
                restOf={rest.restOf}
                onJump={(repo, worktreeId) => jumpTo(repo, [worktreeId], worktreeId)}
                onOpenDoc={(target) => void runAction({ type: "open-artifact", target })}
              />
            ) : (
              <>
                <Section
                  title="내 차례"
                  count={visibleGroups.needsMe.length}
                  status="ask"
                  strong
                  hint="에이전트가 답을 끝내고 나를 기다리는 것들. 막힘·내 입력 대기 → 새 결과 → 나머지, 같은 순위는 오래 기다린 순"
                >
                  {visibleGroups.needsMe.length === 0 ? (
                    <p className="text-[15px] text-muted">
                      지금 확인할 에이전트가 없어요.
                    </p>
                  ) : (
                    <AgentList
                      agents={visibleGroups.needsMe}
                      now={now}
                      showRepo
                      renderCard={withProgressCard}
                      onJump={jumpToAgent}
                      workersOf={visibleFold.workersOf}
                      onAction={runAction}
                      selectionPool={visibleFold.top}
                    />
                  )}
                </Section>

                {LATER_SECTIONS.filter((section) => visibleGroups[section.key].length > 0).map((section) => (
                  <Section
                    key={section.key}
                    title={section.title}
                    count={visibleGroups[section.key].length}
                    status={section.status}
                    hint={section.hint}
                  >
                    <AgentList
                      agents={visibleGroups[section.key]}
                      now={now}
                      showRepo
                      renderCard={withProgressCard}
                      onJump={jumpToAgent}
                      workersOf={visibleFold.workersOf}
                      onAction={runAction}
                      selectionPool={visibleFold.top}
                    />
                  </Section>
                ))}
              </>
            )}
          </>
        ) : (
          <ProjectView
            key={selectedRepo}
            repo={selectedRepo}
            selectedWorktreeId={prefs.selectedWorktreeId}
            worktrees={board.worktrees.filter(
              (worktree) => worktree.repo === selectedRepo,
            )}
            features={board.features}
            agents={foldWorkers(
              board.agents.filter((agent) => agent.repo === selectedRepo),
            )}
            mode={modeOfRepo(selectedRepo)}
            now={now}
            restOf={rest.restOf}
            renderCard={projectViewCard}
            renderPanelCard={canvasPanelCard}
            expandedId={jump?.targets[0] ?? null}
            onAction={runAction}
            focused={focused.has(selectedRepo)}
            onToggleFocus={() => toggleFocus(selectedRepo)}
            onOpenWorktree={(worktreeId) => prefs.selectWorktree(selectedRepo, worktreeId)}
            everyAgent={board.agents}
            onOpenElsewhere={prefs.selectWorktree}
            renderPanel={(panel) => <DocPanel agents={board.agents} lead={panel} />}
            sia={sia.bot}
            siaTab={siaTab}
            onOpenSia={openSiaPanel}
            onOpenCard={openCard}
            onOpenAll={() => prefs.selectRepo(null)}
            onOpenCanvas={() => prefs.selectRepo(selectedRepo)}
          />
        )}
      </main>
    </div>
  );
}

function rowOf(feature: FeatureSummary, worktree: WorktreeSummary) {
  return (
    feature.rows.find((row) => row.worktree === worktree.path) ??
    feature.rows.find(
      (row) => worktree.branch !== null && row.branch === worktree.branch,
    ) ??
    null
  );
}

interface ProjectViewProps {
  repo: string;
  selectedWorktreeId: string | null;
  worktrees: WorktreeSummary[];
  features: FeatureSummary[];
  agents: FoldedAgents;
  mode: WorkflowMode;
  now: number;
  restOf: RestOf;
  renderCard: (agent: AgentCard) => React.ReactNode;
  /** The session card drawn in the canvas side panel, where the panel itself is the card's edge. */
  renderPanelCard: (agent: AgentCard) => React.ReactNode;
  expandedId: string | null;
  onAction: (action: ActionRequest) => Promise<void>;
  focused: boolean;
  onToggleFocus: () => void;
  onOpenWorktree: (worktreeId: string) => void;
  everyAgent: AgentCard[];
  onOpenElsewhere: (repo: string, worktreeId: string) => void;
  renderPanel: (panel: CanvasPanel) => React.ReactNode;
  /** 시아's session, or null while she sleeps; drawn as a dashed spot over the project. */
  sia: AgentCard | null;
  onOpenSia: () => void;
  onOpenCard: (cardId: string) => void;
  /** Back to the 시아 canvas over every project. */
  onOpenAll: () => void;
  /** Back to this project's canvas from a worktree's list. */
  onOpenCanvas: () => void;
  siaTab: SiaTab;
}

function ProjectView({
  repo,
  selectedWorktreeId,
  worktrees,
  features,
  agents,
  mode,
  now,
  restOf,
  renderCard,
  renderPanelCard,
  expandedId,
  onAction,
  focused,
  onToggleFocus,
  onOpenWorktree,
  everyAgent,
  onOpenElsewhere,
  renderPanel,
  sia,
  onOpenSia,
  onOpenCard,
  onOpenAll,
  onOpenCanvas,
  siaTab,
}: ProjectViewProps) {
  const { ordered } = useWorktreeOrder(repo, worktrees);
  const worktree =
    ordered.find((candidate) => candidate.worktreeId === selectedWorktreeId) ?? ordered[0] ?? null;
  const terminalHandlesOf = (target: WorktreeSummary) =>
    agents.top
      .filter((agent) => agent.worktreeId === target.worktreeId)
      .flatMap((agent) => [agent, ...agents.workersOf(agent)])
      .flatMap((agent) => (agent.terminalHandle ? [agent.terminalHandle] : []));
  const feature = worktree?.featureId ? (features.find((entry) => entry.id === worktree.featureId) ?? null) : null;

  const panel = worktree ? (
    <WorktreePanel
      key={worktree.worktreeId}
      worktree={worktree}
      featureRow={feature ? rowOf(feature, worktree) : null}
      mode={mode}
      groups={groupAgents(
        agents.top.filter((agent) => agent.worktreeId === worktree.worktreeId),
        restOf,
      )}
      renderAgents={(listed, onReorder, needsMeIds) => (
        <SessionTabs
          worktreeId={worktree.worktreeId}
          agents={listed}
          needsMeIds={
            new Set([
              ...needsMeIds,
              ...groupAgents(listed.flatMap(agents.workersOf), restOf).needsMe.map((agent) => agent.id),
            ])
          }
          focusId={expandedId}
          onReorder={onReorder}
          onNewSession={() => void onAction({ type: "launch-agent", worktreePath: worktree.path, prompt: "" })}
          renderCard={renderCard}
          workersOf={agents.workersOf}
          onAction={onAction}
        />
      )}
      terminalHandles={terminalHandlesOf(worktree)}
      onAction={onAction}
    />
  ) : null;

  const crumbAll = (
    <button type="button" onClick={onOpenAll} className="font-semibold text-muted hover:text-fg hover:underline">
      Sia Canvas
    </button>
  );
  const header = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
      <span className="flex items-center gap-1.5">
        {crumbAll}
        <span aria-hidden className="text-faint">›</span>
        <button type="button" onClick={onOpenCanvas} title="이 프로젝트 캔버스로" className="font-semibold text-fg hover:underline">
          {repo}
        </button>
        {worktree && (
          <>
            <span aria-hidden className="text-faint">›</span>
            <span className="font-mono text-fg">{worktree.branch ?? worktree.name}</span>
          </>
        )}
      </span>
      <span>{mode === "company" ? "회사 워크플로" : "개인 워크플로"}</span>
      <FocusToggle active={focused} onToggle={onToggleFocus} />
    </div>
  );

  if (selectedWorktreeId === null) {
    return (
      <ProjectCanvas
        scope={{ kind: "project", repo }}
        worktrees={ordered}
        agents={agents.top.flatMap((agent) => [agent, ...agents.workersOf(agent)])}
        modeOf={() => mode}
        now={now}
        sia={{ agent: sia, ghost: true }}
        siaTab={siaTab}
        onOpenSia={onOpenSia}
        onOpenCard={onOpenCard}
        header={
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-muted">
            <span className="flex items-baseline gap-1.5">
              {crumbAll}
              <span aria-hidden className="text-faint">›</span>
              <h1 className="text-[26px] leading-tight font-bold tracking-[-0.02em] text-fg">{repo}</h1>
            </span>
            <span>{mode === "company" ? "회사 워크플로" : "개인 워크플로"}</span>
            <FocusToggle active={focused} onToggle={onToggleFocus} />
          </div>
        }
        renderCard={renderPanelCard}
        onAction={onAction}
        onOpenWorktree={onOpenWorktree}
        everyAgent={everyAgent}
        onOpenElsewhere={onOpenElsewhere}
        renderPanel={renderPanel}
      />
    );
  }

  return (
    <>
      {header}
      {!worktree ? (
        <p className="text-[15px] text-muted">이 프로젝트에 워크트리가 없어요.</p>
      ) : feature ? (
        <FeatureGroup feature={feature} onAction={onAction}>
          <div className="pt-4">{panel}</div>
        </FeatureGroup>
      ) : (
        panel
      )}
    </>
  );
}
