"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DiffTab } from "@/client/widgets/intent-diff";
import type { ActionRequest } from "@/common/actions/schema";
import type {
  AgentCard,
  ProjectSummary,
  WorktreeSummary,
} from "@/common/board/types";
import { buildSteps, roundDocOf } from "@/common/workflow/steps";
import type { FeatureSummary, WorkflowMode } from "@/common/workflow/types";
import { postAction } from "@/client/shared/api/actions";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { toastError } from "@/client/shared/model/toastStore";
import { AgentCardView, ChatSteps, requestJump, type CardProgress, type CardSurface, type ChatLayout } from "@/client/widgets/agent-card";
import { botTeam, siaStatus, foldWorkers, groupAgents, needsInput, openSessionWindow, expectArrival, requestDock, settleArrivals, type FoldedAgents } from "@/client/entities/agent";
import { botKeys, saveBot } from "@/client/entities/runner";
import { InputAlerts } from "@/client/widgets/input-alerts";
import { CommandPalette, openPalette, type PalettePage } from "@/client/widgets/command-palette";
import { RemoveWorktreeHost } from "@/client/features/remove-worktree";
import { ProjectCommandHost } from "@/client/features/run-project-command";
import { FeatureGroup } from "@/client/widgets/feature-group";
import { FocusChips, FocusPicker, FocusToggle, focusScope, reposNamed } from "@/client/features/focus-projects";
import { usePendingLaunchStore } from "@/client/features/launch-agent";
import { boardKeys } from "@/client/entities/board";
import { tokenKeys } from "@/client/entities/tokens";
import { requestTodoCard } from "@/client/entities/todo";
import { OpenSection, SideNav, useSideNavFolded, type LauncherPage, type OpenSia } from "@/client/widgets/sia-launcher";
import { ConductorLauncher } from "@/client/features/conduct-sessions";
import { AgentList } from "@/client/widgets/agent-list";
import { SessionsPage } from "@/client/widgets/session-list";
import { SessionTabs } from "@/client/widgets/session-tabs";
import { StageBoard } from "@/client/widgets/stage-board";
import { BotPage, useSiaPick, type ThreadSlots } from "@/client/widgets/bot-page";
import { WorkLogPage } from "@/client/widgets/work-log";
import { useAttention } from "../model/useAttention";
import { useSessionDock } from "../model/useSessionDock";
import { useSiaBots } from "../model/useSiaBots";
import { canvasAgentsOf } from "../model/canvasAgents";
import { AllLaunch } from "./AllLaunch";
import { useKeyboardNav } from "@/client/shared/lib/useKeyboardNav";
import { useCloseLayer, useCloseShortcut } from "@/client/shared/lib/closeLayers";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { useBoard } from "../model/useBoard";
import { useRestOverrides, type RestOf } from "@/client/entities/agent";
import { openPageWindow, openWorkspaceWindow, useWorkspacePrefs, useWorktreeOrder, workspaceScopeOf } from "@/client/entities/workspace";
import { WorktreePanel } from "@/client/widgets/worktree-panel";
import { canvasKey, dropAim, ProjectCanvas, requestAim, returnFromAim, type CanvasPanel, type CanvasScope, type ProjectMenuActions } from "@/client/widgets/project-graph";
import { openInPanel, useDocViewerStore } from "@/client/features/view-doc";
import { DocPanel, QuickOpen } from "@/client/widgets/doc-panel";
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
const ALL_CANVAS = canvasKey(ALL_SCOPE);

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


export function DashboardLoading() {
  return (
    <main className="flex flex-col items-start gap-4 px-12 py-14 text-[14px] text-muted">
      <p>에이전트 상태를 불러오는 중…</p>
    </main>
  );
}

export function Dashboard() {
  const boardQuery = useBoard();
  const board = boardQuery.data ?? null;
  const error = boardQuery.error ? errorMessage(boardQuery.error) : null;
  const scope = workspaceScopeOf(new URLSearchParams(window.location.search));
  const prefs = useWorkspacePrefs(scope);
  // A window opened on one sidebar page shows only that page: no sidebar, and it never moves off it.
  const pageWindow = scope?.kind === "page";
  const rest = useRestOverrides();
  const hasDocTabs = useDocViewerStore((state) => state.tabs.length > 0);
  const docOpen = hasDocTabs;
  const [query, setQuery] = useState("");
  const [viewKeys, writeView] = useStoredList("agent-control:overview-view");
  const view = asView(viewKeys[0]);
  const [focusKeys, writeFocus] = useStoredList("agent-control:overview-focus");
  const [focusWorktreeKeys, writeFocusWorktrees] = useStoredList("agent-control:overview-focus-worktrees");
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

  const sendAction = async (action: ActionRequest): Promise<boolean> => {
    if (action.type === "open-artifact" && openInPanel(action.target)) return true;
    const pendingId =
      action.type === "launch-agent"
        ? startPendingLaunch(action.worktreePath, board?.agents ?? [])
        : null;
    try {
      await postAction(action);
      if (pendingId) void queryClient.invalidateQueries({ queryKey: boardKeys.all });
      return true;
    } catch (actionError) {
      if (pendingId) cancelPendingLaunch(pendingId);
      toastError("action", actionError, { type: action.type });
      return false;
    } finally {
      // A batch close that partly fails still counted the sessions that did close.
      if (action.type === "close-terminal" || action.type === "close-terminals") void queryClient.invalidateQueries({ queryKey: tokenKeys.all });
    }
  };

  const runAction = async (action: ActionRequest): Promise<void> => {
    await sendAction(action);
  };

  const folded = foldWorkers(board?.agents ?? []);
  const needsMeCount = groupAgents(folded.top, rest.restOf).needsMe
    .length;
  const jumpToAgent = (agent: AgentCard) => {
    const botId = agent.orchestration?.conductor?.bot;
    if (botId && !pageWindow) {
      openSiaPage(botId);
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
  const siaBots = useSiaBots();
  const [pickedSia, pickSia] = useSiaPick();
  const navFolded = useSideNavFolded();
  const openSiaPage = (botId: string) => {
    pickSia(botId);
    prefs.openBot();
  };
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
      worktree={worktreeById.get(agent.worktreeId) ?? null}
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
  const focusedPlaces = focusWorktreeKeys.flatMap((worktreeId) => worktreeById.get(worktreeId) ?? []);
  const aimAtFocus = (repos: string[]) => (repos.length > 0 ? requestAim(ALL_CANVAS, { kind: "projects", repos }) : dropAim());
  const toggleFocus = (repo: string) => {
    const next = focused.has(repo) ? [...focused].filter((item) => item !== repo) : [...focused, repo];
    writeFocus(next);
    aimAtFocus([...next, ...focusedPlaces.map((place) => place.repo)]);
  };
  const toggleWorktreeFocus = (worktreeId: string) => {
    const ids = focusedPlaces.map((place) => place.worktreeId);
    const next = ids.includes(worktreeId) ? ids.filter((item) => item !== worktreeId) : [...ids, worktreeId];
    writeFocusWorktrees(next);
    aimAtFocus([...focused, ...next.flatMap((id) => worktreeById.get(id)?.repo ?? [])]);
  };
  const clearFocus = () => {
    writeFocus([]);
    writeFocusWorktrees([]);
    dropAim();
  };
  const focus = focusScope([...focused], focusedPlaces);
  const inFocus = focus.includesRepo;
  const focusChips = [
    ...[...focused].map((repo) => ({ key: repo, label: repo })),
    ...focusedPlaces.map((place) => ({ key: `wt:${place.worktreeId}`, label: `${place.repo} · ${place.name}` })),
  ];
  const removeFocusChip = (key: string) => (key.startsWith("wt:") ? toggleWorktreeFocus(key.slice("wt:".length)) : toggleFocus(key));
  const focusCount = focused.size + focusedPlaces.length;
  const focusedAgents = board.agents.filter((agent) => focus.includes(agent));
  const focusedWorktrees = board.worktrees
    .filter((worktree) => focus.includes(worktree))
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
  const canvasRepos = board.projects
    .map((project) => project.repo)
    .filter((repo) => inFocus(repo) && (!needle || visibleAgents.some((agent) => agent.repo === repo) || visibleWorktrees.some((worktree) => worktree.repo === repo)));
  const onCanvasSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") returnFromAim(ALL_CANVAS);
    if (event.key !== "Enter" || !needle) return;
    const named = reposNamed(canvasRepos, needle);
    requestAim(ALL_CANVAS, { kind: "projects", repos: named.length > 0 ? named : canvasRepos }, { comeBack: true });
  };
  const showHiddenAgent = (agent: AgentCard) => {
    if (!focus.includes(agent)) clearFocus();
    if (!agentMatches(agent, worktreeById.get(agent.worktreeId), needle)) setQuery("");
  };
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
  // Sias and other sessions outside every project are drawn whatever the focus or search.
  const canvasAgents = canvasAgentsOf(visibleAgents, board.agents, siaBots, board.worktrees);
  // Every sia is a bot of her own; the ones with a session open are listed in the side menu.
  /** Saves a change to one sia: her name or the project she stands in. */
  const updateSia = (botId: string, change: (bot: NonNullable<typeof siaBots>[number]) => NonNullable<typeof siaBots>[number]) => {
    const bot = siaBots?.find((each) => each.id === botId);
    if (!bot) return;
    saveBot(change(bot))
      .then(() => queryClient.invalidateQueries({ queryKey: botKeys.all }))
      .catch((error: unknown) => toastError("bots", error, { botId }));
  };
  // A sia's name is her own, not her session's: renaming her box renames her, so the name stays after a restart.
  const runCanvasAction = async (action: ActionRequest) => {
    const botId = action.type === "rename-session" ? canvasAgents.find((agent) => agent.session?.id === action.sessionId)?.orchestration?.conductor?.bot : null;
    if (action.type === "rename-session" && botId) return updateSia(botId, (bot) => ({ ...bot, name: action.title.trim() }));
    return sendAction(action);
  };
  const siaTeams = (siaBots ?? []).map((bot) => ({ bot, team: botTeam(board.agents, bot.id) }));
  const siaMembers = [...new Map(siaTeams.flatMap(({ team }) => team.members).map((agent) => [agent.id, agent])).values()];
  const siaGroups = groupAgents(siaMembers, rest.restOf);
  const botCounts = { needsInput: siaMembers.filter(needsInput).length, needsMe: siaGroups.needsMe.length, working: siaGroups.working.length };
  const openSias: OpenSia[] = siaTeams.flatMap(({ bot, team }) => {
    if (!team.bot) return [];
    return [{ id: bot.id, name: bot.name, ...siaStatus(team, rest.restOf), active: prefs.showingBot && bot.id === pickedSia }];
  });
  const focusInput = inputAgents.filter((agent) => focus.includes(agent));
  const allCounts = { needsInput: focusInput.length, needsMe: focusGroups.needsMe.length, working: focusGroups.working.length };
  // sia's workers sit in projects too, so the menu button counts each session once.
  const countOnce = (...lists: AgentCard[][]) => new Set(lists.flat().map((agent) => agent.id)).size;
  const menuCounts = {
    needsInput: countOnce(focusInput, siaMembers.filter(needsInput)),
    needsMe: countOnce(focusGroups.needsMe, siaGroups.needsMe),
    working: countOnce(focusGroups.working, siaGroups.working),
  };
  const noCounts = { needsInput: 0, needsMe: 0, working: 0 };
  const pages: PalettePage[] = [
    {
      key: "all",
      label: "Sia Canvas",
      ...(focusCount > 0 ? { note: `포커스 ${focusCount}` } : {}),
      active: selectedRepo === null && !onPage,
      counts: allCounts,
      run: () => prefs.selectRepo(null),
    },
    { key: "sessions", label: "지난 세션", active: prefs.showingSessions, counts: noCounts, run: prefs.openSessions, openWindow: () => openPageWindow("sessions") },
    { key: "todo", label: "할 일", active: prefs.showingTodo, counts: noCounts, run: prefs.openTodo, openWindow: () => openPageWindow("todo") },
    { key: "bot", label: "시아", active: prefs.showingBot, counts: botCounts, run: prefs.openBot },
    { key: "diff", label: "변경", active: prefs.showingDiff, counts: noCounts, run: prefs.openDiff, openWindow: () => openPageWindow("diff") },
  ];
  // Off the canvas the document panel takes the right edge.
  const floatingDocOpen = docOpen && !onCanvas;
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
  const openSection = (
    <OpenSection
      worktrees={viewedRepoWorktrees ?? focusedWorktrees}
      target={openTarget}
      onNewSession={newSessionIn}
      onOpenTerminal={openTerminalIn}
      onConductor={setConductorIn}
      onDone={() => undefined}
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
    isWorktreeFocused: (worktreeId) => focusedPlaces.some((place) => place.worktreeId === worktreeId),
    toggleWorktreeFocus,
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
    <div className={`${!pageWindow && !navFolded ? "pl-[var(--sidebar-w,256px)]" : ""} ${floatingDocOpen ? "md:pr-[var(--doc-panel-w,50vw)]" : ""}`}>
      {!onCanvas && <DocPanel agents={board.agents} />}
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
          aria-label="시아 열기"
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
      <ProjectCommandHost />
      <RemoveWorktreeHost />
      <PromptColorSync />
      <CanvasColorSync />
      <CanvasItemColorStyle />
      {!pageWindow && (
        <SideNav
          counts={menuCounts}
          pages={launcherPages}
          sias={openSias}
          onOpenSia={openSiaPage}
          onAllSias={prefs.openBot}
          onQuickMenu={openPalette}
          openSection={openSection}
          fetchedAt={board.fetchedAt}
          error={error}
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
          <WorkLogPage agents={board.agents} worktrees={board.worktrees} now={board.fetchedAt} onAction={runAction} onJumpToAgent={jumpToAgent} />
        ) : prefs.showingBot ? (
          <BotPage
            sessionOf={(botId) => botTeam(board.agents, botId).bot}
            membersOf={(botId) => {
              const team = botTeam(board.agents, botId);
              return team.members.filter((agent) => agent.id !== team.bot?.id);
            }}
            onJumpToAgent={jumpToAgent}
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
                <div className="flex items-center gap-2">
                  <input
                    type="search"
                    value={query}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
                    onKeyDown={onCanvasSearchKey}
                    placeholder="캔버스 거르기 · 프로젝트, 브랜치, 작업, 요청, 답변"
                    className={SEARCH_INPUT_CLASS}
                  />
                  <FocusPicker
                    projects={board.projects.map((project) => ({
                      repo: project.repo,
                      worktrees: board.worktrees
                        .filter((worktree) => worktree.repo === project.repo)
                        .map((worktree) => ({ worktreeId: worktree.worktreeId, name: worktree.name })),
                    }))}
                    focusedRepos={[...focused]}
                    focusedWorktreeIds={focusedPlaces.map((place) => place.worktreeId)}
                    onToggleProject={toggleFocus}
                    onToggleWorktree={toggleWorktreeFocus}
                  />
                </div>
                <FocusChips items={focusChips} onRemove={removeFocusChip} onClear={clearFocus} />
              </div>
            }
            renderCard={canvasPanelCard}
            onAction={runCanvasAction}
            onMoveSia={(botId, repo) =>
              updateSia(botId, (bot) => ({ ...bot, originProject: repo ? (board.worktrees.find((worktree) => worktree.repo === repo)?.projectPath ?? null) : null }))
            }
            onOpenWorktree={(worktreeId) => {
              const worktree = worktreeById.get(worktreeId);
              if (worktree) prefs.selectWorktree(worktree.repo, worktreeId);
            }}
            onOpenElsewhere={prefs.selectWorktree}
            onOpenProject={prefs.selectRepo}
            projectMenu={projectMenu}
            repos={canvasRepos}
            onShowHidden={showHiddenAgent}
            onOpenSia={openSiaPage}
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
                {focusCount > 0
                  ? `${board.projects.filter((project) => inFocus(project.repo)).length}/${board.projects.length}`
                  : board.projects.length}
              </p>
              <FocusChips items={focusChips} onRemove={removeFocusChip} onClear={clearFocus} />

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
            onAction={sendAction}
            focused={focused.has(selectedRepo)}
            onToggleFocus={() => toggleFocus(selectedRepo)}
            onOpenWorktree={(worktreeId) => prefs.selectWorktree(selectedRepo, worktreeId)}
            everyAgent={board.agents}
            onOpenElsewhere={prefs.selectWorktree}
            renderPanel={(panel) => <DocPanel agents={board.agents} lead={panel} />}
            onOpenSia={openSiaPage}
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
  onAction: (action: ActionRequest) => Promise<boolean | void>;
  focused: boolean;
  onToggleFocus: () => void;
  onOpenWorktree: (worktreeId: string) => void;
  everyAgent: AgentCard[];
  onOpenElsewhere: (repo: string, worktreeId: string) => void;
  renderPanel: (panel: CanvasPanel) => React.ReactNode;
  onOpenSia: (botId: string) => void;
  onOpenCard: (cardId: string) => void;
  /** Back to the 시아 canvas over every project. */
  onOpenAll: () => void;
  /** Back to this project's canvas from a worktree's list. */
  onOpenCanvas: () => void;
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
  onOpenSia,
  onOpenCard,
  onOpenAll,
  onOpenCanvas,
}: ProjectViewProps) {
  const runAction = async (action: ActionRequest): Promise<void> => {
    await onAction(action);
  };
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
          onAction={runAction}
        />
      )}
      terminalHandles={terminalHandlesOf(worktree)}
      onAction={runAction}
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
        <FeatureGroup feature={feature} onAction={runAction}>
          <div className="pt-4">{panel}</div>
        </FeatureGroup>
      ) : (
        panel
      )}
    </>
  );
}
