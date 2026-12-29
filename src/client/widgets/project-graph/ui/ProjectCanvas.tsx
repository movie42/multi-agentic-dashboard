"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ActionRequest } from "@/common/actions/schema";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { LinkKind } from "@/common/orchestration/types";
import { buildSteps, roundDocOf } from "@/common/workflow/steps";
import type { WorkflowMode } from "@/common/workflow/types";
import { fileOverlapsQueryOptions } from "../api/fileOverlapsQuery";
import { addArea, areaOf, assignArea, removeArea, renameArea, toggleArea, useWorktreeAreas } from "@/client/entities/session-area";
import { boundsOf } from "@/common/sketch/ops";
import { homeFrameOf, resolveTree } from "@/common/sketch/tree";
import { flowLinesOf } from "@/common/sketch/wiring";
import { joinScreen, screenLinesOf, screenTaskText } from "@/common/sketch/screenComments";
import type { SketchItem } from "@/common/sketch/types";
import { groupsToAreas, inheritHandedOver, movePositions, pruneCanvas, releaseEnds, resetSize, resizeBox, resolveLayout, setEdgeEnd, tidyViewport, type CanvasState } from "../model/canvasState";
import { minus, rebaseDrawings, replayDrawings } from "../model/drawings";
import { boxSizeOf, drawingReachOf, frameRects, shownRects, sketchFramesOf } from "../model/frames";
import { missingPins, settleLayout, type SettleFocus } from "../model/settle";
import { tidyLayout, type TidyUnit } from "../model/tidy";
import { CLAIM_TTL, claimedSpots, type SpotClaim } from "../model/spotClaims";
import { arrowIdOf, buildGraph, clusterId, projectKey, type GraphEdge, type GraphNode, type ProjectGraph } from "../model/graph";
import { cardLabel, cardsOfAgent, todoBoardQueryOptions } from "@/client/entities/todo";
import type { NodeExtras } from "./NodeBox";
import { PanelOrigin } from "./PanelOrigin";
import { openedBy, openedByLabel } from "@/client/entities/agent";
import { freeSpot } from "../model/placement";
import { areaKey, autoLayout, nearestRect, nodeRect, type Point, type Rect, type Side } from "../model/layout";
import { focusedBox, forgetReturn, requestAim, returnFromAim, takeAim, toggleBoxAim, useCanvasAimStore } from "../model/canvasAim";
import { canvasKey, useCanvasState, type CanvasScope } from "../model/useCanvasState";
import { useSketch } from "../model/useSketch";
import { CanvasStage, type CanvasArea, type MenuTarget } from "./CanvasStage";
import { CanvasMenu } from "./CanvasMenu";
import { closeSessions, menuFor, type ProjectMenuActions } from "./canvasMenuItems";
import { DeleteConfirm, type DeleteRequest } from "./DeleteConfirm";
import { requestRemoveWorktree } from "@/client/features/remove-worktree";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { useStoredListStore } from "@/client/shared/lib/storedListStore";
import type { ScreenPoint } from "@/client/shared/lib/openWindow";
import { openInPanel, useDocViewerStore } from "@/client/features/view-doc";
import { botKeys, botsQueryOptions, removeBot, saveBot, useRunnerSessions } from "@/client/entities/runner";
import type { BotDefinition } from "@/common/bots/types";
import { toastError } from "@/client/shared/model/toastStore";
import { countChips, matchesChips, myTurnSessions, nextMyTurn, openSessionWindow, requestDock, STATE_CHIPS, useRestOverrides, useSessionDockStore, useUnseenTurns, type StateChip } from "@/client/entities/agent";
import { blankTemplate, TemplateEditor } from "@/client/features/edit-template";
import { ItemColorEditor, type ItemColorTarget } from "@/client/features/customize-canvas-color";
import type { TemplateRun, WorkflowTemplate } from "@/common/templates/types";
import { draftFromSelection } from "../model/templateDraft";
import { ConductorPopover, ConnectPicker, TemplatePopover } from "./CanvasOverlays";
import { SiaButton, ViewMenu } from "./GraphToolbar";
import type { AgentSetupTarget } from "./AgentSetup";
import { AGENT_SIZE, type PutDown } from "./SketchLayer";
import { takesPrompt, withoutCanvasAgents, withArrowLines } from "../model/canvasGraph";
import { handoffCanvasAgent, startCanvasAgent } from "../model/canvasAgents";
import { useRoles } from "@/client/entities/role";
import { boardKeys } from "@/client/entities/board";
import { importPickedProject } from "@/client/features/import-project";
import { Legend } from "./Legend";
import { MyTurnJump } from "./MyTurnJump";
import { StateChips } from "./StateChips";
import { nodeTitle } from "./NodeBox";
import { SidePanel, type PanelView } from "./SidePanel";
import { DevicesOn } from "./DevicesOn";
import { deviceOfTab, devicesOn, deviceTab, SimulatorAgentPanel } from "./SimulatorAgentPanel";


/** Between a simulator a session put on the canvas and what stands there already. */
const SIMULATOR_GAP = 40;
const PANEL_PREF = "agent-control:canvas-panel";
/** Session tabs stay per canvas, so each project keeps the sessions opened on it. */
const tabsPref = (key: string) => `agent-control:panel-tabs:${key}`;
const SELECTION_TAB = "selection";
const EMPTY_TAB = "empty";

/** 시아's chat as the panel's fixed first tab; open says it is the tab in front. */

export interface CanvasPanelTab {
  id: string;
  label: string;
  content: React.ReactNode;
  closable: boolean;
  /** Given: the tab can leave the panel for its own window, landing at this screen point. */
  onDetach?: (at: ScreenPoint) => void;
  /** A session tab: another window's tab strip can take it. */
  sessionId?: string;
  /** The tab landed in another window's tab strip. */
  onMoved?: () => void;
}

/** The right panel the host draws around the session view: its tabs before any document tabs. */
export interface CanvasPanel {
  tabs: CanvasPanelTab[];
  activeId: string;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onCollapse: () => void;
  /** A session tab dragged here from another window. */
  onDropSession?: (agentId: string) => void;
}

interface PendingConnect {
  from: string;
  to: string;
  at: Point;
  /** The arrow this line takes the place of. */
  replaces?: string;
  unsent?: { kind: LinkKind; prompt: string | null };
}

interface ProjectCanvasProps {
  scope: CanvasScope;
  /** The worktrees shown, in sidebar order. */
  worktrees: WorktreeSummary[];
  /** Every session shown, orchestrated workers included. */
  agents: AgentCard[];
  /** Every session on the board, for conductors outside this project that work with sessions here. */
  everyAgent: AgentCard[];
  modeOf: (repo: string) => WorkflowMode;
  now: number;
  /** Project name, workflow and focus toggle, floated over the top-left corner. */
  header: React.ReactNode;
  renderCard: (agent: AgentCard) => React.ReactNode;
  onAction: (action: ActionRequest) => Promise<boolean | void>;
  onOpenWorktree: (worktreeId: string) => void;
  /** A port clicked: go to that worktree in its own project. */
  onOpenElsewhere: (repo: string, worktreeId: string) => void;
  /** A project frame's link on the all-projects canvas. */
  onOpenProject?: (repo: string) => void;
  /** A project frame's right-click menu on the all-projects canvas. */
  projectMenu?: ProjectMenuActions;
  /** 시아's session, or null while she sleeps; left out where she is not drawn. */
  sia?: { agent: AgentCard | null; ghost?: boolean };
  /** The projects shown, in order, each as a frame holding its own conductors. */
  repos?: string[];
  /** A sia named in a panel pressed: goes to her screen. */
  onOpenSia?: (botId: string) => void;
  /** A sia dropped in a project frame now belongs to that project; dropped outside every project, to none (null). */
  onMoveSia?: (botId: string, repo: string | null) => void;
  /** A to-do chip on a box pressed. */
  onOpenCard?: (cardId: string) => void;
  onShowHidden?: (agent: AgentCard) => void;
  renderPanel: (panel: CanvasPanel) => React.ReactNode;
}

function panelLabel(view: PanelView): string {
  switch (view.kind) {
    case "agent":
      return nodeTitle(view.agent);
    case "many":
      return `상자 ${view.count}개`;
    case "edge":
      return "연결";
    case "run":
      return view.run.name;
    case "all":
      return "연결 · 규칙";
    case "empty":
      return "세션";
  }
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

/**
 * The project overview as a canvas: conductors on top, every worktree as a frame of session boxes,
 * the lines between them, and the selected session answered in the side panel.
 */
export function ProjectCanvas({ scope, worktrees, agents, everyAgent, modeOf, now, header, renderCard, onAction, onOpenWorktree, onOpenElsewhere, onOpenProject, projectMenu, sia, repos, onOpenSia, onMoveSia, onOpenCard, onShowHidden, renderPanel }: ProjectCanvasProps) {
  // Worktree lines (fork, same files) come from git, not from anything a person connected, so they stay off until asked for.
  const [showWorktreeLines, setShowWorktreeLines] = useState(false);
  const overlapPaths = showWorktreeLines ? worktrees.filter((worktree) => !worktree.isMain).map((worktree) => worktree.path) : [];
  const overlaps = useQuery(fileOverlapsQueryOptions(overlapPaths)).data ?? [];
  const runner = useRunnerSessions();
  const runs = runner.state === "online" ? runner.runs : [];
  const rest = useRestOverrides();
  const [chipPref, writeChips] = useStoredList(`agent-control:canvas-chips:${canvasKey(scope)}`);
  const chipsOn = STATE_CHIPS.filter((chip) => chipPref.includes(chip));
  const toggleChip = (chip: StateChip) => writeChips(chipsOn.includes(chip) ? chipsOn.filter((on) => on !== chip) : [...chipsOn, chip]);
  // A conductor stays whatever the chips: she is where the other sessions are sent from.
  const [landedSias, setLandedSias] = useState<ReadonlyMap<string, string>>(new Map());
  const settledIn = (agent: AgentCard): AgentCard => {
    const repo = landedSias.get(agent.id);
    return repo === undefined || repo === agent.repo ? agent : { ...agent, repo };
  };
  const forgetLanding = (id: string, repo?: string) =>
    setLandedSias((current) => (current.has(id) && (repo === undefined || current.get(id) === repo) ? new Map([...current].filter(([other]) => other !== id)) : current));
  const shownAgents = agents.map(settledIn).filter((agent) => agent.orchestration?.conductor || matchesChips(agent, chipsOn, rest.restOf));
  const shownWorktrees = chipsOn.length === 0 ? worktrees : worktrees.filter((worktree) => shownAgents.some((agent) => agent.worktreeId === worktree.worktreeId));
  const shownRepos = repos && chipsOn.length > 0 ? repos.filter((repo) => shownAgents.some((agent) => agent.repo === repo)) : repos;
  const built = buildGraph(shownAgents, shownWorktrees, overlaps, runs, everyAgent.map(settledIn), { ...(sia ? { sia } : {}), ...(shownRepos ? { repos: shownRepos } : {}) });
  const todoBoard = useQuery(todoBoardQueryOptions()).data ?? null;
  const cardsOf = cardsOfAgent(todoBoard?.cards ?? []);
  const openers = everyAgent;
  const chipsOf = (agent: AgentCard) => cardsOf(agent).map((card) => ({ id: card.id, ...cardLabel(card, todoBoard?.statuses ?? []) }));
  const focusedId = useCanvasAimStore((state) => focusedBox(state, canvasKey(scope)));
  const extrasOf = (node: GraphNode): NodeExtras => ({
    ...(scope.kind === "all" ? { worktree: node.agent.branch ?? node.agent.worktreeName } : { openedBy: openedByLabel(openedBy(node.agent, openers).kind) }),
    cards: chipsOf(node.agent),
    focused: focusedId === node.id,
    onFocus: () => toggleBoxAim(canvasKey(scope), node.id),
    ...(onOpenCard ? { onOpenCard } : {}),
    onHandOff: () => void onAction({ type: "hand-off-session", terminalHandle: node.agent.terminalHandle ?? node.id }),
  });
  const graph = showWorktreeLines ? built : { ...built, edges: built.edges.filter((edge) => edge.kind !== "fork" && edge.kind !== "overlap") };
  const [canvas, updateCanvas, canvasReady] = useCanvasState(canvasKey(scope));
  const sketch = useSketch(canvasKey(scope));
  /** What the canvas lays out and draws: a session a canvas shape holds shows as that shape instead. */
  const drawn = withoutCanvasAgents(graph, sketch.items);
  /** What the canvas draws, with the simulators' lines; layout and tidying go by `drawn`, which has none. */
  const staged = withArrowLines(drawn, sketch.items);
  const lined = withArrowLines(graph, sketch.items);
  const roles = useRoles();
  const [agentError, setAgentError] = useState<string | null>(null);
  const worktreeAreas = useWorktreeAreas(worktrees.map((worktree) => worktree.worktreeId));
  const areasIn = (shownGraph: ProjectGraph): CanvasArea[] =>
    shownGraph.clusters.flatMap((cluster) =>
      worktreeAreas.areasOf(cluster.worktree.worktreeId).map((area) => ({
        area,
        clusterId: cluster.id,
        memberIds: area.memberIds.filter((id) => cluster.nodeIds.includes(id)),
      })),
    );
  const canvasAreas = areasIn(graph);
  const inArea = new Set(canvasAreas.flatMap((entry) => entry.memberIds));
  const projectFrames = scope.kind === "all";
  /** Right-clicks that started a box not on the canvas yet; it lands where the click was. */
  const [claims, setClaims] = useState<SpotClaim[]>([]);
  const dropClaim = (id: string) => setClaims((current) => current.filter((claim) => claim.id !== id));
  const claimSpot = (at: Point, match: SpotClaim["match"]): string => {
    const id = crypto.randomUUID();
    setClaims((current) => [...current, { id, at, madeAt: Date.now(), match }]);
    setTimeout(() => dropClaim(id), CLAIM_TTL);
    return id;
  };
  const claimed = claimedSpots(claims, drawn, canvas.positions);
  const requested = Object.fromEntries(claimed.map((claim) => [claim.nodeId, claim.at]));
  const autoOf = (state: CanvasState) => autoLayout(drawn, { sizes: state.sizes, byProject: projectFrames, areasOf: worktreeAreas.areasOf, headWidths: state.headWidths });
  const settle = (state: CanvasState, focus?: SettleFocus, drawings: readonly SketchItem[] = sketch.items, collide = false, on: ProjectGraph = drawn) =>
    settleLayout({
      graph: on,
      auto: autoOf(state),
      saved: state.positions,
      requested,
      inArea,
      sizes: state.sizes,
      areas: canvasAreas,
      projectFrames,
      headWidths: state.headWidths,
      drawings,
      collide,
      ...(focus ? { focus } : {}),
    });
  const { positions, anchors } = settle(canvas);
  // Everything drawn keeps its spot from then on: new boxes and frames are saved where they first land.
  // Not while chips hide boxes: a spot picked among fewer boxes could overlap the hidden ones once they come back.
  const pins = canvasReady && chipsOn.length === 0 ? missingPins(canvas.positions, positions, anchors, inArea) : new Map<string, Point>();
  const pinSignature = [...pins].map(([id, point]) => `${id}:${point.x},${point.y}`).join("\u0000");
  useEffect(() => {
    if (!pinSignature) return;
    updateCanvas((current) => {
      const settled = settle(current);
      return movePositions(current, missingPins(current.positions, settled.positions, settled.anchors, inArea));
    });
    // Runs when something is drawn at a spot not saved yet; settle changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinSignature]);
  // A fresh session from a handoff takes the old box's spot once the old session has closed.
  const handedOver = [...graph.nodes.values()].flatMap((node) => {
    const from = node.agent.handedOverFrom;
    return from && !graph.nodes.has(from) && canvas.positions[from] ? [{ from, to: node.id }] : [];
  });
  const handedOverSignature = handedOver.map((pair) => `${pair.from}>${pair.to}`).join("\u0000");
  useEffect(() => {
    if (!canvasReady || !handedOverSignature) return;
    updateCanvas((current) => inheritHandedOver(current, handedOver, new Set(graph.nodes.keys())));
    // Runs when a handed-off box is due to move; the pairs change every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handedOverSignature, canvasReady]);
  /** After a drop or a resize: frames pushed off each other keep their new spots. */
  const settleAfter = (focus: SettleFocus) => (state: CanvasState) => movePositions(state, settle(state, focus).changed);
  const originsIn = (state: CanvasState, on: ProjectGraph = drawn) => {
    const { positions, anchors } = resolveLayout(autoOf(state), state.positions, inArea);
    return frameRects({ graph: on, positions, anchorOf: (id) => anchors.get(id) ?? { x: 0, y: 0 }, sizes: state.sizes, areas: canvasAreas, projectFrames, headWidths: state.headWidths }).origins;
  };
  const rearrange = (state: CanvasState, next: CanvasState, focus: SettleFocus | null, moved: readonly string[] = [], on: ProjectGraph = drawn): CanvasState => {
    const before = originsIn(state);
    const after = originsIn(next, on);
    const riding = new Map(moved.flatMap((id) => {
      const from = before.get(id);
      const to = after.get(id);
      return from && to ? [[id, minus(to, from)] as const] : [];
    }));
    const items = sketch.now();
    const kept = rebaseDrawings(before, after, riding)(items);
    if (!focus) {
      sketch.follow(replayDrawings(items, kept));
      return next;
    }
    const settled = settle(next, { ...focus, was: shownRects(drawnIn(canvas).frames, sketch.items) }, kept, true, on);
    sketch.follow(replayDrawings(items, settled.drawings));
    return movePositions(next, settled.changed);
  };
  const putDown = ({ ids, frames, by, carried }: PutDown) => {
    const moved = new Map([...(carried?.moved ?? [])].filter(([id]) => !id.startsWith(areaKey("")) && !inArea.has(id)));
    const sections = sketch.now().flatMap((item) => (item.kind === "section" && ids.has(item.id) ? [{ id: item.id, holds: item.holds ?? [] }] : []));
    const held = new Set(sections.flatMap((section) => section.holds));
    const own = sections.map((section) => section.holds[0] ?? section.id);
    const drawnEmpty = by === "draw" && own.length > 0 && held.size === 0;
    const conductors = [...graph.conductors.map((node) => node.id), ...(graph.sia ? [graph.sia.id] : [])];
    const focus: SettleFocus =
      by === "drag" ? { yielding: own, lead: [...frames.filter((id) => !held.has(id)), ...conductors.filter((id) => moved.has(id))] } : drawnEmpty ? { yielding: own, lead: [...frames, ...conductors] } : { lead: [...frames, ...own] };
    const items = new Map(sketch.now().map((item) => [item.id, item]));
    const tree = sketchFramesOf(drawnIn(canvas).frames);
    const landings = projectFrames
      ? [...(carried?.sias ?? [])].flatMap(([id, section]) => {
          const agent = graph.nodes.get(id)?.agent;
          const bot = agent?.orchestration?.conductor?.bot;
          if (!agent || !bot) return [];
          const home = homeFrameOf(items, tree, section);
          const repo = graph.clusters.find((cluster) => cluster.id === home)?.worktree.repo ?? graph.projects.find((project) => projectKey(project.repo) === home)?.repo ?? "";
          return repo === agent.repo ? [] : [{ id, bot, repo }];
        })
      : [];
    landings.forEach(({ id, bot, repo }) => {
      setLandedSias((current) => new Map(current).set(id, repo));
      setTimeout(() => forgetLanding(id, repo), CLAIM_TTL);
      onMoveSia?.(bot, repo || null);
    });
    const landedIn = new Map(landings.map((landing) => [landing.id, landing.repo]));
    const on = {
      ...drawn,
      projects: [...drawn.projects, ...(landings.some((landing) => landing.repo === "") && !drawn.projects.some((project) => project.repo === "") ? [{ repo: "", conductorIds: [] }] : [])].map((project) => ({
        ...project,
        conductorIds: [...project.conductorIds.filter((id) => !landedIn.has(id)), ...landings.filter((landing) => landing.repo === project.repo).map((landing) => landing.id)],
      })),
    };
    save((current) => rearrange(current, movePositions(current, moved), focus, [...moved.keys()], on));
  };
  const [renamingAreaId, setRenamingAreaId] = useState<string | null>(null);

  const unseenTurns = useUnseenTurns();
  const markSeen = (ids: string[]) => unseenTurns.markSeen(ids.flatMap((id) => graph.nodes.get(id)?.agent ?? []));
  const [selected, setSelected] = useState<string[]>([]);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [showAllLinks, setShowAllLinks] = useState(false);
  const [pending, setPending] = useState<PendingConnect | null>(null);
  const [stageKey, setStageKey] = useState(0);
  const [menu, setMenu] = useState<{ target: MenuTarget; at: Point; screen: Point } | null>(null);
  const [agentSetup, setAgentSetup] = useState<AgentSetupTarget | null>(null);
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const [recoloring, setRecoloring] = useState<{ targets: ItemColorTarget[]; title: string; at: Point } | null>(null);
  /** Where the sia form is open, and for which worktree frame; a null cluster is a sia over every project. */
  const [conductorFor, setConductorFor] = useState<{ clusterId: string | null; at: Point } | null>(null);
  const [templateFor, setTemplateFor] = useState<{ clusterId: string; at: Point } | null>(null);
  const [editing, setEditing] = useState<{ template: WorkflowTemplate; isNew: boolean; run?: TemplateRun } | null>(null);
  const [panelPref, writePanelPref] = useStoredList(PANEL_PREF);
  const panelCollapsed = panelPref.includes("collapsed");
  const [storedTabs, writeTabs] = useStoredList(tabsPref(canvasKey(scope)));
  /** The lead tab last brought forward: a session id, or the current selection. */
  const [focus, setFocus] = useState(SELECTION_TAB);
  const docTabCount = useDocViewerStore((state) => state.tabs.length);
  /** Picking something on the canvas brings its tab forward over any open document. */
  const showLead = () => useDocViewerStore.getState().activate(null);
  const openDoc = (target: string) => {
    if (!openInPanel(target)) void onAction({ type: "open-artifact", target });
  };

  // Sessions hidden by a filter or another focus still live, so their spots stay saved.
  const liveIds = new Set([
    ...everyAgent.flatMap((agent) => [agent.id, clusterId(agent.worktreeId), projectKey(agent.repo)]),
    ...graph.nodes.keys(),
    ...graph.reserved.keys(),
    ...graph.clusters.map((cluster) => cluster.id),
    ...(graph.sia ? [graph.sia.id] : []),
    ...graph.projects.map((project) => projectKey(project.repo)),
  ]);
  const handOffs = [...graph.nodes.values()].flatMap((node) => (node.agent.handedOverFrom ? [{ from: node.agent.handedOverFrom, to: node.id }] : []));
  const save = (change: (current: typeof canvas) => typeof canvas) => updateCanvas((current) => pruneCanvas(change(current), liveIds, handOffs));
  const liveSelected = selected.filter((id) => graph.nodes.has(id) || graph.reserved.has(id));
  const selectedSessions = liveSelected.filter((id) => graph.nodes.has(id));
  const selectedEdge = lined.edges.find((edge) => edge.id === edgeId) ?? null;
  /** The simulators on the canvas; each can have its agent open in a tab beside the sessions. */
  const devices = devicesOn(sketch.items);
  const deviceOf = (tabId: string) => devices.find((device) => device.udid === deviceOfTab(tabId));
  const sessionTabs = storedTabs.filter((id) => graph.nodes.has(id) || deviceOf(id) !== undefined);
  const openSessionTab = (id: string) => {
    if (!sessionTabs.includes(id)) writeTabs([...sessionTabs, id]);
    setFocus(id);
  };

  const pickEdge = (id: string) => {
    showLead();
    setFocus(SELECTION_TAB);
    setSelected([]);
    setShowAllLinks(false);
    setEdgeId(id);
  };

  const select = (ids: string[], additive: boolean) => {
    if (graph.sia && ids.length === 1 && ids[0] === graph.sia.id && !additive) {
      const botId = graph.sia.agent?.orchestration?.conductor?.bot;
      if (botId) onOpenSia?.(botId);
      return;
    }
    setMenu(null);
    setEdgeId(null);
    setShowAllLinks(false);
    setPending(null);
    if (ids.length > 0) showLead();
    const next = !additive
      ? ids
      : ids.length === 1 && liveSelected.includes(ids[0]!)
        ? liveSelected.filter((id) => id !== ids[0])
        : [...new Set([...liveSelected, ...ids])];
    setSelected(next);
    if (ids.length === 1) markSeen(ids);
    const only = next.length === 1 ? next[0]! : null;
    if (only !== null && graph.nodes.has(only)) openSessionTab(only);
    else if (next.length > 0) setFocus(SELECTION_TAB);
  };

  const worktreeOfSession = (id: string) => graph.nodes.get(id)?.agent.worktreeId;
  const worktreeOfArea = (areaId: string) =>
    graph.clusters.find((cluster) => worktreeAreas.areasOf(cluster.worktree.worktreeId).some((area) => area.id === areaId))?.worktree.worktreeId;
  /** A box entering an area forgets where it was dragged, so it never jumps back there once it leaves. */
  const forgetSpots = (ids: string[]) =>
    save((current) => ({ ...current, positions: Object.fromEntries(Object.entries(current.positions).filter(([id]) => !ids.includes(id))) }));
  const sameWorktree = (ids: string[]) => {
    const worktreeIds = new Set(ids.map(worktreeOfSession));
    const [only] = worktreeIds;
    return worktreeIds.size === 1 && only ? only : null;
  };
  const areaActions = {
    of: worktreeAreas.areasOf,
    create: (sessionIds: string[]) => {
      const worktreeId = sameWorktree(sessionIds);
      if (!worktreeId) return;
      const id = crypto.randomUUID();
      worktreeAreas.update(worktreeId, (current) => addArea(current, id, "새 영역", sessionIds));
      forgetSpots(sessionIds);
      setRenamingAreaId(id);
    },
    moveTo: (sessionIds: string[], areaId: string | null) => {
      const target = areaId ? worktreeOfArea(areaId) : undefined;
      new Set(sessionIds.flatMap((id) => worktreeOfSession(id) ?? [])).forEach((worktreeId) => {
        const ids = sessionIds.filter((id) => worktreeOfSession(id) === worktreeId);
        worktreeAreas.update(worktreeId, (current) => assignArea(current, ids, target === worktreeId ? areaId : null));
      });
      if (areaId) forgetSpots(sessionIds.filter((id) => worktreeOfSession(id) === target));
    },
    rename: (areaId: string, name: string) => {
      const worktreeId = worktreeOfArea(areaId);
      if (worktreeId) worktreeAreas.update(worktreeId, (current) => renameArea(current, areaId, name));
    },
    toggle: (areaId: string) => {
      const worktreeId = worktreeOfArea(areaId);
      if (worktreeId) worktreeAreas.update(worktreeId, (current) => toggleArea(current, areaId));
    },
    remove: (areaId: string) => {
      const worktreeId = worktreeOfArea(areaId);
      if (worktreeId) worktreeAreas.update(worktreeId, (current) => removeArea(current, areaId));
    },
  };
  const areaSelected = () => {
    if (selectedSessions.length > 0) areaActions.create(selectedSessions);
  };
  const unareaSelected = () => {
    if (selectedSessions.length > 0) areaActions.moveTo(selectedSessions, null);
  };
  const bringSections = (dropped: ReadonlyMap<string, Point>) => {
    const { frames } = drawnIn(canvas);
    const sizeOf = boxSizeOf(drawn, canvas.sizes);
    const landed = graph.clusters.flatMap((cluster) =>
      cluster.nodeIds.flatMap((id) => {
        const at = dropped.get(id);
        const origin = frames.origins.get(cluster.id);
        if (!at || !origin) return [];
        const size = sizeOf(id);
        return [{ parent: { id: cluster.id, x: origin.x, y: origin.y }, middle: { x: at.x + size.w / 2, y: at.y + size.h / 2 } }];
      }),
    );
    if (landed.length === 0) return;
    sketch.change((items) => {
      const shown = resolveTree(items, { frames: [], origins: frames.origins });
      const next = items.map((item, index): SketchItem => {
        const box = shown[index];
        const host = item.parent?.id;
        if (item.kind !== "section" || box?.kind !== "section" || (item.holds?.length ?? 0) > 0 || (host !== undefined && !host.startsWith(projectKey("")))) return item;
        const into = landed.find(({ middle }) => middle.x >= box.x && middle.x <= box.x + box.w && middle.y >= box.y && middle.y <= box.y + box.h);
        return into ? { ...box, parent: into.parent } : item;
      });
      return next.some((item, index) => item !== items[index]) ? next : items;
    });
  };
  /**
   * Boxes dragged by themselves join the area they land on, or leave theirs when they land outside every
   * area; boxes in an area keep no dragged spot. Area headers only ride along with their worktree.
   */
  const moveBoxes = (moved: Map<string, Point>, dropArea?: string | null) => {
    const sessions = [...moved.keys()].filter((id) => graph.nodes.has(id));
    if (dropArea !== undefined) {
      const changing = sessions.filter((id) => (areaOf(worktreeAreas.areasOf(worktreeOfSession(id) ?? ""), id)?.id ?? null) !== dropArea);
      if (changing.length > 0) areaActions.moveTo(changing, dropArea);
    }
    const target = dropArea ? worktreeOfArea(dropArea) : undefined;
    const endsInArea = (id: string) =>
      dropArea === undefined ? inArea.has(id) : dropArea !== null && worktreeOfSession(id) === target;
    const kept = new Map([...moved].filter(([id]) => !id.startsWith(areaKey("")) && !endsInArea(id)));
    // A dropped frame makes room; boxes dropped inside a frame keep it in place and push its neighbours.
    const frame = [...moved.keys()].find((id) => id.startsWith(projectKey(""))) ?? [...moved.keys()].find((id) => graph.clusters.some((cluster) => cluster.id === id));
    const sias = sessions.flatMap((id) => {
      const bot = graph.nodes.get(id)?.agent.orchestration?.conductor?.bot;
      const at = moved.get(id);
      return bot && at ? [{ id, bot, at }] : [];
    });
    // Only a sia put down by herself changes project; one riding in a dropped frame keeps hers.
    if (projectFrames && !frame && sias.length > 0) {
      const { projects } = drawnIn(canvas).frames;
      const sizeOf = boxSizeOf(drawn, canvas.sizes);
      sias.forEach(({ id, bot, at }) => {
        const size = sizeOf(id);
        const center = { x: at.x + size.w / 2, y: at.y + size.h / 2 };
        const landed = projects.find(({ repo, rect }) => repo !== "" && center.x >= rect.x && center.x <= rect.x + rect.w && center.y >= rect.y && center.y <= rect.y + rect.h)?.repo ?? null;
        if (landed !== (graph.nodes.get(id)?.agent.repo || null)) {
          forgetLanding(id);
          onMoveSia?.(bot, landed);
        }
      });
    }
    // A sia goes wherever she is dropped, even inside a frame: nothing makes room for her.
    if (!frame && sias.length === sessions.length && sessions.length > 0) {
      save((current) => rearrange(current, movePositions(current, kept), null));
      return;
    }
    if (!frame) bringSections(kept);
    // A 시아 riding in a dropped frame goes with it, not against it.
    save((current) =>
      rearrange(
        current,
        movePositions(current, kept),
        frame ? { yielding: [frame], lead: sessions.filter((id) => graph.nodes.get(id)?.agent.orchestration?.conductor) } : { lead: sessions },
        [...moved.keys()],
      ),
    );
  };

  // A session put in an area from the session tabs forgets its dragged spot here too, the next time this canvas is open.
  const staleSpots = [...inArea].filter((id) => canvas.positions[id]).join("\u0000");
  useEffect(() => {
    if (staleSpots) forgetSpots(staleSpots.split("\u0000"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- forgetSpots changes every render
  }, [staleSpots]);

  // Free groups from before areas: one inside a single worktree becomes an area there, the rest go.
  const groupCount = canvas.groups.length;
  const nodeCount = graph.nodes.size;
  useEffect(() => {
    if (groupCount === 0 || nodeCount === 0) return;
    const { areas: migrated, settledIds } = groupsToAreas(canvas.groups, worktreeOfSession);
    if (settledIds.length === 0) return;
    migrated.forEach(({ worktreeId, area }) =>
      worktreeAreas.update(worktreeId, (current) => (current.some((entry) => entry.id === area.id) ? current : addArea(current, area.id, area.name, area.memberIds))),
    );
    updateCanvas((current) => ({ ...current, groups: current.groups.filter((group) => !settledIds.includes(group.id)) }));
    // Runs once groups and sessions are both loaded; the helpers change every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupCount, nodeCount]);
  const drawnIn = (state: CanvasState) => {
    const { positions, anchors } = settle(state);
    const frames = frameRects({ graph: drawn, positions, anchorOf: (anchorId) => anchors.get(anchorId) ?? { x: 0, y: 0 }, sizes: state.sizes, areas: canvasAreas, projectFrames, headWidths: state.headWidths, ...drawingReachOf(sketch.items) });
    return { positions, frames };
  };
  // A simulator a session put here waits for a spot: beside that session, clear of everything, so nothing makes room for it.
  const sessionsKnown = runner.state === "online" && everyAgent.length > 0;
  const landing = sketch.items.flatMap((item) => {
    if (item.kind !== "simulator" || item.beside === undefined || !canvasReady || chipsOn.length > 0) return [];
    const drawnHere = graph.nodes.has(item.beside) || sketch.items.some(({ id }) => id === item.beside);
    // The simulator of a session that closed meanwhile still gets a spot; one whose session is only late waits for it.
    return drawnHere || (sessionsKnown && !everyAgent.some(({ id }) => id === item.beside)) ? [item] : [];
  });
  const landingSignature = landing.length > 0 ? landing.map((item) => item.id).join("\u0000") : "";
  useEffect(() => {
    if (!landingSignature) return;
    const { positions, frames } = drawnIn(canvas);
    const sizeOf = boxSizeOf(drawn, canvas.sizes);
    const boxes = [...positions].flatMap(([id, point]) => (graph.nodes.has(id) ? [{ id, rect: nodeRect(point, sizeOf(id)) }] : []));
    const outer = [...frames.projects.map(({ rect }) => rect), ...frames.clusters.values(), ...boxes.map(({ rect }) => rect)];
    const shown = resolveTree(sketch.now(), { frames: [], origins: frames.origins });
    const spots = landing.reduce<Map<string, Rect>>((placed, item) => {
      const beside = boxes.find(({ id }) => id === item.beside)?.rect ?? shown.flatMap((entry) => (entry.id === item.beside ? [boundsOf(entry)] : []))[0] ?? { x: 0, y: 0, w: 0, h: 0 };
      const others = shown.flatMap((entry) => (entry.kind === "arrow" || landing.some(({ id }) => id === entry.id) ? [] : [boundsOf(entry)]));
      const wanted = { x: beside.x + beside.w + SIMULATOR_GAP, y: beside.y, w: item.w, h: item.h };
      return new Map(placed).set(item.id, { ...wanted, ...freeSpot(wanted, [...outer, ...others, ...placed.values()], SIMULATOR_GAP) });
    }, new Map());
    // Followed, not changed: undo must not put it back where it had no spot.
    sketch.follow((items) =>
      items.map((item) => {
        const spot = spots.get(item.id);
        return item.kind === "simulator" && spot ? { ...item, x: spot.x, y: spot.y, beside: undefined } : item;
      }),
    );
    // Runs when one arrives; the layout changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landingSignature]);
  /** Where a box or frame is drawn for this state, by its id in the layout (`wt:…`, `project:…`, `area:…` or a node id). */
  const rectIn = (state: CanvasState, id: string): Rect | null => {
    const { positions, frames } = drawnIn(state);
    const point = positions.get(id);
    return (
      frames.clusters.get(id) ??
      frames.projects.find((project) => projectKey(project.repo) === id)?.rect ??
      frames.areas.find((entry) => areaKey(entry.area.id) === id)?.rect ??
      (point ? nodeRect(point, boxSizeOf(drawn, state.sizes)(id)) : null)
    );
  };
  /** The project frame (or, on a project canvas, the worktree frame) at or nearest to a point on the canvas. */
  const frameNear = (state: CanvasState, point: Point): string | null => {
    const { frames } = drawnIn(state);
    const candidates = projectFrames
      ? frames.projects.filter((project) => project.repo !== "").map((project) => ({ id: projectKey(project.repo), rect: project.rect }))
      : [...frames.clusters].map(([id, rect]) => ({ id, rect }));
    return nearestRect(point, candidates)?.id ?? null;
  };
  const tidyUnitOf = (target: MenuTarget): TidyUnit => {
    const ofFrame = (frameId: string | undefined, depth = 0): TidyUnit => {
      if (frameId === undefined || depth > sketch.items.length) return { kind: "canvas" };
      if (graph.clusters.some((cluster) => cluster.id === frameId)) return { kind: "worktree", id: frameId };
      if (projectFrames && frameId.startsWith(projectKey("")) && frameId !== projectKey("")) return { kind: "project", repo: frameId.slice(projectKey("").length) };
      return ofFrame(sketch.items.find((item) => item.id === frameId)?.parent?.id, depth + 1);
    };
    if (target.kind === "cluster") return ofFrame(target.id);
    if (target.kind === "project") return ofFrame(projectKey(target.id));
    if (target.kind === "area") return ofFrame(canvasAreas.find((entry) => entry.area.id === target.id)?.clusterId);
    if (target.kind === "agent") return ofFrame(sketch.items.find((item) => item.id === target.id)?.parent?.id);
    if (target.kind !== "node") return { kind: "canvas" };
    const cluster = graph.clusters.find((entry) => entry.nodeIds.includes(target.id));
    return ofFrame(cluster?.id ?? projectKey(graph.nodes.get(target.id)?.agent.repo ?? ""));
  };
  /**
   * '정리하기' lines up one unit's own children. A project or worktree keeps its corner, so the view stays; tidying the
   * canvas keeps the zoom and holds the frame nearest the click still on screen — from a key, the one nearest the
   * middle of the window. Boxes the chips hide are laid out too, so nothing overlaps once they are back.
   */
  const tidy = (unit: TidyUnit, at: Point | null) => {
    const whole = chipsOn.length === 0 ? drawn : withoutCanvasAgents(buildGraph(agents, worktrees, overlaps, runs, everyAgent, { ...(sia ? { sia } : {}), ...(repos ? { repos } : {}) }), sketch.items);
    const wholeAreas = areasIn(whole);
    save((current) => {
      const tidied = tidyLayout(
        {
          graph: whole,
          saved: current.positions,
          inArea: new Set(wholeAreas.flatMap((entry) => entry.memberIds)),
          sizes: current.sizes,
          areas: wholeAreas,
          areasOf: worktreeAreas.areasOf,
          projectFrames,
          headWidths: current.headWidths,
          items: sketch.items,
        },
        unit,
      );
      sketch.follow(tidied.carry);
      const relaid = new Set(whole.edges.flatMap((edge) => (edge.linkId && tidied.laidOut.has(edge.from) && tidied.laidOut.has(edge.to) ? [edge.linkId] : [])));
      const next = releaseEnds({ ...current, positions: tidied.positions }, relaid);
      if (unit.kind !== "canvas") return next;
      const view = current.viewport;
      // The window's middle stands in for the canvas's: picking the nearest frame needs no more precision.
      const middle = view && { x: (window.innerWidth / 2 - view.x) / view.zoom, y: (window.innerHeight / 2 - view.y) / view.zoom };
      const point = at ?? middle;
      const key = point ? frameNear(current, point) : null;
      return { ...next, viewport: tidyViewport(view, key ? rectIn(current, key) : null, key ? rectIn(next, key) : null) };
    });
    if (unit.kind === "canvas") setStageKey((count) => count + 1);
  };

  // A session sent here from another window — dropped on the panel or "메인 창으로" — opens as a panel tab.
  const dockPending = useSessionDockStore((state) => state.pending);
  const dockReady = dockPending !== null && graph.nodes.has(dockPending);
  const dockHidden = dockPending !== null && !dockReady && agents.some((agent) => agent.id === dockPending);
  useEffect(() => {
    // A session opened from elsewhere that the chips hide brings the whole canvas back.
    if (dockHidden) writeChips([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dockHidden]);
  const [dockedId, setDockedId] = useState<string | null>(null);
  if (dockReady && dockPending !== dockedId) {
    setDockedId(dockPending);
    setFocus(dockPending);
    setSelected([dockPending]);
  } else if (dockPending === null && dockedId !== null) {
    setDockedId(null);
  }
  useEffect(() => {
    if (dockPending === null || !dockReady) return;
    useSessionDockStore.getState().docked(dockPending);
    showLead();
    if (!sessionTabs.includes(dockPending)) writeTabs([...sessionTabs, dockPending]);
    if (panelCollapsed) writePanelPref([]);
    // Runs when a request arrives or the graph comes to hold its session; the helpers change every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dockPending, dockReady]);

  // A document opened from anywhere (menu, quick open, a session card) unfolds the panel it lands in.
  useEffect(
    () =>
      useDocViewerStore.subscribe((state, previous) => {
        if (state.active === null || state.active === previous.active) return;
        const store = useStoredListStore.getState();
        if (store.lists[PANEL_PREF]?.includes("collapsed")) store.write(PANEL_PREF, []);
      }),
    [],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "g") {
        event.preventDefault();
        if (event.shiftKey) unareaSelected();
        else areaSelected();
      } else if (event.key === "Escape") {
        setSelected([]);
        setEdgeId(null);
        setPending(null);
        setMenu(null);
        setConductorFor(null);
        setTemplateFor(null);
        setConnecting(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const isDrawing = (id: string) => sketch.items.some((item) => item.id === id);
  /** The box a session is known by: its shape's session for an agent shape, itself for a session box, null for any other drawing. */
  const sessionAt = (id: string): string | null => {
    const item = sketch.items.find((entry) => entry.id === id);
    if (!item) return id;
    const held = item.kind === "agent" ? item.sessionId : null;
    return held && ([...graph.nodes.values()].find((node) => node.id === held || node.agent.terminalHandle === held)?.id ?? null);
  };
  /** The line is picked at once, so the panel says what it does. */
  const joinScreenLine = (a: string, b: string, arrowId: string): boolean => {
    if (joinScreen(sketch.now(), a, b, arrowId) === sketch.now()) return false;
    sketch.change((items) => joinScreen(items, a, b, arrowId));
    pickEdge(`arrow:${arrowId}`);
    return true;
  };
  /** Two agent shapes are joined by one arrow each way; an arrow already there moves its end and keeps its name. */
  const joinFlow = (from: string, to: string, arrowId: string): boolean => {
    const isAgent = (id: string) => sketch.now().some((item) => item.id === id && item.kind === "agent");
    if (from === to || !isAgent(from) || !isAgent(to)) return false;
    const there = flowLinesOf(sketch.now()).find((line) => line.from.id === from && line.to.id === to);
    if (there && there.arrow.id !== arrowId) sketch.change((items) => items.filter((item) => item.id !== arrowId));
    if (!there) {
      sketch.change((items) => {
        const before = items.find((item) => item.id === arrowId);
        const arrow: SketchItem = before?.kind === "arrow" ? { ...before, from, to } : { kind: "arrow", id: arrowId, color: "ink", x1: 0, y1: 0, x2: 0, y2: 0, from, to };
        return [...items.filter((item) => item.id !== arrowId), arrow];
      });
    }
    pickEdge(`arrow:${there?.arrow.id ?? arrowId}`);
    return true;
  };
  /** Lets the person pick what a line between two sessions does. False when the boxes are no two sessions. */
  const askKind = (from: string, to: string, at: Point, replaces?: string): boolean => {
    const [start, end] = [sessionAt(from), sessionAt(to)];
    if (!start || !end || start === end || graph.reserved.has(start) || graph.reserved.has(end)) return false;
    setPending({ from: start, to: end, at, replaces });
    return true;
  };
  /**
   * The one way two boxes are joined, by the arrow tool or 잇기: a simulator hands its screen to the session, two agent
   * shapes hand the answer on, and with a session box at either end the person picks what the line does. False for any
   * other pair, whose arrow is a drawing or feeds a memo in.
   */
  const joinBoxes = (from: string, to: string, arrowId: string, at: Point): boolean => {
    if (joinScreenLine(from, to, arrowId) || joinFlow(from, to, arrowId)) return true;
    // An arrow that is already drawn stays what it is.
    return !isDrawing(arrowId) && askKind(from, to, at);
  };
  const cutArrow = (arrowId: string) => {
    const lines = screenLinesOf(sketch.now());
    const simulatorId = lines.find((line) => line.arrowId === arrowId)?.simulatorId;
    // Older lines of the same simulator are not drawn; they must not take over once this one is cut.
    const cut = new Set([arrowId, ...lines.flatMap((line) => (line.simulatorId === simulatorId ? [line.arrowId] : []))]);
    sketch.change((items) => items.filter((item) => !cut.has(item.id)));
    setEdgeId(null);
  };
  /** Two boxes can share one drawn line for several links; the one left is picked next, so another press cuts it too. */
  const cutLine = async (edge: GraphEdge) => {
    const arrowId = arrowIdOf(edge);
    if (arrowId) cutArrow(arrowId);
    if (!edge.linkId) return;
    const cut = await onAction({ type: "unlink-sessions", linkId: edge.linkId });
    if (cut === false) return;
    const rest = lined.edges.find((other) => other.linkId && other.id !== edge.id && [other.from, other.to].every((id) => id === edge.from || id === edge.to));
    setEdgeId((current) => (current === edge.id ? (rest?.id ?? null) : current));
  };
  const nameArrow = (arrowId: string, name: string) =>
    sketch.change((items) => items.map((item) => (item.id === arrowId && item.kind === "arrow" ? { ...item, label: name || undefined } : item)));

  /** Sends the work to the joined session, then keeps it on the line for the comments and captures that follow. */
  const sendScreenTask = async (arrowId: string, task: string): Promise<boolean> => {
    const line = screenLinesOf(sketch.now()).find((entry) => entry.arrowId === arrowId);
    if (!line || !takesPrompt(graph, line.receiver)) return false;
    const sent = await onAction({ type: "send-prompt", terminalHandle: line.receiver, text: screenTaskText(line, task) });
    if (sent === false) return false;
    sketch.change((items) => items.map((item) => (item.id === arrowId && item.kind === "arrow" ? { ...item, prompt: task } : item)));
    return true;
  };

  /** Same box: pin the end to the side it was dropped on. Another box: the line now runs there instead. */
  const moveEnd = async (edge: GraphEdge, end: "from" | "to", nodeId: string, side: Side, at: Point) => {
    const arrowId = arrowIdOf(edge);
    const linkId = edge.linkId ?? arrowId;
    if (!linkId || edge.kind === "fork" || edge.kind === "overlap") return;
    // A line between sessions ends on a session, so one dropped on an agent shape goes to the session in it.
    const landed = arrowId ? nodeId : sessionAt(nodeId);
    if (!landed) return;
    // A simulator's line knows an agent shape by the session in it.
    const shape = edge.screen && sketch.items.find((item) => item.id === nodeId);
    if (landed === edge[end] || (shape && shape.kind === "agent" && shape.sessionId === edge[end])) {
      save((current) => setEdgeEnd(current, linkId, end, side));
      return;
    }
    const from = end === "from" ? landed : edge.from;
    const to = end === "to" ? landed : edge.to;
    if (from === to) return;
    if (arrowId) {
      if (edge.screen ? joinScreenLine(from, to, arrowId) : joinFlow(from, to, arrowId)) save((current) => releaseEnds(current, new Set([arrowId])));
      else if (edge.flow) askKind(from, to, at, arrowId);
      return;
    }
    // A delegate prompt is not resent: moving the line should not hand the same work out twice.
    const moved = await onAction({ type: "connect-sessions", from, to, kind: edge.kind, prompt: edge.kind === "next" ? edge.prompt : null });
    if (moved === false) return;
    await onAction({ type: "unlink-sessions", linkId });
    setEdgeId(null);
  };

  const connect = (from: string, to: string, at: Point) => {
    joinBoxes(from, to, crypto.randomUUID(), at);
  };
  const pick = async (kind: LinkKind, prompt: string | null) => {
    if (!pending) return;
    setPending(null);
    const sent = await onAction({ type: "connect-sessions", from: pending.from, to: pending.to, kind, prompt });
    if (sent === false) setPending((current) => current ?? { ...pending, unsent: { kind, prompt } });
    else if (pending.replaces) cutArrow(pending.replaces);
  };


  const titleOf = (id: string) => {
    const agent = graph.nodes.get(id)?.agent;
    return agent ? nodeTitle(agent) : "세션";
  };

  const editRun = (run: TemplateRun) =>
    setEditing({ template: { id: run.templateId, name: run.name, cards: run.cards, routes: run.routes, updatedAt: 0 }, isNew: false, run });

  const menuContent = menu
    ? menuFor(menu.target, {
        graph: lined,
        onCutArrow: cutArrow,
        selected: selectedSessions,
        select: (ids) => select(ids, false),
        onAction: (action) => {
          // A terminal or session started from a right-click on an empty spot (canvas, worktree or project frame) lands where the click was.
          const onEmpty = menu.target.kind === "canvas" || menu.target.kind === "cluster" || menu.target.kind === "project";
          const worktreeId = graph.clusters.find((cluster) => "worktreePath" in action && cluster.worktree.path === action.worktreePath)?.worktree.worktreeId;
          const known = graph.clusters.find((cluster) => cluster.worktree.worktreeId === worktreeId)?.nodeIds ?? [];
          const shell = action.type === "open-terminal" && !action.openedFrom ? true : action.type === "launch-agent" ? false : null;
          const claim = onEmpty && worktreeId && shell !== null ? claimSpot(menu.at, { kind: "box", worktreeId, shell, known }) : null;
          const done = onAction(action);
          if (claim) done.catch(() => dropClaim(claim));
          return done;
        },
        onOpenWorktree,
        onConnectFrom: () => setConnecting(true),
        onOpenDoc: openDoc,
        onEditLink: (edgeId: string) => {
          showLead();
          setFocus(SELECTION_TAB);
          setSelected([]);
          setShowAllLinks(false);
          setEdgeId(edgeId);
        },
        tidies: tidyUnitOf(menu.target).kind,
        onTidy: () => {
          forgetReturn();
          tidy(tidyUnitOf(menu.target), menu.at);
        },
        onNewSession: (worktreeId) => setAgentSetup({ kind: "new", box: { x: menu.at.x, y: menu.at.y, ...AGENT_SIZE }, worktreeId }),
        onSetupAgent: setAgentSetup,
        renameSia: (botId, name) => {
          queryClient
            .fetchQuery(botsQueryOptions())
            .then((bots) => {
              const bot = bots.find((each) => each.id === botId);
              if (!bot) throw new Error("이 시아의 설정을 찾지 못했어요.");
              return saveBot({ ...bot, name });
            })
            .then((saved) => queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => (current ?? []).map((each) => (each.id === saved.id ? saved : each))))
            .catch((error: unknown) => toastError("rename-sia", error));
        },
        agentNodeOf: (itemId) => {
          const held = sketch.items.find((item) => item.id === itemId && item.kind === "agent");
          const sessionId = held?.kind === "agent" ? held.sessionId : null;
          if (!sessionId) return null;
          return [...graph.nodes.values()].find((node) => node.id === sessionId || node.agent.terminalHandle === sessionId)?.id ?? null;
        },
        onImportProject: () => {
          setAgentError(null);
          importPickedProject()
            .then((path) => path && void queryClient.invalidateQueries({ queryKey: boardKeys.all }))
            .catch((error: unknown) => {
              console.error("[canvas] import project failed", error);
              setAgentError(`프로젝트를 불러오지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
            });
        },
        rest,
        onEditRun: editRun,
        onEditColors: (targets, title) => setRecoloring({ targets, title, at: menu.screen }),
        areas: areaActions,
        ...(projectMenu ? { project: projectMenu } : {}),
        onSaveAsTemplate: (chosen) => setEditing({ template: draftFromSelection(crypto.randomUUID(), chosen, graph.edges, nodeTitle), isNew: true }),
      })
    : null;

  const reservedPick = liveSelected.length === 1 ? graph.reserved.get(liveSelected[0]!) : undefined;
  /** What the canvas selection shows when it is not one session; a single session gets its own tab instead. */
  const selectionView: PanelView | null = showAllLinks
    ? { kind: "all" }
    : selectedEdge
      ? { kind: "edge", edge: selectedEdge }
      : reservedPick
        ? { kind: "run", run: reservedPick.run, cardKey: reservedPick.card.key }
        : liveSelected.length > 1
          ? { kind: "many", count: liveSelected.length }
          : null;
  const activeId =
    focus === SELECTION_TAB && selectionView
      ? SELECTION_TAB
      : sessionTabs.includes(focus)
        ? focus
        : selectionView
          ? SELECTION_TAB
          : (sessionTabs.at(-1) ?? EMPTY_TAB);

  const clearSelection = () => {
    setSelected([]);
    setEdgeId(null);
    setShowAllLinks(false);
  };
  const sidePanel = (view: PanelView) => (
    <SidePanel
      graph={lined}
      onCutArrow={cutArrow}
      onNameArrow={nameArrow}
      onSendScreenTask={sendScreenTask}
      view={view}
      renderCard={renderCard}
      onAction={onAction}
      onOpenWorktree={onOpenWorktree}
      onEditRun={editRun}
      originOf={(agent) => (
        <PanelOrigin
          agent={agent}
          agents={openers}
          cards={chipsOf(agent)}
          onOpenSession={(id) => (graph.nodes.has(id) ? openSessionTab(id) : undefined)}
          onOpenSia={(botId) => onOpenSia?.(botId)}
          onOpenCard={(cardId) => onOpenCard?.(cardId)}
        />
      )}
    />
  );
  const leadTabs: CanvasPanelTab[] = [
    ...sessionTabs.flatMap((id): CanvasPanelTab[] => {
      const device = deviceOf(id);
      if (device) {
        const sessions = device.joined.flatMap((sessionId) => graph.nodes.get(sessionId)?.agent ?? []).filter((agent) => agent.terminalHandle);
        return [{ id, label: device.name, content: <SimulatorAgentPanel key={device.udid} udid={device.udid} name={device.name} sessions={sessions} onClose={() => closeTab(id)} />, closable: true }];
      }
      const agent = graph.nodes.get(id)?.agent;
      if (!agent) return [];
      const onDetach = (at: ScreenPoint) => {
        if (openSessionWindow(id, at)) closeTab(id);
      };
      return [{ id, label: nodeTitle(agent), content: sidePanel({ kind: "agent", agent }), closable: true, onDetach, sessionId: id, onMoved: () => closeTab(id) }];
    }),
    ...(selectionView ? [{ id: SELECTION_TAB, label: panelLabel(selectionView), content: sidePanel(selectionView), closable: true }] : []),
    ...(sessionTabs.length === 0 && !selectionView ? [{ id: EMPTY_TAB, label: panelLabel({ kind: "empty" }), content: sidePanel({ kind: "empty" }), closable: false }] : []),
  ];
  const activateTab = (id: string) => {
    if (id === SELECTION_TAB || id === EMPTY_TAB) {
      setFocus(SELECTION_TAB);
      return;
    }
    setFocus(id);
    if (deviceOf(id)) return;
    setSelected([id]);
    markSeen([id]);
    setEdgeId(null);
    setShowAllLinks(false);
    setPending(null);
  };
  const closeTab = (id: string) => {
    if (id === SELECTION_TAB) {
      clearSelection();
      return;
    }
    writeTabs(sessionTabs.filter((other) => other !== id));
    if (liveSelected.includes(id)) setSelected([]);
  };

  const conductorCluster = conductorFor ? graph.clusters.find((cluster) => cluster.id === conductorFor.clusterId) ?? null : null;
  const templateCluster = templateFor ? graph.clusters.find((cluster) => cluster.id === templateFor.clusterId) ?? null : null;

  /** Double-clicking a box answers it in the side panel, opening the panel if it was folded away. */
  const openNode = (id: string) => {
    select([id], false);
    if (panelCollapsed) writePanelPref([]);
  };

  const waitingTurns = myTurnSessions(projectFrames ? everyAgent : agents, rest.restOf);
  const [visitedTurns, setVisitedTurns] = useState<string[]>([]);
  const goToNextTurn = () => {
    const next = nextMyTurn(waitingTurns, visitedTurns);
    if (!next) return;
    const { agent } = next;
    setVisitedTurns(next.visited);
    if (!agents.some((shown) => shown.id === agent.id)) onShowHidden?.(agent);
    if (!agent.orchestration?.conductor && !matchesChips(agent, chipsOn, rest.restOf)) writeChips([]);
    clearSelection();
    setMenu(null);
    setPending(null);
    showLead();
    setSelected([agent.id]);
    setFocus(agent.id);
    if (!storedTabs.includes(agent.id)) writeTabs([...storedTabs.filter((id) => deviceOf(id) || everyAgent.some((other) => other.id === id)), agent.id]);
    if (panelCollapsed) writePanelPref([]);
    unseenTurns.markSeen([agent]);
    requestAim(canvasKey(scope), { kind: "session", id: agent.id }, { comeBack: true });
  };
  const somethingOpen = () =>
    [menu, pending, conductorFor, templateFor, agentSetup, editing, deleting, recoloring].some((open) => open !== null) ||
    connecting ||
    document.querySelector("[role=menu], [role=dialog]") !== null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "KeyG" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return;
      if (isTyping(event.target) || (event.target instanceof Element && event.target.closest("aside")) || somethingOpen()) return;
      goToNextTurn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || isTyping(event.target)) return;
      if (event.target instanceof Element && event.target.closest("aside")) return;
      if (somethingOpen()) {
        setAgentSetup(null);
        return;
      }
      if (document.querySelector("[data-sketch-picked]")) return;
      returnFromAim(canvasKey(scope));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  const pendingAim = useCanvasAimStore((state) => state.pending);

  const chipCounts = countChips(agents, rest.restOf);

  /**
   * Delete or Backspace, always through a modal: picked sessions close, picked sias are removed, a picked worktree goes
   * to the worktree delete modal (which deletes it from disk), and a picked project only leaves the list.
   */
  const askDelete = ({ ids, frame }: { ids: string[]; frame: string | null }) => {
    if (ids.length > 0) {
      const picked = ids.flatMap((id) => graph.nodes.get(id)?.agent ?? []);
      const bots = picked.flatMap((agent) => agent.orchestration?.conductor?.bot ?? []);
      const sessions = picked.filter((agent) => !agent.orchestration?.conductor?.bot && agent.terminalHandle);
      if (bots.length === 0 && sessions.length === 0) return;
      setDeleting({
        title: bots.length === 0 ? "세션 닫기" : sessions.length === 0 ? "시아 지우기" : "세션 닫기 · 시아 지우기",
        message: picked.map(nodeTitle).join(", "),
        confirm: bots.length === 0 ? "닫기" : "지우기",
        run: () => {
          if (sessions.length > 0) closeSessions(sessions, onAction);
          bots.forEach((botId) =>
            removeBot(botId)
              .then(() => queryClient.invalidateQueries({ queryKey: botKeys.all }))
              .catch((error: unknown) => toastError("bots", error, { botId })),
          );
        },
      });
      return;
    }
    if (!frame) return;
    if (frame.startsWith(projectKey(""))) {
      const repo = frame.slice(projectKey("").length);
      if (!projectMenu || !repo) return;
      setDeleting({ title: "프로젝트 목록에서 빼기", message: `${repo} 프로젝트를 목록에서 뺄까요? 폴더와 워크트리, 세션은 그대로 남아요.`, confirm: "빼기", run: () => projectMenu.remove(repo) });
      return;
    }
    const cluster = graph.clusters.find((entry) => entry.id === frame);
    if (cluster && !cluster.worktree.isMain) requestRemoveWorktree(cluster.worktree, cluster.nodeIds.length);
  };

  return (
    <div className="flex h-dvh min-w-0">
      {deleting && <DeleteConfirm request={deleting} onClose={() => setDeleting(null)} />}
      {menuContent && menu && <CanvasMenu key={`${menu.screen.x}:${menu.screen.y}`} at={menu.screen} {...menuContent} onClose={() => setMenu(null)} />}
      {recoloring && <ItemColorEditor {...recoloring} onClose={() => setRecoloring(null)} />}
      {editing && (
        <TemplateEditor key={editing.run?.id ?? editing.template.id} initial={editing.template} isNew={editing.isNew} run={editing.run} onClose={() => setEditing(null)} />
      )}
      <div className="relative min-w-0 flex-1">
        <CanvasStage
          key={stageKey}
          graph={staged}
          sketch={sketch}
          agents={{
            roles: roles.roles,
            sessionOf: (id) => graph.nodes.get(id),
            takesPrompt: (id) => takesPrompt(graph, id),
            folders: worktrees.map((worktree) => ({ path: worktree.path, name: `${worktree.repo} · ${worktree.name}` })),
            onStart: (itemId, items) => {
              setAgentError(null);
              startCanvasAgent({ items, change: sketch.change }, itemId)
                .then((sessionId) => {
                  if (!sessionId) return;
                  openSessionTab(sessionId);
                  if (panelCollapsed) writePanelPref([]);
                })
                .catch((error: unknown) => {
                  console.warn("[canvas] agent start failed", itemId, error);
                  setAgentError(`에이전트를 시작하지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
                });
            },
            onHandoff: (from, to) => {
              setAgentError(null);
              handoffCanvasAgent(from, to).catch((error: unknown) => {
                console.warn("[canvas] handoff failed", from, to, error);
                setAgentError(`넘기지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
              });
            },
            onFolder: (itemId, cwd) => sketch.change((items) => items.map((item) => (item.id === itemId && item.kind === "agent" ? { ...item, cwd } : item))),
            onOpen: (id) => {
              openSessionTab(id);
              if (panelCollapsed) writePanelPref([]);
            },
            onDevice: (udid) => {
              showLead();
              openSessionTab(deviceTab(udid));
              if (panelCollapsed) writePanelPref([]);
            },
            onResend: (sessionId, text) => void onAction({ type: "send-prompt", terminalHandle: sessionId, text }),
          }}
          agentSetup={agentSetup}
          onAgentSetup={setAgentSetup}
          sessionStarts={(worktreeId) => {
            const cluster = graph.clusters.find((entry) => entry.worktree.worktreeId === worktreeId);
            // 시아 and the template open their own forms where the session setup was.
            const at = agentSetup?.kind === "new" ? { x: agentSetup.box.x, y: agentSetup.box.y } : { x: 0, y: 0 };
            const onSia = () => {
              setAgentSetup(null);
              setConductorFor({ clusterId: cluster?.id ?? null, at });
            };
            if (!cluster) return { onSia };
            return {
              onDefault: () => {
                setAgentSetup(null);
                if (agentSetup?.kind === "new") claimSpot(at, { kind: "box", worktreeId: cluster.worktree.worktreeId, shell: false, known: cluster.nodeIds });
                void onAction({ type: "launch-agent", worktreePath: cluster.worktree.path, prompt: "" });
              },
              onSia,
              onTemplate: () => {
                setAgentSetup(null);
                setTemplateFor({ clusterId: cluster.id, at });
              },
            };
          }}
          sia={<SiaButton scope={scope} worktrees={worktrees} />}
          viewMenu={
            <ViewMenu
              showAllLinks={showAllLinks}
              showWorktreeLines={showWorktreeLines}
              onToggleWorktreeLines={() => setShowWorktreeLines((value) => !value)}
              onToggleRules={() => {
                if (!showAllLinks) {
                  showLead();
                  setFocus(SELECTION_TAB);
                }
                setShowAllLinks(!showAllLinks);
              }}
              onTidy={() => {
                forgetReturn();
                tidy({ kind: "canvas" }, null);
              }}
            />
          }
          positions={positions}
          anchors={anchors}
          areas={canvasAreas}
          renamingAreaId={renamingAreaId}
          sizes={canvas.sizes}
          headWidths={canvas.headWidths}
          onMeasureHead={(id, width) => {
            // A frame measured for the first time is still being placed, so it is the one that finds room;
            // a later change keeps it where it is, and placed neighbours never move.
            if (canvas.headWidths[id] !== width)
              save((current) =>
                current.headWidths[id] === width
                  ? current
                  : settleAfter(current.headWidths[id] === undefined ? { yielding: [id] } : { lead: [id] })({ ...current, headWidths: { ...current.headWidths, [id]: width } }),
              );
          }}
          projectFrames={projectFrames}
          extrasOf={extrasOf}
          selectedIds={new Set(liveSelected)}
          selectedEdgeId={edgeId}
          ends={canvas.ends}
          connecting={connecting}
          viewport={canvas.viewport}
          aim={canvasReady && pendingAim?.canvas === canvasKey(scope) ? pendingAim : null}
          onAimed={takeAim}
          focusedId={focusedId}
          onFocusBox={(id) => toggleBoxAim(canvasKey(scope), id)}
          now={now}
          stepsOf={(worktree) => {
            const task = worktree.flowTasks[0];
            return task ? buildSteps(modeOf(worktree.repo), task, worktree.pullRequest) : null;
          }}
          roundDocOf={(worktree) => roundDocOf(worktree.flowTasks[0])}
          overlay={(zoom) => (
            <>
              {conductorFor && (conductorFor.clusterId === null || conductorCluster) && (
                <ConductorPopover
                  key={conductorFor.clusterId ?? "every-project"}
                  at={conductorFor.at}
                  zoom={zoom}
                  worktree={conductorCluster && { path: conductorCluster.worktree.path, name: conductorCluster.worktree.name }}
                  onMade={(botId) => claimSpot(conductorFor.at, { kind: "sia", botId })}
                  onClose={() => setConductorFor(null)}
                />
              )}
              {templateFor && templateCluster && (
                <TemplatePopover
                  key={templateFor.clusterId}
                  at={templateFor.at}
                  zoom={zoom}
                  worktreePath={templateCluster.worktree.path}
                  worktreeName={templateCluster.worktree.name}
                  branch={templateCluster.worktree.branch}
                  onEdit={(template) => setEditing(template ? { template, isNew: false } : { template: blankTemplate(crypto.randomUUID()), isNew: true })}
                  onDraft={(template) => setEditing({ template, isNew: true })}
                  onClose={() => setTemplateFor(null)}
                />
              )}
              {pending && (
                <ConnectPicker
                  at={pending.at}
                  zoom={zoom}
                  fromTitle={titleOf(pending.from)}
                  toTitle={titleOf(pending.to)}
                  unsent={pending.unsent}
                  onPick={(kind, prompt) => void pick(kind, prompt)}
                  onCancel={() => setPending(null)}
                />
              )}
            </>
          )}
          onSelect={select}
          onDelete={askDelete}
          onOpenNode={openNode}
          onSelectEdge={(edge: GraphEdge) => pickEdge(edge.id)}
          onJoin={joinBoxes}
          onCutLine={(edge) => void cutLine(edge)}
          onDrawingsPutDown={putDown}
          onMove={moveBoxes}
          onResize={(id, size, at) => save((current) => rearrange(current, resizeBox(current, id, size, at), { lead: [id] }))}
          onResetSize={(id) => save((current) => resetSize(current, id))}
          onOpenProject={onOpenProject}
          onConnect={connect}
          onMoveEnd={(edge, end, nodeId, side, at) => void moveEnd(edge, end, nodeId, side, at)}
          onContextMenu={(target, at, screen) => {
            setPending(null);
            // Right-clicking a box outside the selection makes it the selection, like Figma; anything else lets the selection go.
            if (!(target.kind === "node" && liveSelected.includes(target.id))) {
              setSelected(target.kind === "node" ? [target.id] : []);
              setEdgeId(null);
              setShowAllLinks(false);
            }
            setMenu({ target, at, screen });
          }}
          onViewportChange={(viewport) => updateCanvas((current) => ({ ...current, viewport }))}
          onOpenWorktree={onOpenWorktree}
          onOpenDoc={openDoc}
          onOpenElsewhere={onOpenElsewhere}
          onToggleArea={areaActions.toggle}
          onRenameArea={(areaId, name) => {
            setRenamingAreaId(null);
            if (name) areaActions.rename(areaId, name);
          }}
        >
          <div data-canvas-head className="pointer-events-none absolute top-4 left-4 flex max-w-[45%] flex-col gap-1.5">
            <div className="pointer-events-auto">{header}</div>
            <div className="pointer-events-auto">
              <StateChips sessions={agents.length - chipCounts.terminal} counts={chipCounts} on={chipsOn} onToggle={toggleChip} onClear={() => writeChips([])} />
            </div>
            <div className="pointer-events-auto flex gap-1.5 self-start">
              <MyTurnJump count={waitingTurns.length} onJump={goToNextTurn} />
              <DevicesOn />
            </div>
            {connecting && <p className="text-[12px] font-semibold text-fg">잇기 모드 · 상자에서 상자로 끌어요 (Esc로 끄기)</p>}
            {agentError && (
              <p role="alert" className="pointer-events-auto text-[12px] text-accent">
                {agentError}
              </p>
            )}
          </div>
          <Legend showWorktreeLines={showWorktreeLines} withSia={graph.sia !== null && !graph.sia.ghost} />

        </CanvasStage>
      </div>
      {panelCollapsed ? (
        <button
          type="button"
          onClick={() => writePanelPref([])}
          title="오른쪽 패널 펼치기"
          className="flex h-full w-9 shrink-0 flex-col items-center gap-2 border-l border-hair bg-bg pt-4 text-[12px] font-semibold text-muted hover:bg-tint hover:text-fg"
        >
          <span aria-hidden>«</span>
          {sessionTabs.includes(activeId) && <span className="size-2 rounded-full bg-ask" />}
          {docTabCount > 0 && <span title={`열린 문서 ${docTabCount}개`}>{docTabCount}</span>}
        </button>
      ) : (
        renderPanel({
          tabs: leadTabs,
          activeId,
          onActivate: activateTab,
          onClose: closeTab,
          onCollapse: () => {
            writePanelPref(["collapsed"]);
          },
          onDropSession: requestDock,
        })
      )}
    </div>
  );
}
