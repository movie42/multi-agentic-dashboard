"use client";

import { useEffect, useRef, useState } from "react";
import type { WorktreeSummary } from "@/common/board/types";
import { screenLinesOf } from "@/common/sketch/screenComments";
import type { WorkflowStep } from "@/common/workflow/types";
import type { SessionArea } from "@/client/entities/session-area";
import { clampZoom, type Viewport } from "../model/canvasState";
import { arrowIdOf, projectKey, type GraphEdge, type GraphNode, type ProjectGraph } from "../model/graph";
import {
  areaKey,
  CLUSTER_HEAD,
  CLUSTER_PAD,
  type EdgeEnds,
  type HeadWidths,
  intersects,
  MAX_NODE,
  MIN_NODE,
  nearestSide,
  nodeRect,
  NODE_SIZE,
  portRects as placePorts,
  type Point,
  PROJECT_HEAD,
  PROJECT_PAD,
  type Rect,
  type Side,
  type Size,
  type Sizes,
  unionRect,
} from "../model/layout";
import { minus, rebaseDrawings } from "../model/drawings";
import { boxSizeOf, drawingReachOf, frameRects, keepingCorners, sketchFramesOf } from "../model/frames";
import { layLines } from "./layLines";
import { EdgeMarkers, GraphEdges } from "./GraphEdges";
import { AreaFrame, ClusterFrame, ProjectFrame, ResizeCorner } from "./Frames";
import { NodeBox, type NodeExtras } from "./NodeBox";
import { SiaNode, siaChildren } from "./SiaNode";
import { FocusTab } from "./FocusTab";
import { ReservedBox } from "./ReservedBox";
import { SeaRoutes } from "./SeaRoutes";
import { arrowTags, isSketchTool, type PutDown, type SectionCarry, SKETCH_TOOLS, SketchCapture, SketchItems, useSketchTools } from "./SketchLayer";
import { CanvasToolbar, POINTER_TOOLS, type PointerTool } from "./CanvasToolbar";
import { AgentSetup, NEW_AGENT, SETUP_WIDTH, setupSpot, type AgentDraft, type AgentSetupTarget, type SessionStarts } from "./AgentSetup";
import type { CanvasAgentContext } from "./AgentShape";
import type { Sketch } from "../model/useSketch";
import { boundsOf } from "@/common/sketch/ops";
import { commitTree, resolveTree, sectionHolds, type TreeFrames } from "@/common/sketch/tree";
import type { SketchItem } from "@/common/sketch/types";
import { type AimTarget, type CanvasAim, centerView, FIT_MARGIN, fitView, forgetReturn } from "../model/canvasAim";
import { keepsWheel } from "../model/wheel";

const DRAG_THRESHOLD = 3;
const HEAD_GAP = 16;
const MAX_HEAD_SHARE = 0.4;
const INTERACTIVE =
  "button, input, textarea, select, a, [contenteditable='true'], [data-edge]";

type Gesture =
  | {
      kind: "pan";
      screen: Point;
      origin: Viewport;
      moved: boolean;
      clickId: string | null;
    }
  | {
      kind: "move";
      ids: string[];
      start: Point;
      delta: Point;
      moved: boolean;
      clickId: string | null;
      additive: boolean;
      /** The frame whose header was pressed: a click without a drag picks it. */
      frameId?: string;
    }
  /** `frameId` is the worktree or project frame whose empty inside was pressed. */
  | { kind: "marquee"; start: Point; rect: Rect | null; additive: boolean; frameId?: string }
  | { kind: "connect"; from: string }
  | { kind: "resize"; id: string; start: Point; base: Rect; frame: boolean; moved: boolean }
  | { kind: "end"; edge: GraphEdge; end: LineEnd };

type LineEnd = "from" | "to";

/** Smallest a worktree frame can be resized to. */
const MIN_FRAME: Size = { w: 240, h: 120 };

export type MenuTarget = {
  kind: "node" | "cluster" | "area" | "project" | "edge" | "canvas" | "agent";
  id: string;
};

const DRAG_MENU_KIND: Record<string, MenuTarget["kind"]> = { area: "area", project: "project", cluster: "cluster" };

/** A worktree's named area as the canvas draws it; `memberIds` are the sessions shown in that worktree. */
export interface CanvasArea {
  area: SessionArea;
  clusterId: string;
  memberIds: string[];
}

const DOUBLE_CLICK_MS = 400;

interface Drag {
  ids: ReadonlySet<string>;
  dx: number;
  dy: number;
  /** Frames being dragged themselves (by a header, or carried by a section): a section holding them stays put meanwhile. */
  frames?: readonly string[];
  leaving?: ReadonlySet<string>;
}

interface Carrying {
  ids: string[];
  frames: readonly string[];
  sias: ReadonlyMap<string, string>;
  leaving: ReadonlySet<string>;
}

const NOT_CARRYING: Carrying = { ids: [], frames: [], sias: new Map(), leaving: new Set() };

interface CanvasStageProps {
  graph: ProjectGraph;
  positions: ReadonlyMap<string, Point>;
  anchors: ReadonlyMap<string, Point>;
  areas: CanvasArea[];
  /** The area whose name is being typed, right after it was made. */
  renamingAreaId: string | null;
  /** Boxes and frames a person resized. */
  sizes: Sizes;
  /** Worktree and project frame headers' widths, by cluster id or `projectKey`; a frame is never narrower than its header. */
  headWidths: HeadWidths;
  /** A worktree or project frame's header was measured at this width. */
  onMeasureHead: (frameId: string, width: number) => void;
  /** Draw a frame around each project's worktrees, for the canvas that shows every project. */
  projectFrames?: boolean;
  /** Chips and lines a box shows beyond the session itself. */
  extrasOf?: (node: GraphNode) => NodeExtras;
  selectedIds: ReadonlySet<string>;
  selectedEdgeId: string | null;
  ends: Record<string, EdgeEnds>;
  connecting: boolean;
  viewport: Viewport | null;
  aim?: CanvasAim | null;
  onAimed?: (before: Viewport) => void;
  focusedId?: string | null;
  onFocusBox?: (id: string) => void;
  /** Memos and drawings on this canvas. */
  sketch: Sketch;
  /** What agent shapes need beyond the canvas; the frame a shape sits in gives its folder. */
  agents?: Omit<CanvasAgentContext, "folderOf" | "onStart"> & {
    /** Start the agent; `items` is the drawing with its task typed in and every waiting agent's folder filled. */
    onStart: (itemId: string, items: SketchItem[]) => void;
  };
  /** The agent the setup panel is open for, next to it on the canvas; null when closed. */
  agentSetup?: AgentSetupTarget | null;
  onAgentSetup?: (target: AgentSetupTarget | null) => void;
  /** The kinds of 새 세션 that start at once in this worktree, offered before the agent steps. */
  sessionStarts?: (worktreeId: string | null) => SessionStarts;
  /** The 시아 button and the 보기 menu, placed in the one toolbar. */
  sia?: React.ReactNode;
  viewMenu?: React.ReactNode;
  now: number;
  stepsOf: (worktree: WorktreeSummary) => WorkflowStep[] | null;
  roundDocOf: (worktree: WorktreeSummary) => string | null;
  /** World-coordinate extras drawn above the nodes (the ghost box, the line-kind picker); gets the zoom so a popover can stay readable. */
  overlay?: (zoom: number) => React.ReactNode;
  /** Screen-space extras over the canvas (legend). */
  children?: React.ReactNode;
  onSelect: (ids: string[], additive: boolean) => void;
  /** Delete or Backspace on the picked boxes, or else on the picked worktree or project frame. */
  onDelete?: (picked: { ids: string[]; frame: string | null }) => void;
  /** A box clicked twice in a row without moving. */
  onOpenNode?: (id: string) => void;
  onSelectEdge: (edge: GraphEdge) => void;
  onDrawingsPutDown?: (put: PutDown) => void;
  /**
   * Boxes or frames dragged. For boxes dragged by themselves, `dropArea` is the area of their worktree
   * they were dropped on, or null outside every area; it is undefined when a frame was dragged.
   */
  onMove: (moved: Map<string, Point>, dropArea?: string | null) => void;
  /** A box or frame resized from its corner; a frame also pins its top-left corner at `at`. */
  onResize: (id: string, size: Size, at?: Point) => void;
  /** The resize corner clicked twice: back to the default size. */
  onResetSize: (id: string) => void;
  onOpenProject?: (repo: string) => void;
  onConnect: (from: string, to: string, at: Point) => void;
  /** Joins two boxes with a line that does something; false when an arrow between them is only a drawing. */
  onJoin?: (from: string, to: string, arrowId: string, at: Point) => boolean;
  /** Cuts the picked line, as 끊기 does. */
  onCutLine?: (edge: GraphEdge) => void;
  /** A line end dropped on a box: the same box moves it to another side, another box reconnects it. */
  onMoveEnd: (
    edge: GraphEdge,
    end: LineEnd,
    nodeId: string,
    side: Side,
    at: Point,
  ) => void;
  /** `at` is on the canvas, `screen` in viewport pixels. */
  onContextMenu: (target: MenuTarget, at: Point, screen: Point) => void;
  onViewportChange: (viewport: Viewport) => void;
  onOpenWorktree: (worktreeId: string) => void;
  onOpenDoc: (target: string) => void;
  onOpenElsewhere: (repo: string, worktreeId: string) => void;
  onToggleArea: (areaId: string) => void;
  /** A typed name, or null when the typing was given up. */
  onRenameArea: (areaId: string, name: string | null) => void;
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

const shifted = (point: Point, drag: Drag | null, id: string): Point =>
  drag?.ids.has(id) ? { x: point.x + drag.dx, y: point.y + drag.dy } : point;

/**
 * The canvas itself, with two pointer tools like Figma: 편집 (V) drags boxes and frame headers and
 * drags empty space to select several; 이동 (H) drags anywhere to pan. Space or the middle button pans
 * in either tool, ⌘/pinch + wheel zooms. Coordinates go through SVG
 * attributes, so nothing here needs an inline style.
 */
export function CanvasStage(props: CanvasStageProps) {
  const {
    graph,
    positions,
    anchors,
    areas,
    renamingAreaId,
    sizes: savedSizes,
    headWidths,
    projectFrames = false,
    extrasOf,
    selectedIds,
    selectedEdgeId,
    ends,
    connecting,
    viewport,
    sketch,
    now,
    stepsOf,
    roundDocOf,
    overlay,
    children,
  } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  /** What the section being dragged carries, taken when the drag starts. */
  const carrying = useRef<Carrying>(NOT_CARRYING);
  const [view, setView] = useState<Viewport>(
    viewport ?? { x: FIT_MARGIN, y: FIT_MARGIN, zoom: 1 },
  );
  const [drag, setDrag] = useState<Drag | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [connectLine, setConnectLine] = useState<{
    from: Point;
    to: Point;
  } | null>(null);
  const [endDrag, setEndDrag] = useState<{
    edgeId: string;
    end: LineEnd;
    point: Point;
  } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  const [tool, setTool] = useState<PointerTool>("select");
  /** A worktree, project or area frame clicked last: it only shows as picked, by its frame key. */
  const [pickedFrame, setPickedFrame] = useState<string | null>(null);
  /** The canvas's width on screen, so the agent setup can open on the side that has room. */
  const [canvasWidth, setCanvasWidth] = useState(Number.POSITIVE_INFINITY);
  const [resizing, setResizing] = useState<{ id: string; rect: Rect } | null>(null);

  const sizes: Sizes = resizing ? { ...savedSizes, [resizing.id]: { w: resizing.rect.w, h: resizing.rect.h } } : savedSizes;
  const sia = graph.sia;
  const sizeOf = boxSizeOf(graph, sizes);
  const layoutDuring = (drag: Drag | null) => {
    const shown = new Map(
      [...positions].map(([id, point]) => [id, shifted(point, drag, id)]),
    );
    const shownAnchor = (id: string) =>
      resizing?.id === id ? { x: resizing.rect.x, y: resizing.rect.y } : shifted(anchors.get(id) ?? { x: 0, y: 0 }, drag, id);
    const leaving = drag?.leaving ?? NOT_CARRYING.leaving;
    const staying = leaving.size === 0 ? graph : { ...graph, projects: graph.projects.map((project) => ({ ...project, conductorIds: project.conductorIds.filter((id) => !leaving.has(id)) })) };
    const bareFrames = frameRects({ graph: staying, positions: shown, anchorOf: shownAnchor, sizes, areas, projectFrames, headWidths });
    const stillOrigins = drag ? frameRects({ graph, positions, anchorOf: (id) => anchors.get(id) ?? { x: 0, y: 0 }, sizes, areas, projectFrames, headWidths }).origins : null;
    const originsMoved = new Map([...bareFrames.origins].flatMap(([id, to]): Array<[string, Point]> => {
      const from = drag?.ids.has(id) && stillOrigins?.get(id);
      return from ? [[id, minus(to, from)]] : [];
    }));
    const reachNow = (items: SketchItem[]) => drawingReachOf(stillOrigins ? rebaseDrawings(stillOrigins, bareFrames.origins, originsMoved)(items) : items);
    const frames = frameRects({ graph: staying, positions: shown, anchorOf: shownAnchor, sizes, areas, projectFrames, headWidths, ...reachNow(sketch.items) });
    // A section holding a frame being dragged stays where it was until the frame is dropped (or moves by its own drag).
    const draggedFrames = drag?.frames ?? [];
    const placeOrigins = new Map([...(stillOrigins ?? frames.origins), ...[...frames.origins].filter(([id]) => drag?.ids.has(id))]);
    // What a section covers is judged by the frames' own bodies: a frame grown to wrap a section never outruns it.
    const sketchFrames: TreeFrames = {
      ...sketchFramesOf(frames, bareFrames),
      origins: placeOrigins,
      ...(stillOrigins && draggedFrames.length > 0
        ? { still: new Map([...placeOrigins, ...draggedFrames.flatMap((id): Array<[string, Point]> => { const corner = stillOrigins.get(id); return corner ? [[id, corner]] : []; })]) }
        : {}),
    };
    return { staying, shown, shownAnchor, reachNow, frames, sketchFrames };
  };
  const { staying, shown, shownAnchor, reachNow, frames, sketchFrames } = layoutDuring(drag);
  const { areas: areaRects, clusters: clusterRects, projects: projectRects } = frames;
  /** A cluster drag carries its area headers along, so an empty or folded one moves with the frame. */
  const areaKeysOf = (clusterId: string) => areas.filter((entry) => entry.clusterId === clusterId).map((entry) => areaKey(entry.area.id));
  const rectOf = (id: string): Rect | null => {
    const point = shown.get(id);
    return point ? nodeRect(point, sizeOf(id)) : (clusterRects.get(id) ?? projectRects.find((entry) => projectKey(entry.repo) === id)?.rect ?? heldRects.get(id) ?? drawnRects.get(id) ?? null);
  };
  const portRects = placePorts(graph.ports, shown, sizes);
  const toWorld = (clientX: number, clientY: number): Point => {
    const box = svgRef.current?.getBoundingClientRect();
    return {
      x: (clientX - (box?.left ?? 0) - view.x) / view.zoom,
      y: (clientY - (box?.top ?? 0) - view.y) / view.zoom,
    };
  };

  const within = (point: Point, rect: Rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
  /** A frame dropped by its header: the sections that held it or that it lands on decide again whether they hold it. */
  const regroupSections = (frameId: string, dropped: Drag) => {
    const { sketchFrames } = layoutDuring(dropped);
    const landed = sketchFrames.frames.find((frame) => frame.id === frameId)?.rect;
    if (!landed) return;
    sketch.change((stored) => {
      const world = resolveTree(stored, sketchFrames);
      const touched = new Set(
        world
          .filter((item) => {
            if (item.kind !== "section") return false;
            const box = boundsOf(item);
            // Any section the frame lands on is looked at again; the tree decides whether it now holds the frame.
            const touches = landed.x < box.x + box.w && box.x < landed.x + landed.w && landed.y < box.y + box.h && box.y < landed.y + landed.h;
            return sectionHolds(item).includes(frameId) || touches;
          })
          .map((item) => item.id),
      );
      return touched.size === 0 ? stored : commitTree(stored, world, touched, { frames: sketchFrames.frames, origins: sketchFrames.origins }, { keep: touched, taking: new Set([frameId]) });
    });
  };
  const folderOf = (frameId: string | undefined): string | null => {
    if (!frameId) return null;
    const cluster = graph.clusters.find((entry) => entry.id === frameId);
    if (cluster) return cluster.worktree.path;
    const repo = frameId.startsWith("project:") ? frameId.slice("project:".length) : null;
    const home = graph.clusters.filter((entry) => entry.worktree.repo === repo);
    return (home.find((entry) => entry.worktree.isMain) ?? home[0])?.worktree.path ?? null;
  };
  const host = props.agents;
  const agentContext: CanvasAgentContext | undefined = host && {
    ...host,
    folderOf: (item) => folderOf(item.parent?.id),
    onStart: (itemId) => {
      const items = sketch.items.map((item) => (item.kind === "agent" && item.sessionId === null ? { ...item, cwd: item.cwd ?? folderOf(item.parent?.id) } : item));
      sketch.change(() => items);
      host.onStart(itemId, items);
    },
  };
  /** A session box's place, for an arrow end attached to it. */
  const nodeRectOf = (id: string): Rect | null => {
    const point = shown.get(id);
    return point ? nodeRect(point, sizeOf(id)) : null;
  };
  /** Everything a dragged project frame carries: its 시아, worktrees, their areas and sessions. */
  const projectMembers = (repo: string) => [
    projectKey(repo),
    ...(graph.projects.find((project) => project.repo === repo)?.conductorIds.filter((member) => positions.has(member)) ?? []),
    ...graph.clusters
      .filter((cluster) => cluster.worktree.repo === repo)
      .flatMap((cluster) => [cluster.id, ...areaKeysOf(cluster.id), ...cluster.nodeIds.filter((member) => positions.has(member))]),
  ];
  /** A worktree frame moves with its sessions, and with any 시아 put down inside it. */
  const clusterMembers = (id: string) => {
    const rect = clusterRects.get(id);
    const riders = rect
      ? graph.conductors.flatMap((node) => {
          const point = positions.get(node.id);
          if (!point) return [];
          const size = sizeOf(node.id);
          const center = { x: point.x + size.w / 2, y: point.y + size.h / 2 };
          return center.x >= rect.x && center.x <= rect.x + rect.w && center.y >= rect.y && center.y <= rect.y + rect.h ? [node.id] : [];
        })
      : [];
    return [id, ...areaKeysOf(id), ...(graph.clusters.find((cluster) => cluster.id === id)?.nodeIds ?? []), ...riders];
  };
  const carriedBy = (by: Point): Drag => ({ ids: new Set(carrying.current.ids), dx: by.x, dy: by.y, frames: carrying.current.frames, leaving: carrying.current.leaving });
  /** A dragged section carries the frames it holds, with everything in them, and the sessions and 시아 whose middle is in it. */
  const sectionCarry: SectionCarry = {
    start: (sections) => {
      const held = sections.flatMap((section) => section.holds);
      const inFrames = new Set(held.flatMap((id) => (id.startsWith(projectKey("")) ? projectMembers(id.slice(projectKey("").length)) : graph.clusters.some((cluster) => cluster.id === id) ? clusterMembers(id) : [])));
      const inArea = new Set(areas.flatMap((entry) => entry.memberIds));
      const sias = [...graph.conductors.map((node) => node.id), ...(sia ? [sia.id] : [])];
      const taken = sections.map((section) => {
        const lying = (id: string) => {
          const point = positions.get(id);
          if (!point || inFrames.has(id)) return false;
          const rect = nodeRect(point, sizeOf(id));
          return section.boxes.some((box) => within({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, box));
        };
        const sessions = (graph.clusters.find((cluster) => cluster.id === section.home)?.nodeIds ?? []).filter((id) => !inArea.has(id) && lying(id));
        return { id: section.id, sessions, sias: sias.filter(lying) };
      });
      carrying.current = {
        ids: [...new Set([...inFrames, ...taken.flatMap((entry) => [...entry.sessions, ...entry.sias])])],
        frames: held,
        sias: new Map(taken.flatMap((entry) => entry.sias.map((id) => [id, entry.id] as const))),
        leaving: new Set(taken.flatMap((entry) => entry.sias.filter((id) => graph.nodes.get(id)?.agent.orchestration?.conductor?.bot))),
      };
      if (carrying.current.ids.length === 0) return null;
      return new Map(
        taken.flatMap((entry) => {
          const reach = unionRect(entry.sessions.flatMap((id) => { const point = positions.get(id); return point ? [nodeRect(point, sizeOf(id))] : []; }));
          return reach ? [[entry.id, reach] as const] : [];
        }),
      );
    },
    move: (by) => setDrag(carriedBy(by)),
    framesAt: (by) => layoutDuring(carriedBy(by)).sketchFrames,
    drop: (by) => {
      const { ids, sias } = carrying.current;
      carrying.current = NOT_CARRYING;
      setDrag(null);
      if (!by || ids.length === 0) return null;
      const moved = new Map(
        ids.flatMap((id) => {
          const base = positions.get(id) ?? anchors.get(id);
          return base ? [[id, { x: Math.round(base.x + by.x), y: Math.round(base.y + by.y) }] as const] : [];
        }),
      );
      return { moved, sias };
    },
  };
  const nodeAt = (point: Point): string | null => [...shown].find(([id, at]) => within(point, nodeRect(at, sizeOf(id))))?.[0] ?? null;
  const sketchUi = useSketchTools({
    sketch,
    tool,
    zoom: view.zoom,
    // While joining, a press on a simulator starts a line from it.
    passive: spaceHeld || connecting,
    toWorld,
    frames: sketchFrames,
    onDone: () => setTool("select"),
    agents: agentContext,
    nodeAt,
    onConnect: props.onConnect,
    onPlaceAgent: props.onAgentSetup && ((box) => props.onAgentSetup?.({ kind: "new", box })),
    onJoin: props.onJoin,
    onPutDown: props.onDrawingsPutDown,
    cornerIn: (id) => {
      const corner = clusterRects.get(id) ?? projectRects.find((entry) => projectKey(entry.repo) === id)?.rect;
      const project = id.startsWith(projectKey(""));
      return corner ? { x: corner.x + (project ? PROJECT_PAD : CLUSTER_PAD), y: corner.y + (project ? PROJECT_HEAD : CLUSTER_HEAD) } : null;
    },
    carry: sectionCarry,
  });
  const drawnFrames = sketchUi.landing
    ? keepingCorners(
        frameRects({ graph: staying, positions: shown, anchorOf: shownAnchor, sizes, areas, projectFrames, headWidths, ...reachNow(sketchUi.landing) }),
        frameRects({ graph, positions, anchorOf: (id) => anchors.get(id) ?? { x: 0, y: 0 }, sizes, areas, projectFrames, headWidths, ...drawingReachOf(sketch.items) }),
        drag?.ids ?? new Set(),
      )
    : frames;
  const pickedRect = pickedFrame
    ? (drawnFrames.clusters.get(pickedFrame) ??
      areaRects.find((entry) => areaKey(entry.area.id) === pickedFrame)?.rect ??
      drawnFrames.projects.find((entry) => projectKey(entry.repo) === pickedFrame)?.rect ??
      null)
    : null;
  const setupTarget = props.agentSetup ?? null;
  /** The setup's agent: where it is drawn, what it starts from, and what 만들기 or 저장 does with the choices. */
  const setupOf = ((): { rect: Rect; initial: AgentDraft; running: boolean; submit: (draft: AgentDraft) => void } | null => {
    if (!setupTarget) return null;
    const placeAgent = (rect: Rect, draft: AgentDraft, held: { sessionId: string | null; cwd: string | null }) =>
      sketchUi.place({ kind: "agent", id: crypto.randomUUID(), color: "ink", ...rect, ...draft, prompt: "", ...held });
    if (setupTarget.kind === "new") {
      // From 새 세션 the agent starts in the worktree it was asked for, wherever its shape lands.
      const cwd = graph.clusters.find((cluster) => cluster.worktree.worktreeId === setupTarget.worktreeId)?.worktree.path ?? null;
      return { rect: setupTarget.box, initial: NEW_AGENT, running: false, submit: (draft) => placeAgent(setupTarget.box, draft, { sessionId: null, cwd }) };
    }
    if (setupTarget.kind === "edit") {
      const item = sketchUi.items.find((entry) => entry.id === setupTarget.itemId);
      if (item?.kind !== "agent") return null;
      const { shape, role, persona, model, effort } = item;
      return {
        rect: boundsOf(item),
        initial: { shape, role, persona, model, effort },
        running: item.sessionId !== null,
        submit: (draft) => sketchUi.patch(item.id, (current) => (current.kind === "agent" ? { ...current, ...draft } : current)),
      };
    }
    const node = graph.nodes.get(setupTarget.nodeId);
    const rect = rectOf(setupTarget.nodeId);
    if (!node || !rect) return null;
    // The shape takes the card's place and holds its session, so the card is drawn as the shape from now on.
    return { rect, initial: NEW_AGENT, running: true, submit: (draft) => placeAgent(rect, draft, { sessionId: node.id, cwd: node.agent.worktreePath }) };
  })();
  const setup = setupOf && { ...setupOf, spot: setupSpot(setupOf.rect, view, canvasWidth) };
  /** A session a canvas shape holds is drawn as that shape, so its lines end there. */
  const heldRects = new Map(sketchUi.items.flatMap((item): Array<[string, Rect]> => (item.kind === "agent" && item.sessionId ? [[item.sessionId, boundsOf(item)]] : [])));

  /** What an arrow drawn by hand can end at. */
  const drawnRects = new Map(sketchUi.items.flatMap((item): Array<[string, Rect]> => (item.kind === "arrow" || item.kind === "pen" || item.kind === "section" ? [] : [[item.id, boundsOf(item)]])));
  /** Drawings a line goes around, as it does around a session box; a plain shape can stand around other boxes, so it is no wall. */
  const drawnWalls = sketchUi.items.flatMap((item) => (item.kind === "agent" || item.kind === "simulator" || item.kind === "note" || item.kind === "secret" ? [boundsOf(item)] : []));
  const joinable = new Set(sketchUi.items.flatMap((item) => (item.kind === "agent" || item.kind === "simulator" ? [item.id] : [])));
  /** The box a line can start or end at under an element: a session's, an agent shape's or a simulator's. */
  const boxOf = (element: Element | null | undefined): string | null => {
    const drawnId = element?.closest("[data-sketch]")?.getAttribute("data-sketch");
    return element?.closest("[data-node]")?.getAttribute("data-node") ?? (drawnId && joinable.has(drawnId) ? drawnId : null);
  };

  const fit = () => {
    const box = svgRef.current?.getBoundingClientRect();
    const content = unionRect([
      ...[...shown].map(([id, point]) => nodeRect(point, sizeOf(id))),
      ...clusterRects.values(),
      ...projectRects.map((entry) => entry.rect),
      ...areaRects.map((entry) => entry.rect),
      ...portRects.values(),
      ...sketchUi.items.map(boundsOf),
    ]);
    if (!box || !content || box.width === 0) return;
    setView(fitView(content, { w: box.width, h: box.height }, { side: FIT_MARGIN, top: FIT_MARGIN, bottom: FIT_MARGIN }));
  };

  const zoomAround = (screenX: number, screenY: number, factor: number) => {
    forgetReturn();
    setView((current) => {
      const zoom = clampZoom(current.zoom * factor);
      const ratio = zoom / current.zoom;
      return {
        zoom,
        x: screenX - (screenX - current.x) * ratio,
        y: screenY - (screenY - current.y) * ratio,
      };
    });
  };

  const zoomFromCenter = (factor: number) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (box) zoomAround(box.width / 2, box.height / 2, factor);
  };

  // Fit once on first open when nothing was saved for this project.
  useEffect(() => {
    if (!viewport) fit();
  }, []);

  const sessionRect = (id: string): Rect | null =>
    rectOf(id) ??
    areaRects.find((entry) => entry.memberIds.includes(id))?.rect ??
    clusterRects.get(graph.clusters.find((cluster) => cluster.nodeIds.includes(id))?.id ?? "") ??
    null;

  const viewFor = (target: AimTarget, box: DOMRect): Viewport | null => {
    if (target.kind === "view") return target.view;
    const rect =
      target.kind === "session"
        ? sessionRect(target.id)
        : target.kind === "box"
          ? rectOf(target.id)
          : unionRect(projectRects.filter(({ repo }) => target.repos.includes(repo)).map((entry) => entry.rect));
    if (!rect) return null;
    const head = svgRef.current?.parentElement?.querySelector("[data-canvas-head]")?.getBoundingClientRect();
    const underHead = head ? head.bottom - box.top + HEAD_GAP : FIT_MARGIN;
    const inset = { side: FIT_MARGIN, top: Math.min(Math.max(FIT_MARGIN, underHead), box.height * MAX_HEAD_SHARE), bottom: FIT_MARGIN };
    const screen = { w: box.width, h: box.height };
    return target.kind === "session" ? centerView(rect, screen, inset, view.zoom) : fitView(rect, screen, inset);
  };

  const aim = props.aim ?? null;
  useEffect(() => {
    if (!aim) return;
    props.onAimed?.(view);
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const next = viewFor(aim.target, box);
    if (next) setView(next);
  }, [aim]);

  // Save the view a moment after it stops changing.
  useEffect(() => {
    if (
      viewport &&
      viewport.x === view.x &&
      viewport.y === view.y &&
      viewport.zoom === view.zoom
    )
      return;
    const timer = setTimeout(() => props.onViewportChange(view), 400);
    return () => clearTimeout(timer);
  }, [view]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setCanvasWidth(svg.getBoundingClientRect().width));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Wheel must be non-passive to keep the page from scrolling, which React's onWheel cannot do.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      // ⌘/pinch zooms the canvas wherever it is; a plain wheel scrolls the box under it first.
      if (!event.ctrlKey && !event.metaKey && keepsWheel(event.target, { x: event.deltaX, y: event.deltaY })) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const box = svg.getBoundingClientRect();
        zoomAround(
          event.clientX - box.left,
          event.clientY - box.top,
          Math.exp(-event.deltaY * 0.01),
        );
      } else {
        forgetReturn();
        setView((current) => ({
          ...current,
          x: current.x - event.deltaX,
          y: current.y - event.deltaY,
        }));
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const onDeleteKey = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      // ⌘/Ctrl+Backspace edits text elsewhere, and a held key must not open the modal over and over.
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (isTyping(event.target) || (event.target instanceof Element && event.target.closest("aside, [role=dialog]"))) return;
      // A picked memo or drawing is the sketch layer's to delete.
      if (sketchUi.selected.size > 0) return;
      const picked = graph.edges.find((edge) => edge.id === selectedEdgeId);
      if (picked && (picked.linkId || arrowIdOf(picked))) {
        event.preventDefault();
        props.onCutLine?.(picked);
        return;
      }
      const ids = [...selectedIds].filter((id) => graph.nodes.has(id));
      if (ids.length === 0 && !pickedFrame) return;
      event.preventDefault();
      props.onDelete?.({ ids, frame: ids.length > 0 ? null : pickedFrame });
    };
    window.addEventListener("keydown", onDeleteKey);
    return () => window.removeEventListener("keydown", onDeleteKey);
  });

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if (event.code === "Space") {
        event.preventDefault();
        setSpaceHeld(true);
      }
      const plain =
        !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
      const inPanel =
        event.target instanceof Element && event.target.closest("aside");
      const pointer = POINTER_TOOLS.find((entry) => entry.code === event.code);
      if (plain && !inPanel && pointer) setTool(pointer.tool);
      const drawTool = SKETCH_TOOLS.find((entry) => entry.code === event.code);
      if (plain && !inPanel && drawTool) setTool((current) => (current === drawTool.tool ? "select" : drawTool.tool));
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceHeld(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const lastClick = useRef<{ id: string; at: number } | null>(null);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const endHandle = event.button === 0 ? target?.closest("[data-end]") : null;
    const endEdge = endHandle
      ? graph.edges.find(
          (edge) => edge.id === endHandle.getAttribute("data-edge-id"),
        )
      : null;
    if (endHandle && endEdge) {
      gesture.current = {
        kind: "end",
        edge: endEdge,
        end: endHandle.getAttribute("data-end") === "from" ? "from" : "to",
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const corner = event.button === 0 && !spaceHeld && tool === "select" ? target?.closest("[data-resize]")?.getAttribute("data-resize") : null;
    const cornerBox = corner ? rectOf(corner) : null;
    const own = corner ? frames.origins.get(corner) : undefined;
    const cornerRect = cornerBox && own ? { ...own, w: cornerBox.x + cornerBox.w - own.x, h: cornerBox.y + cornerBox.h - own.y } : cornerBox;
    if (corner && cornerRect) {
      gesture.current = { kind: "resize", id: corner, start: toWorld(event.clientX, event.clientY), base: cornerRect, frame: !positions.has(corner), moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const startPan =
      event.button === 1 ||
      (event.button === 0 && (spaceHeld || (tool === "hand" && !connecting)));
    if (!startPan && (event.button !== 0 || target?.closest(INTERACTIVE)))
      return;
    const world = toWorld(event.clientX, event.clientY);
    const nodeId = connecting ? boxOf(target) : (target?.closest("[data-node]")?.getAttribute("data-node") ?? null);
    const handle = target?.closest("[data-drag]");
    // The empty inside of a worktree or project frame counts as that frame, not the canvas.
    const insideProject = target?.closest("[data-project]")?.getAttribute("data-project");
    const frame = target?.closest("[data-cluster]")?.getAttribute("data-cluster") ?? (insideProject !== null && insideProject !== undefined ? projectKey(insideProject) : undefined);
    if (startPan) {
      gesture.current = {
        kind: "pan",
        screen: { x: event.clientX, y: event.clientY },
        origin: view,
        moved: false,
        clickId: nodeId,
      };
      setPanning(true);
    } else if (nodeId && connecting) {
      gesture.current = { kind: "connect", from: nodeId };
      const rect = rectOf(nodeId);
      if (rect)
        setConnectLine({
          from: { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 },
          to: world,
        });
    } else if (nodeId) {
      const ids = selectedIds.has(nodeId)
        ? [...selectedIds].filter((id) => positions.has(id))
        : [nodeId];
      gesture.current = {
        kind: "move",
        ids,
        start: world,
        delta: { x: 0, y: 0 },
        moved: false,
        clickId: nodeId,
        additive: event.shiftKey,
      };
    } else if (handle) {
      const id = handle.getAttribute("data-id") ?? "";
      const dragKind = handle.getAttribute("data-drag");
      const clusterIdOf = dragKind === "area" ? areas.find((entry) => entry.area.id === id)?.clusterId : id;
      const ids = dragKind === "project" ? projectMembers(id) : clusterIdOf ? clusterMembers(clusterIdOf) : [];
      gesture.current = {
        kind: "move",
        ids,
        start: world,
        delta: { x: 0, y: 0 },
        moved: false,
        clickId: null,
        additive: false,
        frameId: dragKind === "project" ? projectKey(id) : dragKind === "area" ? areaKey(id) : id,
      };
    } else {
      gesture.current = {
        kind: "marquee",
        start: world,
        rect: null,
        additive: event.shiftKey,
        ...(frame ? { frameId: frame } : {}),
      };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const current = gesture.current;
    if (!current) return;
    if (current.kind === "pan") {
      const dx = event.clientX - current.screen.x;
      const dy = event.clientY - current.screen.y;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        current.moved = true;
        forgetReturn();
      }
      setView({
        ...current.origin,
        x: current.origin.x + dx,
        y: current.origin.y + dy,
      });
      return;
    }
    const world = toWorld(event.clientX, event.clientY);
    if (current.kind === "resize") {
      const min = current.frame ? MIN_FRAME : MIN_NODE;
      const dx = world.x - current.start.x;
      const dy = world.y - current.start.y;
      if (!current.moved && Math.hypot(dx, dy) * view.zoom <= DRAG_THRESHOLD) return;
      current.moved = true;
      const w = Math.round(Math.max(min.w, current.frame ? current.base.w + dx : Math.min(MAX_NODE.w, current.base.w + dx)));
      const h = Math.round(Math.max(min.h, current.frame ? current.base.h + dy : Math.min(MAX_NODE.h, current.base.h + dy)));
      setResizing({ id: current.id, rect: { ...current.base, w, h } });
    } else if (current.kind === "end") {
      setEndDrag({ edgeId: current.edge.id, end: current.end, point: world });
    } else if (current.kind === "move") {
      const dx = world.x - current.start.x;
      const dy = world.y - current.start.y;
      if (!current.moved && Math.hypot(dx, dy) * view.zoom <= DRAG_THRESHOLD)
        return;
      current.moved = true;
      current.delta = { x: dx, y: dy };
      setDrag({ ids: new Set(current.ids), dx, dy, ...(current.frameId ? { frames: [current.frameId] } : {}) });
    } else if (current.kind === "marquee") {
      current.rect = {
        x: Math.min(current.start.x, world.x),
        y: Math.min(current.start.y, world.y),
        w: Math.abs(world.x - current.start.x),
        h: Math.abs(world.y - current.start.y),
      };
      setMarquee(current.rect);
    } else {
      setConnectLine((line) => (line ? { ...line, to: world } : line));
    }
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const current = gesture.current;
    gesture.current = null;
    setPanning(false);
    if (!current) return;
    if (current.kind === "resize") {
      setResizing(null);
      if (current.moved && resizing?.id === current.id) {
        const { x, y, w, h } = resizing.rect;
        props.onResize(current.id, { w, h }, current.frame ? { x: Math.round(x), y: Math.round(y) } : undefined);
      } else if (!current.moved) {
        const last = lastClick.current;
        const id = `resize:${current.id}`;
        if (last && last.id === id && event.timeStamp - last.at <= DOUBLE_CLICK_MS) {
          lastClick.current = null;
          props.onResetSize(current.id);
        } else {
          lastClick.current = { id, at: event.timeStamp };
        }
      }
    } else if (current.kind === "pan") {
      if (!current.moved) {
        setPickedFrame(null);
        props.onSelect(current.clickId ? [current.clickId] : [], false);
      }
    } else if (current.kind === "move") {
      if (current.moved) {
        const pointer = toWorld(event.clientX, event.clientY);
        const delta = event.type === "pointerup" ? { x: pointer.x - current.start.x, y: pointer.y - current.start.y } : current.delta;
        const draggedCluster = current.clickId ? graph.clusters.find((cluster) => cluster.nodeIds.includes(current.clickId ?? "")) : undefined;
        const hitArea = areaRects.find(
          (entry) => entry.clusterId === draggedCluster?.id && intersects(entry.rect, { ...pointer, w: 0, h: 0 }),
        )?.area.id;
        // Several boxes landing outside every area are only being moved; only one box leaves its area that way.
        const dropArea = !current.clickId ? undefined : (hitArea ?? (current.ids.length > 1 ? undefined : null));
        if (current.frameId) regroupSections(current.frameId, { ids: new Set(current.ids), dx: delta.x, dy: delta.y, frames: [current.frameId] });
        props.onMove(
          new Map(
            current.ids.flatMap((id) => {
              const base = positions.get(id) ?? anchors.get(id);
              return base
                ? [
                    [
                      id,
                      {
                        x: Math.round(base.x + delta.x),
                        y: Math.round(base.y + delta.y),
                      },
                    ] as const,
                  ]
                : [];
            }),
          ),
          dropArea,
        );
      } else if (current.frameId) {
        setPickedFrame(current.frameId);
        props.onSelect([], false);
      } else if (current.clickId) {
        setPickedFrame(null);
        props.onSelect([current.clickId], current.additive);
        // Pointer capture retargets the browser's dblclick to the svg, so a second click is timed here.
        const last = lastClick.current;
        const now = event.timeStamp;
        if (last && last.id === current.clickId && now - last.at <= DOUBLE_CLICK_MS) {
          lastClick.current = null;
          props.onOpenNode?.(current.clickId);
        } else {
          lastClick.current = { id: current.clickId, at: now };
        }
      }
      setDrag(null);
    } else if (current.kind === "marquee") {
      const { rect } = current;
      if (rect) {
        props.onSelect(
          [...positions]
            .filter(([id, point]) => intersects(rect, nodeRect(point, sizeOf(id))))
            .map(([id]) => id),
          current.additive,
        );
      } else if (!current.additive) {
        setPickedFrame(current.frameId ?? null);
        props.onSelect([], false);
      }
      setMarquee(null);
    } else if (current.kind === "end") {
      setEndDrag(null);
      const hit = boxOf(document.elementFromPoint(event.clientX, event.clientY));
      const other =
        current.end === "from" ? current.edge.to : current.edge.from;
      const rect = hit ? rectOf(hit) : null;
      if (hit && rect && hit !== other)
        props.onMoveEnd(
          current.edge,
          current.end,
          hit,
          nearestSide(rect, toWorld(event.clientX, event.clientY)),
          toWorld(event.clientX, event.clientY),
        );
    } else {
      const hit = boxOf(document.elementFromPoint(event.clientX, event.clientY));
      if (hit && hit !== current.from)
        props.onConnect(
          current.from,
          hit,
          toWorld(event.clientX, event.clientY),
        );
      setConnectLine(null);
    }
  };

  // Older lines of a simulator are neither drawn nor given room.
  const kept = new Set([...graph.edges.map(arrowIdOf), ...screenLinesOf(sketchUi.items).map((line) => line.arrowId)]);
  const drawnById = new Map(sketchUi.items.map((item) => [item.id, item]));
  const { lanes, arrowCables } = layLines({
    edges: graph.edges,
    arrows: sketchUi.items.flatMap((item) => (item.kind === "arrow" && item.from && item.to && !kept.has(item.id) ? [{ id: item.id, from: item.from, to: item.to, tags: arrowTags(item, drawnById, nodeRectOf) }] : [])),
    rectOf,
    obstacles: [...[...shown].map(([id, point]) => nodeRect(point, sizeOf(id))), ...drawnFrames.clusters.values(), ...drawnFrames.projects.map((entry) => entry.rect), ...portRects.values(), ...drawnWalls],
    titles: [
      ...[...drawnFrames.clusters.values()].map((rect) => ({ ...rect, h: CLUSTER_HEAD })),
      ...drawnFrames.projects.filter(({ repo }) => repo !== "").map(({ rect }) => ({ ...rect, h: PROJECT_HEAD })),
    ],
    ends,
    endDrag,
    selectedId: selectedEdgeId,
    focusClusters: new Set(graph.clusters.filter((cluster) => cluster.nodeIds.some((id) => selectedIds.has(id))).map((cluster) => cluster.id)),
  });

  const onContextMenu = (event: React.MouseEvent<SVGSVGElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const node = target?.closest("[data-node]")?.getAttribute("data-node");
    const drawnId = target?.closest("[data-sketch]")?.getAttribute("data-sketch");
    const agentId = sketchUi.items.find((item) => item.id === drawnId && item.kind === "agent")?.id;
    const handle = target?.closest("[data-drag]");
    // The empty inside of a worktree frame counts as the worktree, not the canvas.
    const frame = target?.closest("[data-cluster]")?.getAttribute("data-cluster");
    const edge = target?.closest("[data-edge]")?.getAttribute("data-edge");
    // So does the empty inside of a project frame on the all-projects canvas.
    const project = target?.closest("[data-project]")?.getAttribute("data-project");
    const hit: MenuTarget = node
      ? { kind: "node", id: node }
      : agentId
        ? { kind: "agent", id: agentId }
        : edge
        ? { kind: "edge", id: edge }
        : handle
          ? {
              kind: DRAG_MENU_KIND[handle.getAttribute("data-drag") ?? ""] ?? "cluster",
              id: handle.getAttribute("data-id") ?? "",
            }
          : frame
            ? { kind: "cluster", id: frame }
            : project
              ? { kind: "project", id: project }
              : { kind: "canvas", id: "" };
    if (target?.closest("[role='menu']")) return;
    event.preventDefault();
    // A Ctrl+click (and some trackpad clicks) opens the menu inside a left press; its release must not click the canvas.
    gesture.current = null;
    setMarquee(null);
    setDrag(null);
    // The frame the menu is for shows as picked, so it is clear what the menu acts on.
    setPickedFrame(hit.kind === "cluster" ? hit.id : hit.kind === "area" ? areaKey(hit.id) : hit.kind === "project" ? projectKey(hit.id) : null);
    props.onContextMenu(hit, toWorld(event.clientX, event.clientY), { x: event.clientX, y: event.clientY });
  };

  const cursor = panning
    ? "cursor-grabbing"
    : spaceHeld || (tool === "hand" && !connecting)
      ? "cursor-grab"
      : connecting
        ? "cursor-crosshair"
        : "cursor-default";

  return (
    // A drag on the canvas never selects the page's text.
    <div data-sketch-picked={sketchUi.selected.size > 0 ? "" : undefined} className="relative h-full w-full overflow-hidden bg-canvas select-none">
      <svg
        ref={svgRef}
        className={`absolute inset-0 h-full w-full touch-none ${cursor}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={onContextMenu}
      >
        <defs>
          <pattern
            id="canvas-dots"
            width={24}
            height={24}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}
          >
            <circle cx={1} cy={1} r={1} className="fill-faint/60" />
          </pattern>
        </defs>
        <EdgeMarkers />
        <rect width="100%" height="100%" fill="url(#canvas-dots)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
          <SketchItems ui={sketchUi} agents={agentContext} nodeRectOf={nodeRectOf} layer="sections" />
          {/* Sessions outside every project (sias) stand on the canvas with no frame of their own. */}
          {drawnFrames.projects.filter(({ repo }) => repo !== "").map(({ repo, rect, clusters, conductorIds }) => (
            <g key={repo} className="group/box">
              <ProjectFrame
                repo={repo}
                rect={rect}
                agents={[...conductorIds, ...clusters.flatMap((cluster) => cluster.nodeIds)].flatMap((id) => graph.nodes.get(id)?.agent ?? [])}
                worktrees={clusters.length}
                onOpen={props.onOpenProject && repo ? () => props.onOpenProject?.(repo) : undefined}
                onMeasureHead={(width) => props.onMeasureHead(projectKey(repo), width)}
              />
              <ResizeCorner id={projectKey(repo)} rect={rect} label="프로젝트 크기 조절" />
            </g>
          ))}
          <SketchItems ui={sketchUi} agents={agentContext} nodeRectOf={nodeRectOf} layer="project-sections" />
          {graph.clusters.map((cluster) => {
            const rect = drawnFrames.clusters.get(cluster.id)!;
            return (
              <g key={cluster.id} className="group/box">
                <ClusterFrame
                  id={cluster.id}
                  rect={rect}
                  worktree={cluster.worktree}
                  steps={stepsOf(cluster.worktree)}
                  roundDoc={roundDocOf(cluster.worktree)}
                  sessions={cluster.nodeIds.filter((id) => graph.nodes.has(id)).length}
                  empty={cluster.nodeIds.length === 0}
                  onOpen={() => props.onOpenWorktree(cluster.worktree.worktreeId)}
                  onOpenDoc={props.onOpenDoc}
                  onMeasureHead={(width) => props.onMeasureHead(cluster.id, width)}
                />
                <ResizeCorner id={cluster.id} rect={rect} label="워크트리 크기 조절" />
              </g>
            );
          })}
          <SketchItems ui={sketchUi} agents={agentContext} nodeRectOf={nodeRectOf} layer="worktree-sections" />
          {areaRects.map(({ area, memberIds, rect }) => (
            <AreaFrame
              key={area.id}
              rect={rect}
              area={area}
              count={memberIds.length}
              renaming={renamingAreaId === area.id}
              onToggle={() => props.onToggleArea(area.id)}
              onRename={(name) => props.onRenameArea(area.id, name)}
            />
          ))}
          {pickedRect && pickedFrame && (
            <rect
              data-picked={pickedFrame}
              x={pickedRect.x - 3}
              y={pickedRect.y - 3}
              width={pickedRect.w + 6}
              height={pickedRect.h + 6}
              rx={16}
              strokeWidth={2 / view.zoom}
              className="pointer-events-none fill-none stroke-focus"
            />
          )}
          <SketchItems ui={sketchUi} agents={agentContext} nodeRectOf={nodeRectOf} layer="items" cables={arrowCables} />
          <GraphEdges lanes={lanes} selectedId={selectedEdgeId} onSelect={props.onSelectEdge} />
          <SeaRoutes ports={graph.ports} portRects={portRects} rectOf={rectOf} onOpen={props.onOpenElsewhere} />
          {[...graph.nodes.values()].map((node) => {
            const point = shown.get(node.id);
            if (!point) return null;
            const size = sizeOf(node.id);
            return (
              <g key={node.id} className="group/box">
                <foreignObject
                  x={point.x}
                  y={point.y}
                  width={size.w}
                  height={size.h}
                  data-node={node.id}
                  className="overflow-visible"
                >
                  <NodeBox
                    node={node}
                    now={now}
                    selected={selectedIds.has(node.id)}
                    workers={graph.conducted.get(node.id) ?? []}
                    roomy={size.h > NODE_SIZE.h}
                    extras={extrasOf?.(node)}
                  />
                </foreignObject>
                <ResizeCorner id={node.id} rect={nodeRect(point, size)} label="세션 상자 크기 조절" />
              </g>
            );
          })}
          {sia &&
            (() => {
              const point = shown.get(sia.id);
              if (!point) return null;
              const size = sizeOf(sia.id);
              return (
                <foreignObject x={point.x} y={point.y} width={size.w} height={size.h} data-node={sia.id} className="overflow-visible">
                  <SiaNode spot={sia} opened={siaChildren(sia, graph.nodes.values())} selected={selectedIds.has(sia.id)} />
                </foreignObject>
              );
            })()}
          {[...graph.reserved.values()].map((reserved) => {
            const point = shown.get(reserved.id);
            if (!point) return null;
            const size = sizeOf(reserved.id);
            return (
              <g key={reserved.id} className="group/box">
                <foreignObject
                  x={point.x}
                  y={point.y}
                  width={size.w}
                  height={size.h}
                  data-node={reserved.id}
                  className="overflow-visible"
                >
                  <ReservedBox reserved={reserved} selected={selectedIds.has(reserved.id)} />
                </foreignObject>
                <ResizeCorner id={reserved.id} rect={nodeRect(point, size)} label="예약 카드 크기 조절" />
              </g>
            );
          })}
          {props.onFocusBox &&
            graph.clusters.map(({ id, worktree }) => (
              <FocusTab key={id} label={`${worktree.name} 워크트리`} rect={drawnFrames.clusters.get(id)!} focused={props.focusedId === id} onPress={() => props.onFocusBox?.(id)} />
            ))}
          {props.onFocusBox &&
            drawnFrames.projects
              .filter(({ repo }) => repo !== "")
              .map(({ repo, rect }) => (
                <FocusTab key={repo} label={`${repo} 프로젝트`} rect={rect} zoom={view.zoom} focused={props.focusedId === projectKey(repo)} onPress={() => props.onFocusBox?.(projectKey(repo))} />
              ))}
          {connectLine && (
            <path
              d={`M ${connectLine.from.x} ${connectLine.from.y} L ${connectLine.to.x} ${connectLine.to.y}`}
              strokeWidth={2}
              strokeDasharray="4 4"
              className="pointer-events-none stroke-fg"
              markerEnd="url(#edge-arrow-delegate)"
            />
          )}
          {marquee && (
            <rect
              x={marquee.x}
              y={marquee.y}
              width={marquee.w}
              height={marquee.h}
              strokeWidth={1 / view.zoom}
              className="pointer-events-none fill-focus/10 stroke-focus"
            />
          )}
          {isSketchTool(tool) && <SketchCapture ui={sketchUi} />}
          {overlay?.(view.zoom)}
          {setup && agentContext && setupTarget && (
            <g transform={`translate(${setup.spot.x} ${setup.spot.y}) scale(${1 / view.zoom})`}>
              <foreignObject width={SETUP_WIDTH} height={420} className="overflow-visible">
                <AgentSetup
                  key={JSON.stringify(setupTarget)}
                  initial={setup.initial}
                  roles={agentContext.roles}
                  mode={setupTarget.kind === "new" ? "create" : "edit"}
                  running={setup.running}
                  {...(setupTarget.kind === "new" && setupTarget.worktreeId !== undefined && props.sessionStarts ? { starts: props.sessionStarts(setupTarget.worktreeId) } : {})}
                  onSubmit={(draft) => {
                    setup.submit(draft);
                    props.onAgentSetup?.(null);
                  }}
                  onCancel={() => props.onAgentSetup?.(null)}
                />
              </foreignObject>
            </g>
          )}
        </g>
      </svg>
      {children}
      <CanvasToolbar
        tool={tool}
        zoom={view.zoom}
        onTool={setTool}
        onZoomIn={() => zoomFromCenter(1.2)}
        onZoomOut={() => zoomFromCenter(1 / 1.2)}
        onFit={() => {
          forgetReturn();
          fit();
        }}
        sia={props.sia}
        view={props.viewMenu}
      />
    </div>
  );
}
