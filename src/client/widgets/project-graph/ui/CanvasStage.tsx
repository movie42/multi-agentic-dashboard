"use client";

import { useEffect, useRef, useState } from "react";
import type { WorktreeSummary } from "@/common/board/types";
import type { WorkflowStep } from "@/common/workflow/types";
import type { SessionArea } from "@/client/entities/session-area";
import { clampZoom, type Viewport } from "../model/canvasState";
import { projectKey, type GraphEdge, type GraphNode, type ProjectGraph } from "../model/graph";
import {
  clusterRect,
  areaKey,
  areaRect,
  type EdgeEnds,
  intersects,
  MAX_NODE,
  MIN_NODE,
  nearestSide,
  nodeRect,
  NODE_SIZE,
  nodeSize,
  portRects as placePorts,
  type Point,
  projectRect,
  type Rect,
  type Side,
  type Size,
  type Sizes,
  siaSize,
  EMPTY_PROJECT,
  unionRect,
} from "../model/layout";
import { EdgeMarkers, GraphEdges } from "./GraphEdges";
import { AreaFrame, ClusterFrame, ProjectFrame, ResizeCorner } from "./Frames";
import { NodeBox, type NodeExtras } from "./NodeBox";
import { SiaNode, siaChildren } from "./SiaNode";
import { ReservedBox } from "./ReservedBox";
import { SeaRoutes } from "./SeaRoutes";
import { isSketchTool, SKETCH_TOOLS, SketchCapture, type SketchFrames, SketchItems, type SketchTool, useSketchTools } from "./SketchLayer";
import type { Sketch } from "../model/useSketch";
import { boundsOf } from "@/common/sketch/ops";
import { keepsWheel } from "../model/wheel";

const DRAG_THRESHOLD = 3;
const FIT_MARGIN = 64;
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
    }
  | { kind: "marquee"; start: Point; rect: Rect | null; additive: boolean }
  | { kind: "connect"; from: string }
  | { kind: "resize"; id: string; start: Point; base: Rect; frame: boolean; moved: boolean }
  | { kind: "end"; edge: GraphEdge; end: LineEnd };

type LineEnd = "from" | "to";

/** `select` edits (drag boxes, drag empty space to select several); `hand` only moves the canvas; the rest draw. */
type PointerTool = "select" | "hand" | SketchTool;

/** Smallest a worktree frame can be resized to. */
const MIN_FRAME: Size = { w: 240, h: 120 };

export type MenuTarget = {
  kind: "node" | "cluster" | "area" | "project" | "edge" | "canvas";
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
}

interface CanvasStageProps {
  graph: ProjectGraph;
  positions: ReadonlyMap<string, Point>;
  anchors: ReadonlyMap<string, Point>;
  areas: CanvasArea[];
  /** The area whose name is being typed, right after it was made. */
  renamingAreaId: string | null;
  /** Boxes and frames a person resized. */
  sizes: Sizes;
  /** Draw a frame around each project's worktrees, for the canvas that shows every project. */
  projectFrames?: boolean;
  /** Chips and lines a box shows beyond the session itself. */
  extrasOf?: (node: GraphNode) => NodeExtras;
  selectedIds: ReadonlySet<string>;
  selectedEdgeId: string | null;
  ends: Record<string, EdgeEnds>;
  connecting: boolean;
  viewport: Viewport | null;
  /** Memos and drawings on this canvas. */
  sketch: Sketch;
  now: number;
  stepsOf: (worktree: WorktreeSummary) => WorkflowStep[] | null;
  roundDocOf: (worktree: WorktreeSummary) => string | null;
  /** World-coordinate extras drawn above the nodes (the ghost box, the line-kind picker); gets the zoom so a popover can stay readable. */
  overlay?: (zoom: number) => React.ReactNode;
  /** Screen-space extras over the canvas (legend). */
  children?: React.ReactNode;
  onSelect: (ids: string[], additive: boolean) => void;
  /** A box clicked twice in a row without moving. */
  onOpenNode?: (id: string) => void;
  onSelectEdge: (edge: GraphEdge) => void;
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
  /** A line end dropped on a box: the same box moves it to another side, another box reconnects it. */
  onMoveEnd: (
    edge: GraphEdge,
    end: LineEnd,
    nodeId: string,
    side: Side,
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

const TOOL_ICON =
  "h-4 w-4 fill-none stroke-current stroke-[1.6] [stroke-linecap:round] [stroke-linejoin:round]";

const TOOLS: ReadonlyArray<{
  tool: "select" | "hand";
  label: string;
  key: string;
  hint: string;
  icon: React.ReactNode;
}> = [
  {
    tool: "select",
    label: "편집",
    key: "V",
    hint: "상자를 옮기고, 빈 곳을 끌어 여러 개 골라요",
    icon: (
      <svg viewBox="0 0 16 16" className={TOOL_ICON} aria-hidden>
        <path d="M3.5 2.5l9 4.2-3.9 1.2-1.3 3.9z" />
      </svg>
    ),
  },
  {
    tool: "hand",
    label: "이동",
    key: "H",
    hint: "어디를 끌어도 캔버스가 움직여요",
    icon: (
      <svg viewBox="0 0 16 16" className={TOOL_ICON} aria-hidden>
        <path d="M5.5 8V3.8a1 1 0 0 1 2 0V7.5M7.5 7V3a1 1 0 0 1 2 0v4M9.5 7.2V4a1 1 0 0 1 2 0v5c0 2.8-1.8 4.5-4.2 4.5-1.6 0-2.6-.7-3.5-2L2.6 9.2a1 1 0 0 1 1.6-1.2L5.5 9.5" />
      </svg>
    ),
  },
];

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
  const [resizing, setResizing] = useState<{ id: string; rect: Rect } | null>(null);

  const sizes: Sizes = resizing ? { ...savedSizes, [resizing.id]: { w: resizing.rect.w, h: resizing.rect.h } } : savedSizes;
  const sia = graph.sia;
  const sizeOf = (id: string) => (sia && id === sia.id ? siaSize(sia.ghost) : nodeSize(sizes, id));
  const shown = new Map(
    [...positions].map(([id, point]) => [id, shifted(point, drag, id)]),
  );
  const shownAnchor = (id: string) =>
    resizing?.id === id ? { x: resizing.rect.x, y: resizing.rect.y } : shifted(anchors.get(id) ?? { x: 0, y: 0 }, drag, id);
  const areaRects = areas.map((entry) => ({ ...entry, rect: areaRect(entry.memberIds, shown, shownAnchor(areaKey(entry.area.id)), sizes) }));
  const clusterRects = new Map(
    graph.clusters.map((cluster) => [
      cluster.id,
      clusterRect(
        cluster.id,
        cluster.nodeIds,
        shown,
        shownAnchor(cluster.id),
        sizes,
        areaRects.filter((entry) => entry.clusterId === cluster.id).map((entry) => entry.rect),
      ),
    ]),
  );
  /** A cluster drag carries its area headers along, so an empty or folded one moves with the frame. */
  const areaKeysOf = (clusterId: string) => areas.filter((entry) => entry.clusterId === clusterId).map((entry) => areaKey(entry.area.id));
  const rectOf = (id: string): Rect | null => {
    const point = shown.get(id);
    return point ? nodeRect(point, sizeOf(id)) : (clusterRects.get(id) ?? null);
  };
  const portRects = placePorts(graph.ports, shown, sizes);
  const emptyIds: string[] = [];
  // A frame wraps its worktrees and, once projects are listed, the conductors that work in it; an empty one stays at its anchor.
  const projectRects = !projectFrames
    ? []
    : graph.projects.length > 0
      ? graph.projects.map((project) => {
          const clusters = graph.clusters.filter((cluster) => cluster.worktree.repo === project.repo);
          const inside = [
            ...clusters.flatMap((cluster) => clusterRects.get(cluster.id) ?? []),
            ...project.conductorIds.flatMap((id) => {
              const point = shown.get(id);
              return point ? [nodeRect(point, sizeOf(id))] : [];
            }),
          ];
          const rect = projectRect(inside) ?? { ...shownAnchor(projectKey(project.repo)), ...EMPTY_PROJECT };
          return { repo: project.repo, rect, clusters, conductorIds: project.conductorIds };
        })
      : [...new Set(graph.clusters.map((cluster) => cluster.worktree.repo))].flatMap((repo) => {
          const clusters = graph.clusters.filter((cluster) => cluster.worktree.repo === repo);
          const rect = projectRect(clusters.flatMap((cluster) => clusterRects.get(cluster.id) ?? []));
          return rect ? [{ repo, rect, clusters, conductorIds: emptyIds }] : [];
        });

  const toWorld = (clientX: number, clientY: number): Point => {
    const box = svgRef.current?.getBoundingClientRect();
    return {
      x: (clientX - (box?.left ?? 0) - view.x) / view.zoom,
      y: (clientY - (box?.top ?? 0) - view.y) / view.zoom,
    };
  };

  const within = (point: Point, rect: Rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
  const sketchFrames: SketchFrames = {
    origins: new Map([
      ...[...clusterRects].map(([id, rect]): [string, Point] => [id, { x: rect.x, y: rect.y }]),
      ...projectRects.map(({ repo, rect }): [string, Point] => [`project:${repo}`, { x: rect.x, y: rect.y }]),
    ]),
    frameAt: (point) =>
      [...clusterRects].find(([, rect]) => within(point, rect))?.[0] ??
      (() => {
        const project = projectRects.find(({ rect }) => within(point, rect));
        return project ? `project:${project.repo}` : undefined;
      })(),
  };
  const sketchUi = useSketchTools({ sketch, tool, zoom: view.zoom, passive: spaceHeld, toWorld, frames: sketchFrames, onDone: () => setTool("select") });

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
    const zoom = clampZoom(
      Math.min(
        1,
        (box.width - FIT_MARGIN * 2) / content.w,
        (box.height - FIT_MARGIN * 2) / content.h,
      ),
    );
    setView({
      zoom,
      x: (box.width - content.w * zoom) / 2 - content.x * zoom,
      y:
        Math.max(FIT_MARGIN, (box.height - content.h * zoom) / 2) -
        content.y * zoom,
    });
  };

  const zoomAround = (screenX: number, screenY: number, factor: number) =>
    setView((current) => {
      const zoom = clampZoom(current.zoom * factor);
      const ratio = zoom / current.zoom;
      return {
        zoom,
        x: screenX - (screenX - current.x) * ratio,
        y: screenY - (screenY - current.y) * ratio,
      };
    });

  const zoomFromCenter = (factor: number) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (box) zoomAround(box.width / 2, box.height / 2, factor);
  };

  // Fit once on first open when nothing was saved for this project.
  useEffect(() => {
    if (!viewport) fit();
  }, []);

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

  // Wheel must be non-passive to keep the page from scrolling, which React's onWheel cannot do.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      if (keepsWheel(event.target)) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const box = svg.getBoundingClientRect();
        zoomAround(
          event.clientX - box.left,
          event.clientY - box.top,
          Math.exp(-event.deltaY * 0.01),
        );
      } else {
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
      if (plain && !inPanel && event.code === "KeyV") setTool("select");
      if (plain && !inPanel && event.code === "KeyH") setTool("hand");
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
    const cornerRect = corner ? rectOf(corner) : null;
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
    const nodeId =
      target?.closest("[data-node]")?.getAttribute("data-node") ?? null;
    const handle = target?.closest("[data-drag]");
    // The empty inside of a worktree frame counts as the worktree, not the canvas.
    const frame = target?.closest("[data-cluster]")?.getAttribute("data-cluster");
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
      const ids =
        dragKind === "project"
          ? [
              projectKey(id),
              ...(graph.projects.find((project) => project.repo === id)?.conductorIds.filter((member) => positions.has(member)) ?? []),
              ...graph.clusters
                .filter((cluster) => cluster.worktree.repo === id)
                .flatMap((cluster) => [cluster.id, ...areaKeysOf(cluster.id), ...cluster.nodeIds.filter((member) => positions.has(member))]),
            ]
          : clusterIdOf
            ? [clusterIdOf, ...areaKeysOf(clusterIdOf), ...(graph.clusters.find((cluster) => cluster.id === clusterIdOf)?.nodeIds ?? [])]
            : [];
      gesture.current = {
        kind: "move",
        ids,
        start: world,
        delta: { x: 0, y: 0 },
        moved: false,
        clickId: null,
        additive: false,
      };
    } else {
      gesture.current = {
        kind: "marquee",
        start: world,
        rect: null,
        additive: event.shiftKey,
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
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) current.moved = true;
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
      setDrag({ ids: new Set(current.ids), dx, dy });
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
      if (!current.moved)
        props.onSelect(current.clickId ? [current.clickId] : [], false);
    } else if (current.kind === "move") {
      if (current.moved) {
        const { delta } = current;
        const pointer = toWorld(event.clientX, event.clientY);
        const draggedCluster = current.clickId ? graph.clusters.find((cluster) => cluster.nodeIds.includes(current.clickId ?? "")) : undefined;
        const hitArea = areaRects.find(
          (entry) => entry.clusterId === draggedCluster?.id && intersects(entry.rect, { ...pointer, w: 0, h: 0 }),
        )?.area.id;
        // Several boxes landing outside every area are only being moved; only one box leaves its area that way.
        const dropArea = !current.clickId ? undefined : (hitArea ?? (current.ids.length > 1 ? undefined : null));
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
      } else if (current.clickId) {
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
        props.onSelect([], false);
      }
      setMarquee(null);
    } else if (current.kind === "end") {
      setEndDrag(null);
      const hit = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest("[data-node]")
        ?.getAttribute("data-node");
      const other =
        current.end === "from" ? current.edge.to : current.edge.from;
      const rect = hit ? rectOf(hit) : null;
      if (hit && rect && hit !== other)
        props.onMoveEnd(
          current.edge,
          current.end,
          hit,
          nearestSide(rect, toWorld(event.clientX, event.clientY)),
        );
    } else {
      const hit = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest("[data-node]")
        ?.getAttribute("data-node");
      if (hit && hit !== current.from)
        props.onConnect(
          current.from,
          hit,
          toWorld(event.clientX, event.clientY),
        );
      setConnectLine(null);
    }
  };

  const onContextMenu = (event: React.MouseEvent<SVGSVGElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const node = target?.closest("[data-node]")?.getAttribute("data-node");
    const handle = target?.closest("[data-drag]");
    // The empty inside of a worktree frame counts as the worktree, not the canvas.
    const frame = target?.closest("[data-cluster]")?.getAttribute("data-cluster");
    const edge = target?.closest("[data-edge]")?.getAttribute("data-edge");
    // So does the empty inside of a project frame on the all-projects canvas.
    const project = target?.closest("[data-project]")?.getAttribute("data-project");
    const hit: MenuTarget = node
      ? { kind: "node", id: node }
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
    <div className="relative h-full w-full overflow-hidden bg-canvas">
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
          {projectRects.map(({ repo, rect, clusters, conductorIds }) => (
            <ProjectFrame
              key={repo}
              repo={repo}
              rect={rect}
              agents={[...conductorIds, ...clusters.flatMap((cluster) => cluster.nodeIds)].flatMap((id) => graph.nodes.get(id)?.agent ?? [])}
              worktrees={clusters.length}
              onOpen={props.onOpenProject && repo ? () => props.onOpenProject?.(repo) : undefined}
            />
          ))}
          {graph.clusters.map((cluster) => {
            const rect = clusterRects.get(cluster.id)!;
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
                />
                <ResizeCorner id={cluster.id} rect={rect} label="워크트리 크기 조절" />
              </g>
            );
          })}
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
          <SketchItems ui={sketchUi} />
          <GraphEdges
            edges={graph.edges}
            rectOf={rectOf}
            ends={ends}
            endDrag={endDrag}
            selectedId={selectedEdgeId}
            focusClusters={
              new Set(
                graph.clusters
                  .filter((cluster) =>
                    cluster.nodeIds.some((id) => selectedIds.has(id)),
                  )
                  .map((cluster) => cluster.id),
              )
            }
            onSelect={props.onSelectEdge}
          />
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
        </g>
      </svg>
      {children}
      <div className="absolute right-4 bottom-4 flex flex-col items-end gap-2">
        <div
          role="radiogroup"
          aria-label="마우스 도구"
          className="flex flex-col overflow-hidden rounded-[10px] bg-bg text-[13px] shadow-[inset_0_0_0_1px_var(--hair)]"
        >
          {TOOLS.map((option) => (
            <button
              key={option.tool}
              type="button"
              role="radio"
              aria-checked={tool === option.tool}
              aria-label={option.label}
              title={`${option.label} (${option.key}) · ${option.hint}`}
              onClick={() => setTool(option.tool)}
              className="px-2.5 py-2 text-muted hover:bg-tint aria-checked:bg-fg aria-checked:text-bg"
            >
              {option.icon}
            </button>
          ))}
          <span aria-hidden className="mx-2 h-px bg-hair" />
          {SKETCH_TOOLS.map((option) => (
            <button
              key={option.tool}
              type="button"
              role="radio"
              aria-checked={tool === option.tool}
              aria-label={option.label}
              title={`${option.label} (${option.key}) · ${option.hint}`}
              onClick={() => setTool((current) => (current === option.tool ? "select" : option.tool))}
              className="px-2.5 py-2 text-muted hover:bg-tint aria-checked:bg-fg aria-checked:text-bg"
            >
              <svg viewBox="0 0 16 16" className={TOOL_ICON} aria-hidden>
                {option.icon}
              </svg>
            </button>
          ))}
        </div>
        <div className="flex flex-col overflow-hidden rounded-[10px] bg-bg text-[13px] shadow-[inset_0_0_0_1px_var(--hair)]">
          <button
            type="button"
            onClick={() => zoomFromCenter(1.2)}
            title="확대 (⌘ + 휠)"
            className="px-3 py-2 hover:bg-tint"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => zoomFromCenter(1 / 1.2)}
            title="축소"
            className="px-3 py-2 hover:bg-tint"
          >
            −
          </button>
          <button
            type="button"
            onClick={fit}
            title="전체가 보이게 맞추기"
            className="px-2 py-2 text-[11px] font-semibold hover:bg-tint"
          >
            {Math.round(view.zoom * 100)}%
          </button>
        </div>
      </div>
    </div>
  );
}
