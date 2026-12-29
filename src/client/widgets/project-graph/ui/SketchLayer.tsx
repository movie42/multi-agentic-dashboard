"use client";

import { useEffect, useRef, useState } from "react";
import { clusterId, projectKey } from "../model/graph";
import { boundsOf, capPoints, dragBox, moveItems, penPath, resizeItem, simplify } from "@/common/sketch/ops";
import { type CommitOptions, commitTree, homeFrameOf, resolveTree, sectionHolds, type TreeFrames } from "@/common/sketch/tree";
import { SKETCH_ITEM_LIMIT, SKETCH_POINT_LIMIT, SKETCH_TEXT_LIMIT } from "@/common/sketch/schema";
import { screenLineOf, screenLinesOf } from "@/common/sketch/screenComments";
import { textSegments } from "@/common/sketch/links";
import { fillEditable, linkPastedSelection, readEditable } from "./linkEditing";
import { SKETCH_COLORS, SKETCH_LABEL_LIMIT, secretKeySchema } from "@/common/sketch/schema";
import type { SketchAgent, SketchArrow, SketchColor, SketchItem, SketchPoint, SketchRect, SketchSecret } from "@/common/sketch/types";
import { arrowEnds, flowLinesOf, outlineOf, targetAt, type AttachRect } from "@/common/sketch/wiring";
import type { SecretsResponse } from "@/common/canvas/api";
import { readJson } from "@/client/shared/api/json";
import type { Cable } from "../model/cables";
import type { Sketch } from "../model/useSketch";
import { AgentShape, type CanvasAgentContext } from "./AgentShape";
import { SimulatorItem } from "./SimulatorItem";

/** The drawing tools; 편집 (select) also picks, moves and edits what was drawn. */
export type SketchTool = "agent" | "note" | "secret" | "text" | "rect" | "ellipse" | "arrow" | "pen" | "section" | "simulator";

export const SKETCH_TOOLS: ReadonlyArray<{ tool: SketchTool; label: string; key: string; code: string; hint: string; icon: React.ReactNode }> = [
  {
    tool: "agent",
    label: "에이전트",
    key: "E",
    code: "KeyE",
    hint: "누른 자리에서 모양 · 역할 · 모델을 차례로 정하면 에이전트가 생겨요. 맡길 일을 쓰고 Enter로 시작해요",
    icon: <path d="M8 2.5l1.4 3.1 3.1 1.4-3.1 1.4L8 11.5 6.6 8.4 3.5 7l3.1-1.4z M12 11l.6 1.4 1.4.6-1.4.6L12 15l-.6-1.4L10 13l1.4-.6z" />,
  },
  {
    tool: "note",
    label: "메모",
    key: "S",
    code: "KeyS",
    hint: "누른 자리에 포스트잇을 붙여요",
    icon: <path d="M3 3h10v6.5L9.5 13H3z M9.5 13V9.5H13" />,
  },
  {
    tool: "secret",
    label: "비밀 값",
    key: "K",
    code: "KeyK",
    hint: "KEY=VALUE를 키체인에 넣고, 이은 에이전트에 환경 변수로 줘요",
    icon: <path d="M4.5 7.5V5.5a3.5 3.5 0 0 1 7 0v2 M3.5 7.5h9v6h-9z M8 10v1.5" />,
  },
  { tool: "text", label: "글", key: "T", code: "KeyT", hint: "누른 자리에 글을 써요", icon: <path d="M3.5 4V3h9v1 M8 3v10 M6 13h4" /> },
  { tool: "rect", label: "사각형", key: "B", code: "KeyB", hint: "끌어서 사각형을 그려요", icon: <rect x={3} y={4} width={10} height={8} rx={1} /> },
  { tool: "ellipse", label: "원", key: "O", code: "KeyO", hint: "끌어서 원을 그려요", icon: <ellipse cx={8} cy={8} rx={5.5} ry={4.5} /> },
  { tool: "arrow", label: "화살표", key: "A", code: "KeyA", hint: "끌어서 화살표를 그려요", icon: <path d="M3 13L13 3 M7.5 3H13v5.5" /> },
  { tool: "pen", label: "펜", key: "P", code: "KeyP", hint: "끌어서 손으로 그려요", icon: <path d="M3 13c1.5-3 3-4.5 4.5-3s2 1 3.5-1.5S12.5 4 13 3" /> },
  {
    tool: "section",
    label: "섹션",
    key: "F",
    code: "KeyF",
    hint: "끌어서 섹션을 그려요. 섹션 안 메모와 비밀 값은 섹션 안 에이전트 모두에게 가요",
    icon: <path d="M2.5 5.5h11v8h-11z M2.5 3.5h5" />,
  },
  {
    tool: "simulator",
    label: "시뮬레이터",
    key: "M",
    code: "KeyM",
    hint: "누른 자리에 iOS 시뮬레이터나 안드로이드 에뮬레이터 화면을 띄워요",
    icon: <path d="M5 2h6a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M7 12h2" />,
  },
];

export const isSketchTool = (tool: string): tool is SketchTool => SKETCH_TOOLS.some((entry) => entry.tool === tool);

const COLOR_NAME: Record<SketchColor, string> = {
  ink: "검정",
  yellow: "노랑",
  orange: "주황",
  red: "빨강",
  green: "초록",
  teal: "청록",
  blue: "파랑",
  violet: "보라",
  gray: "회색",
};
const STROKE: Record<SketchColor, string> = {
  ink: "stroke-fg",
  yellow: "stroke-swatch-yellow",
  orange: "stroke-swatch-orange",
  red: "stroke-swatch-red",
  green: "stroke-swatch-green",
  teal: "stroke-swatch-teal",
  blue: "stroke-swatch-blue",
  violet: "stroke-swatch-violet",
  gray: "stroke-swatch-gray",
};
const FILL: Record<SketchColor, string> = {
  ink: "fill-fg",
  yellow: "fill-swatch-yellow",
  orange: "fill-swatch-orange",
  red: "fill-swatch-red",
  green: "fill-swatch-green",
  teal: "fill-swatch-teal",
  blue: "fill-swatch-blue",
  violet: "fill-swatch-violet",
  gray: "fill-swatch-gray",
};
const NOTE_FILL: Record<SketchColor, string> = {
  ink: "fill-tint-2",
  yellow: "fill-swatch-yellow/25",
  orange: "fill-swatch-orange/25",
  red: "fill-swatch-red/25",
  green: "fill-swatch-green/25",
  teal: "fill-swatch-teal/25",
  blue: "fill-swatch-blue/25",
  violet: "fill-swatch-violet/25",
  gray: "fill-swatch-gray/25",
};
const INK: Record<SketchColor, string> = {
  ink: "text-fg",
  yellow: "text-swatch-yellow",
  orange: "text-swatch-orange",
  red: "text-swatch-red",
  green: "text-swatch-green",
  teal: "text-swatch-teal",
  blue: "text-swatch-blue",
  violet: "text-swatch-violet",
  gray: "text-swatch-gray",
};
const SWATCH: Record<SketchColor, string> = {
  ink: "bg-fg",
  yellow: "bg-swatch-yellow",
  orange: "bg-swatch-orange",
  red: "bg-swatch-red",
  green: "bg-swatch-green",
  teal: "bg-swatch-teal",
  blue: "bg-swatch-blue",
  violet: "bg-swatch-violet",
  gray: "bg-swatch-gray",
};

/** A new agent's box when it is placed with a click rather than dragged. */
export const AGENT_SIZE = { w: 220, h: 140 };

const DEFAULT_SIZE: Record<Exclude<SketchTool, "arrow" | "pen">, { w: number; h: number }> = {
  agent: AGENT_SIZE,
  secret: { w: 220, h: 130 },
  section: { w: 520, h: 360 },
  simulator: { w: 320, h: 720 },
  note: { w: 200, h: 160 },
  text: { w: 240, h: 40 },
  rect: { w: 160, h: 100 },
  ellipse: { w: 160, h: 100 },
};
const DRAG_THRESHOLD = 3;
const STROKE_WIDTH = 2.5;
const PALETTE_H = 34;

type PenPoint = [number, number];

type Gesture =
  | { kind: "draw"; tool: SketchTool; start: SketchPoint; end: SketchPoint; points: PenPoint[]; moved: boolean }
  /** `open` is the agent a plain click on it opens in the session panel. */
  | { kind: "move"; ids: Set<string>; start: SketchPoint; by: SketchPoint; moved: boolean; open: SketchAgent | null; carrying: boolean; rooted: ReadonlySet<string>; walls: Wall[] }
  /** `offset` is from the pointer to the real corner, so the corner does not jump to where it was grabbed. */
  | { kind: "resize"; id: string; corner: SketchPoint; offset: SketchPoint }
  /** One end of an arrow being moved; it attaches to what it is dropped on. */
  | { kind: "end"; id: string; which: ArrowEnd; at: SketchPoint };

interface Wall {
  box: SketchRect;
  home: SketchRect;
  corner: SketchPoint;
  holding: boolean;
  entering: boolean;
}

const around = (a: SketchRect, b: SketchRect): SketchRect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

function stopAtWalls(by: SketchPoint, walls: readonly Wall[]): SketchPoint {
  return walls.reduce((moved, { box, home, corner, holding, entering }) => {
    const middle = { x: box.x + by.x + box.w / 2, y: box.y + by.y + box.h / 2 };
    const inside = middle.x >= home.x && middle.x <= home.x + home.w && middle.y >= home.y && middle.y <= home.y + home.h;
    if (!holding && !inside) return moved;
    const least = { x: corner.x - box.x, y: corner.y - box.y };
    return entering ? { x: Math.max(moved.x, least.x), y: Math.max(moved.y, least.y) } : { x: Math.max(moved.x, Math.min(least.x, 0)), y: Math.max(moved.y, Math.min(least.y, 0)) };
  }, by);
}

type ArrowEnd = "from" | "to";

/** The arrow with one end loose at `at`, or attached to `target`. */
function withEnd(arrow: SketchArrow, which: ArrowEnd, at: SketchPoint, target: string | null): SketchArrow {
  const { from, to, ...rest } = arrow;
  const kept = which === "from" ? (to === undefined ? {} : { to }) : from === undefined ? {} : { from };
  const moved = target === null ? {} : { [which]: target };
  const point = which === "from" ? { x1: at.x, y1: at.y } : { x2: at.x, y2: at.y };
  return { ...rest, ...point, ...kept, ...moved };
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

function capture(element: Element, pointerId: number) {
  if (typeof element.setPointerCapture === "function") element.setPointerCapture(pointerId);
}

/** What the drawing tool makes from a press at `start` released at `end`; a click without a drag gets a default size. */
function drawn(gesture: Extract<Gesture, { kind: "draw" }>, id: string): SketchItem {
  const { tool, start, end, moved } = gesture;
  if (tool === "pen") return { kind: "pen", id, color: "ink", points: gesture.points };
  if (tool === "arrow") {
    const to = moved ? end : { x: start.x + 120, y: start.y };
    return { kind: "arrow", id, color: "ink", x1: start.x, y1: start.y, x2: to.x, y2: to.y };
  }
  const box = moved ? dragBox(start, end) : { ...start, ...DEFAULT_SIZE[tool] };
  const size = { w: Math.max(box.w, 16), h: Math.max(box.h, 16) };
  if (tool === "note") return { kind: "note", id, color: "yellow", text: "", x: box.x, y: box.y, ...size };
  if (tool === "text") return { kind: "text", id, color: "ink", text: "", x: box.x, y: box.y, ...size };
  if (tool === "agent")
    return { kind: "agent", id, color: "ink", x: box.x, y: box.y, ...size, shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: null, cwd: null };
  if (tool === "secret") return { kind: "secret", id, color: "gray", keys: [], x: box.x, y: box.y, ...size };
  if (tool === "simulator") return { kind: "simulator", id, color: "ink", device: null, x: box.x, y: box.y, ...size };
  if (tool === "section") return { kind: "section", id, color: "gray", title: "섹션", x: box.x, y: box.y, ...size };
  return { kind: tool, id, color: "ink", x: box.x, y: box.y, ...size };
}

interface SketchToolsOptions {
  sketch: Sketch;
  tool: SketchTool | "select" | "hand";
  zoom: number;
  /** True while the canvas is being panned (space held): presses go to the canvas. */
  passive: boolean;
  toWorld: (clientX: number, clientY: number) => SketchPoint;
  /** A shape was placed; the canvas goes back to the pointer like FigJam. */
  onDone: () => void;
  /** The worktree and project frames an item can sit in; without them every item is free. */
  frames?: TreeFrames;
  newId?: () => string;
  /** Agents on the canvas: a memo newly pointed at a running one is sent to it once. */
  agents?: CanvasAgentContext;
  /** The session box under a point: an arrow end attaches to it, and an arrow between two of them joins them, as 잇기 did. */
  nodeAt?: (point: SketchPoint) => string | null;
  onConnect?: (from: string, to: string, at: SketchPoint) => void;
  /** The agent tool's press: the box a new agent would take, before its setup places it. */
  onPlaceAgent?: (box: SketchRect) => void;
  /** Joins two boxes with a line that does something, as the canvas joins any two; false when an arrow between them is only a drawing or feeds a memo in. */
  onJoin?: (from: string, to: string, arrowId: string, at: SketchPoint) => boolean;
  onPutDown?: (put: PutDown) => void;
  cornerIn?: (frame: string) => SketchPoint | null;
  /** What a dragged section carries besides drawings: the canvas's frames and boxes inside it. */
  carry?: SectionCarry;
}

export interface PutDown {
  ids: ReadonlySet<string>;
  frames: string[];
  by: "drag" | "draw" | "resize";
  carried: Carried | null;
}

export interface Carried {
  moved: ReadonlyMap<string, SketchPoint>;
  sias: ReadonlyMap<string, string>;
}

export interface CarriedSection {
  id: string;
  boxes: SketchRect[];
  holds: readonly string[];
  home: string | undefined;
}

export interface SectionCarry {
  /** Takes hold of what the dragged sections hold; gives, by section, the reach of the sessions in it, or null with nothing to carry. */
  start: (sections: readonly CarriedSection[]) => ReadonlyMap<string, SketchRect> | null;
  move: (by: SketchPoint) => void;
  framesAt: (by: SketchPoint) => TreeFrames;
  /** Null when the press ended without a drag. */
  drop: (by: SketchPoint | null) => Carried | null;
}

/** The words a memo gives an agent it points at. */
const wordsOf = (item: SketchItem | undefined): string | null => (item && (item.kind === "note" || item.kind === "text") && item.text.trim() ? item.text.trim() : null);

/** Takes a secret memo's values out of the keychain when the memo goes. */
function forgetSecrets(item: SketchSecret) {
  item.keys.forEach((key) => {
    fetch("/api/secrets", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ item: item.id, key }) }).catch((error: unknown) =>
      console.warn("[sketch] secret delete failed", key, error),
    );
  });
}

function framesOfItems(items: readonly SketchItem[], ids: ReadonlySet<string>): string[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const frameOf = (item: SketchItem, depth = 0): string[] => {
    if (sectionHolds(item).length > 0) return [...sectionHolds(item)];
    const host = item.parent && byId.get(item.parent.id);
    if (host) return depth > items.length ? [] : frameOf(host, depth + 1);
    return item.parent ? [item.parent.id] : [];
  };
  return [...new Set(items.filter((item) => ids.has(item.id)).flatMap((item) => frameOf(item)))];
}

/** The shape being drawn: it has no place in the tree yet, so it shows over every frame until it is put down. */
const DRAFT_ID = "draft";

const NOTHING: ReadonlySet<string> = new Set();
const NO_FRAMES: TreeFrames = { frames: [], origins: new Map() };

export type SketchUi = ReturnType<typeof useSketchTools>;

/**
 * Memos and drawings on the canvas, FigJam style. An item dropped with its center inside a worktree
 * (or project) frame belongs to it and moves when the frame moves; dropped outside, it is free.
 * Presses on items are kept from the canvas, so a memo drags without moving the view.
 */
export function useSketchTools({ sketch, tool, zoom, passive, toWorld, onDone, frames = NO_FRAMES, newId = () => crypto.randomUUID(), agents, nodeAt, onConnect, onPlaceAgent, onJoin, onPutDown, cornerIn, carry }: SketchToolsOptions) {
  const gesture = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<Gesture | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [typingIn, setEditingId] = useState<string | null>(null);
  /** The picked items the color bar was opened for with a right-click; picking anything else closes it. */
  const [paletteFor, setPaletteFor] = useState<string | null>(null);

  const items = resolveTree(sketch.items, frames);
  // An agent has no task box: its task is typed in the session panel, so it is never being edited.
  const editingId = typingIn !== null && items.some((item) => item.id === typingIn && item.kind !== "agent") ? typingIn : null;
  /** What an arrow end dropped at `point` attaches to: a drawn item, else a session box. */
  const attachAt = (point: SketchPoint): string | null => targetAt(point, items, []) ?? nodeAt?.(point) ?? null;
  /** Edits shown items; the `touched` ones were put down by a person and find their place in the tree again. */
  const edit = (change: (current: SketchItem[]) => SketchItem[], touched: ReadonlySet<string> = new Set(), options: CommitOptions = {}, landed?: { frames: TreeFrames; carried: Carried | null }) => {
    const at = landed?.frames ?? frames;
    const put: { frames: string[] | null } = { frames: null };
    sketch.change((stored) => {
      const shownNow = resolveTree(stored, at);
      const next = change(shownNow);
      if (next === shownNow) return stored;
      const committed = commitTree(stored, next, touched, at, options);
      if (touched.size > 0) put.frames = framesOfItems(committed, touched);
      return committed;
    });
    if (put.frames) onPutDown?.({ ids: touched, frames: put.frames, by: options.taking ? "drag" : options.startAt ? "draw" : "resize", carried: landed?.carried ?? null });
  };
  const live = new Set(items.map((item) => item.id));
  const picked = new Set([...selected].filter((id) => live.has(id)));
  const keyOf = (ids: ReadonlySet<string>) => [...ids].sort().join("\n");
  const paletteOpen = picked.size > 0 && paletteFor === keyOf(picked);

  const onItemMenu = (id: string, event: React.MouseEvent<SVGElement>) => {
    if (passive) return;
    event.preventDefault();
    event.stopPropagation();
    const next = picked.has(id) ? picked : new Set([id]);
    setSelected(next);
    setPaletteFor(keyOf(next));
  };

  const update = (next: Gesture) => {
    gesture.current = next;
    setPreview({ ...next });
  };
  const finish = () => {
    gesture.current = null;
    setPreview(null);
  };

  const shown: SketchItem[] = (() => {
    if (preview?.kind === "move" && preview.moved) return moveItems(items, preview.ids, preview.by);
    if (preview?.kind === "resize") return items.map((item) => (item.id === preview.id ? resizeItem(item, preview.corner) : item));
    if (preview?.kind === "end") return items.map((item) => (item.id === preview.id && item.kind === "arrow" ? withEnd(item, preview.which, preview.at, null) : item));
    if (preview?.kind === "draw" && (preview.moved || preview.tool === "pen")) return [...items, drawn(preview, DRAFT_ID)];
    return items;
  })();

  const landing: SketchItem[] | null = (() => {
    if (preview?.kind === "move" && preview.moved) return commitTree(sketch.items, shown, preview.ids, frames, { taking: NOTHING, rooted: preview.rooted });
    if (preview?.kind === "resize") return commitTree(sketch.items, shown, new Set([preview.id]), frames, { keep: new Set([preview.id]) });
    return null;
  })();

  const remove = (ids: ReadonlySet<string>) => {
    if (ids.size === 0) return;
    items.forEach((item) => {
      if (item.kind === "secret" && ids.has(item.id)) forgetSecrets(item);
    });
    // A simulator's lines, and those between agents, mean nothing without the box they join.
    const screens = new Set(items.flatMap((item) => (item.kind === "simulator" && ids.has(item.id) ? [item.id] : [])));
    const gone = new Set([
      ...ids,
      ...items.flatMap((item) => (item.kind === "arrow" && [item.from, item.to].some((end) => end !== undefined && screens.has(end)) ? [item.id] : [])),
      ...flowLinesOf(items).flatMap(({ arrow, from, to }) => (ids.has(from.id) || ids.has(to.id) ? [arrow.id] : [])),
    ]);
    // What sat in a deleted section stays where it is shown and goes to whatever holds it there.
    const orphans = new Set(items.filter((item) => !gone.has(item.id) && item.parent && ids.has(item.parent.id)).map((item) => item.id));
    edit((current) => current.filter((item) => !gone.has(item.id)), orphans);
    setSelected(new Set());
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if (event.target instanceof Element && event.target.closest("aside")) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) sketch.redo();
        else sketch.undo();
      } else if ((event.key === "Delete" || event.key === "Backspace") && picked.size > 0) {
        event.preventDefault();
        remove(picked);
      } else if (event.key === "Escape") {
        setSelected(new Set());
      }
    };
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-sketch], [data-sketch-ui]")) return;
      setSelected((current) => (current.size === 0 ? current : new Set()));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  });

  const onCaptureDown = (event: React.PointerEvent<SVGElement>) => {
    if (passive || event.button !== 0 || tool === "select" || tool === "hand") return;
    event.stopPropagation();
    capture(event.currentTarget, event.pointerId);
    const start = toWorld(event.clientX, event.clientY);
    setEditingId(null);
    update({ kind: "draw", tool, start, end: start, points: [[start.x, start.y]], moved: false });
  };

  const onItemDown = (id: string, event: React.PointerEvent<SVGElement>) => {
    if (passive || event.button !== 0 || tool !== "select") return;
    event.stopPropagation();
    if (editingId === id) return;
    setEditingId(null);
    const next = event.shiftKey
      ? new Set(picked.has(id) ? [...picked].filter((other) => other !== id) : [...picked, id])
      : picked.has(id)
        ? picked
        : new Set([id]);
    setSelected(next);
    if (!next.has(id)) return;
    capture(event.currentTarget, event.pointerId);
    const pressed = items.find((item) => item.id === id);
    const open = !event.shiftKey && pressed?.kind === "agent" ? pressed : null;
    // A section carries what is in it: the drawings that are its own, and the frames it holds.
    const sections = items.filter((item) => item.kind === "section" && next.has(item.id));
    const hostOf = new Map(sketch.items.map((item) => [item.id, item.parent?.id]));
    const inPicked = (id: string, depth = 0): boolean => {
      const at = hostOf.get(id);
      return at !== undefined && depth <= items.length && (next.has(at) || inPicked(at, depth + 1));
    };
    const carried = items.filter((item) => inPicked(item.id));
    const byId = new Map(sketch.items.map((item) => [item.id, item]));
    const carriedSections = sections
      .filter((item) => !inPicked(item.id))
      .map((item): CarriedSection => {
        const inside = (id: string, depth = 0): boolean => {
          const at = hostOf.get(id);
          return at !== undefined && depth <= items.length && (at === item.id || inside(at, depth + 1));
        };
        const nested = carried.filter((entry) => entry.kind === "section" && inside(entry.id));
        return { id: item.id, boxes: [item, ...nested].map(boundsOf), holds: [item, ...nested].flatMap(sectionHolds), home: homeFrameOf(byId, frames, item.id) };
      });
    const reaches = carriedSections.length > 0 ? (carry?.start(carriedSections) ?? null) : null;
    const walls = sections.flatMap((item): Wall[] => {
      if (inPicked(item.id)) return [];
      const homeId = homeFrameOf(byId, frames, item.id);
      const reach = reaches?.get(item.id);
      const holding = sectionHolds(item).length > 0 || reach !== undefined;
      if (homeId === undefined && holding) return [];
      const homes = frames.frames.filter((frame) => (homeId === undefined ? frames.frames.some((inner) => inner.within === frame.id) : frame.id === homeId));
      return homes.flatMap((home) => {
        const corner = cornerIn?.(home.id);
        return corner ? [{ box: reach ? around(boundsOf(item), reach) : boundsOf(item), home: home.rect, corner, holding, entering: homeId === undefined }] : [];
      });
    });
    update({ kind: "move", ids: new Set([...next, ...carried.map((item) => item.id)]), start: toWorld(event.clientX, event.clientY), by: { x: 0, y: 0 }, moved: false, open, carrying: reaches !== null, rooted: new Set(reaches?.keys()), walls });
  };

  const onResizeDown = (id: string, event: React.PointerEvent<SVGElement>) => {
    if (passive || event.button !== 0) return;
    event.stopPropagation();
    const item = items.find((entry) => entry.id === id);
    if (!item) return;
    capture(event.currentTarget, event.pointerId);
    const at = toWorld(event.clientX, event.clientY);
    const box = boundsOf(item);
    const offset = { x: box.x + box.w - at.x, y: box.y + box.h - at.y };
    update({ kind: "resize", id, corner: { x: at.x + offset.x, y: at.y + offset.y }, offset });
  };

  const onEndDown = (id: string, which: ArrowEnd, event: React.PointerEvent<SVGElement>) => {
    if (passive || event.button !== 0) return;
    event.stopPropagation();
    capture(event.currentTarget, event.pointerId);
    update({ kind: "end", id, which, at: toWorld(event.clientX, event.clientY) });
  };

  const onMove = (event: React.PointerEvent<SVGElement>) => {
    const current = gesture.current;
    if (!current) return;
    event.stopPropagation();
    const at = toWorld(event.clientX, event.clientY);
    if (current.kind === "draw") {
      const moved = current.moved || Math.hypot(at.x - current.start.x, at.y - current.start.y) * zoom > DRAG_THRESHOLD;
      update({ ...current, end: at, moved, points: current.tool === "pen" ? [...current.points, [at.x, at.y]] : current.points });
    } else if (current.kind === "move") {
      const pulled = { x: at.x - current.start.x, y: at.y - current.start.y };
      const by = stopAtWalls(pulled, current.walls);
      const moved = current.moved || Math.hypot(pulled.x, pulled.y) * zoom > DRAG_THRESHOLD;
      update({ ...current, by, moved });
      if (current.carrying && moved) carry?.move(by);
    } else if (current.kind === "end") {
      update({ ...current, at });
    } else {
      update({ ...current, corner: { x: at.x + current.offset.x, y: at.y + current.offset.y } });
    }
  };

  const onUp = (event: React.PointerEvent<SVGElement>) => {
    const current = gesture.current;
    if (!current) return;
    event.stopPropagation();
    finish();
    const at = toWorld(event.clientX, event.clientY);
    if (current.kind === "draw") {
      if (shown.length >= SKETCH_ITEM_LIMIT) {
        console.warn("[sketch] board is full", SKETCH_ITEM_LIMIT);
        return;
      }
      const points: PenPoint[] = [...current.points, [at.x, at.y]];
      const end = current.moved ? at : current.start;
      const fromItem = current.tool === "arrow" ? targetAt(current.start, items, []) : null;
      const toItem = current.tool === "arrow" ? targetAt(end, items, []) : null;
      if (current.tool === "arrow" && !fromItem && !toItem && current.moved) {
        const fromNode = nodeAt?.(current.start) ?? null;
        const toNode = nodeAt?.(at) ?? null;
        if (fromNode && toNode && fromNode !== toNode && onConnect) {
          onConnect(fromNode, toNode, at);
          onDone();
          return;
        }
      }
      // An end on a session box attaches to it, so an agent can point at a session that was already open.
      const from = current.tool === "arrow" ? (fromItem ?? nodeAt?.(current.start) ?? null) : null;
      const to = current.tool === "arrow" ? (toItem ?? (current.moved ? (nodeAt?.(end) ?? null) : null)) : null;
      const shape = drawn({ ...current, end: at, points: capPoints(simplify(points, 1.5 / zoom), SKETCH_POINT_LIMIT) }, newId());
      if (shape.kind === "agent" && onPlaceAgent) {
        onPlaceAgent(boundsOf(shape));
        onDone();
        return;
      }
      const item: SketchItem =
        shape.kind === "arrow" ? { ...shape, ...(from ? { from } : {}), ...(to && to !== from ? { to } : {}) } : shape;
      if (item.kind === "arrow" && item.from && item.to && onJoin?.(item.from, item.to, item.id, at)) {
        onDone();
        return;
      }
      place(item, current.start);
      if (item.kind === "arrow" && item.from && item.to) {
        const target = items.find((entry) => entry.id === item.to);
        const words = wordsOf(items.find((entry) => entry.id === item.from));
        if (words && target?.kind === "agent" && target.sessionId) agents?.onResend(target.sessionId, words);
      }
      if (current.tool !== "pen") onDone();
    } else if (current.kind === "move") {
      const by = event.type === "pointerup" ? stopAtWalls({ x: at.x - current.start.x, y: at.y - current.start.y }, current.walls) : current.by;
      const landing = current.carrying && current.moved ? carry?.framesAt(by) : undefined;
      const carried = (current.carrying && carry?.drop(current.moved ? by : null)) || null;
      if (current.moved) edit((all) => moveItems(all, current.ids, by), current.ids, { taking: NOTHING, rooted: current.rooted }, landing && { frames: landing, carried });
      else if (current.open?.sessionId) agents?.onOpen(current.open.sessionId);
      else if (current.open) agents?.onStart(current.open.id);
    } else if (current.kind === "end") {
      const target = attachAt(at);
      const arrow = items.find((item) => item.id === current.id);
      const kept = arrow?.kind === "arrow" ? arrow[current.which === "from" ? "to" : "from"] : undefined;
      if (target && kept && (current.which === "from" ? onJoin?.(target, kept, current.id, at) : onJoin?.(kept, target, current.id, at))) return;
      edit((all) => all.map((item) => (item.id === current.id && item.kind === "arrow" ? withEnd(item, current.which, at, target === item.id ? null : target) : item)));
    } else {
      const corner = { x: at.x + current.offset.x, y: at.y + current.offset.y };
      edit((all) => all.map((item) => (item.id === current.id ? resizeItem(item, corner) : item)), new Set([current.id]), { keep: new Set([current.id]) });
    }
  };

  /** Adds an item where it was drawn, in the frame or section it was started in; a memo or a text opens for typing. */
  function place(item: SketchItem, start?: SketchPoint) {
    edit((current) => [...current, item], new Set([item.id]), start ? { startAt: new Map([[item.id, start]]) } : {});
    if (item.kind === "note" || item.kind === "text" || item.kind === "secret") setEditingId(item.id);
    else setSelected(new Set([item.id]));
  }

  /** Changes one item in place; the change gets the item as shown and returns it changed. */
  const patch = (id: string, change: (item: SketchItem) => SketchItem) => edit((current) => current.map((item) => (item.id === id ? change(item) : item)));

  const recolor = (color: SketchColor) => edit((current) => current.map((item) => (picked.has(item.id) ? { ...item, color } : item)));

  const commitText = (id: string, typed: string) => {
    setEditingId(null);
    const text = typed.slice(0, SKETCH_TEXT_LIMIT);
    edit((current) => {
      const item = current.find((entry) => entry.id === id);
      if (!item || (item.kind !== "note" && item.kind !== "text")) return current;
      if (item.kind === "text" && text.trim() === "") return current.filter((entry) => entry.id !== id);
      return item.text === text ? current : current.map((entry) => (entry.id === id ? { ...item, text } : entry));
    });
  };

  return {
    items: shown,
    landing,
    zoom,
    /** A press on what an item shows, such as a live screen, is for that and not for the canvas. */
    interactive: tool === "select" && !passive,
    selected: picked,
    editingId,
    dragging: preview !== null,
    resizing: preview?.kind === "resize",
    movingEnd: preview?.kind === "end",
    onCaptureDown,
    onItemDown,
    onItemMenu,
    paletteOpen,
    onResizeDown,
    onEndDown,
    onMove,
    onUp,
    onEdit: (id: string) => {
      if (tool === "select") setEditingId(id);
    },
    stopEditing: () => setEditingId(null),
    place,
    patch,
    commitText,
    recolor,
    remove: () => remove(picked),
  };
}

/** Where a session box sits on the canvas, by session id; null for anything else. */
export type NodeRectOf = (id: string) => SketchRect | null;

/** Where an arrow end attached to `id` sits: on a drawn item's outline, else on a session box. */
function attachRect(byId: ReadonlyMap<string, SketchItem>, nodeRectOf: NodeRectOf | undefined) {
  return (id: string): AttachRect | undefined => {
    const target = byId.get(id);
    if (target) return { ...boundsOf(target), outline: outlineOf(target) };
    return nodeRectOf?.(id) ?? undefined;
  };
}

interface ArrowProps {
  item: SketchArrow;
  items: SketchItem[];
  agents: CanvasAgentContext | undefined;
  nodeRectOf: NodeRectOf | undefined;
  cable: Cable | undefined;
}

/**
 * An arrow drawn by hand: from box to box it runs along the cable laid for it, as every line does; a loose one is straight. An attached end follows its shape. A memo pointing at a running agent can be sent again,
 * and a running agent pointing at a session box hands its last answer over when a person says so.
 */
/** What the button on an arrow does: sends a memo's words again, or an agent's answer to a session once. */
function arrowButtons(item: SketchArrow, byId: ReadonlyMap<string, SketchItem>, nodeRectOf: NodeRectOf | undefined) {
  const target = item.to === undefined ? undefined : byId.get(item.to);
  const source = item.from === undefined ? undefined : byId.get(item.from);
  const words = wordsOf(source);
  const resendTo = words && target?.kind === "agent" && target.sessionId ? target.sessionId : null;
  const handoffTo = item.to !== undefined && !target && nodeRectOf?.(item.to) ? item.to : null;
  const handoffFrom = handoffTo && source?.kind === "agent" && source.sessionId ? source.sessionId : null;
  return { words, resendTo, handoffTo, handoffFrom };
}

/** The words an arrow shows, so its tag gets the room it takes. */
export function arrowTags(item: SketchArrow, byId: ReadonlyMap<string, SketchItem>, nodeRectOf: NodeRectOf): string[] {
  const { resendTo, handoffFrom } = arrowButtons(item, byId, nodeRectOf);
  return [item.label, resendTo && "다시 보내기", handoffFrom && "넘기기"].filter((tag): tag is string => Boolean(tag));
}

function Arrow({ item, items, agents, nodeRectOf, cable }: ArrowProps) {
  const byId = new Map(items.map((entry) => [entry.id, entry]));
  const line = cable ? { x1: cable.points.at(-2)!.x, y1: cable.points.at(-2)!.y, x2: cable.end.x, y2: cable.end.y } : arrowEnds(item, attachRect(byId, nodeRectOf));
  const path = cable?.d ?? `M ${line.x1} ${line.y1} L ${line.x2} ${line.y2}`;
  const angle = Math.atan2(line.y2 - line.y1, line.y2 === line.y1 && line.x2 === line.x1 ? 1 : line.x2 - line.x1);
  const head = 12;
  const wing = (offset: number) => `${line.x2 - head * Math.cos(angle + offset)} ${line.y2 - head * Math.sin(angle + offset)}`;
  const mid = cable?.mid ?? { x: (line.x1 + line.x2) / 2, y: (line.y1 + line.y2) / 2 };
  const { words, resendTo, handoffTo, handoffFrom } = arrowButtons(item, byId, nodeRectOf);
  return (
    <>
      <path d={path} strokeWidth={14} className="fill-none stroke-transparent" />
      <path d={path} strokeWidth={STROKE_WIDTH} strokeLinecap="round" className={`fill-none ${STROKE[item.color]}`} />
      <path d={`M ${line.x2} ${line.y2} L ${wing(0.45)} L ${wing(-0.45)} Z`} className={FILL[item.color]} />
      {(item.label || resendTo || handoffFrom) && (
        <foreignObject x={mid.x - 90} y={mid.y - 14} width={180} height={28} className="overflow-visible">
          <div className="flex h-full items-center justify-center gap-1">
            {item.label && <span className="rounded-full bg-bg px-2 py-0.5 text-[12px] font-semibold text-fg shadow-[inset_0_0_0_1px_var(--hair)]">{item.label}</span>}
            {resendTo && words && agents && (
              <button
                type="button"
                data-sketch-ui
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => agents.onResend(resendTo, words)}
                className="pointer-events-auto rounded-full bg-bg px-2 py-0.5 text-[11px] font-semibold text-muted shadow-[inset_0_0_0_1px_var(--hair)] hover:text-fg"
              >
                다시 보내기
              </button>
            )}
            {handoffFrom && handoffTo && agents && (
              <button
                type="button"
                data-sketch-ui
                title="에이전트의 마지막 답을 이 세션에 한 번 보내요"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => agents.onHandoff(handoffFrom, handoffTo)}
                className="pointer-events-auto rounded-full bg-bg px-2 py-0.5 text-[11px] font-semibold text-muted shadow-[inset_0_0_0_1px_var(--hair)] hover:text-fg"
              >
                넘기기
              </button>
            )}
          </div>
        </foreignObject>
      )}
    </>
  );
}

/** A secret memo shows only its key names; values live in the keychain and are typed here as KEY=VALUE lines. */
function SecretBody({ item, editing, onKeys, onDone }: { item: SketchSecret; editing: boolean; onKeys: (keys: string[]) => void; onDone: () => void }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const lines = typed.split("\n").map((line) => line.trim()).filter(Boolean);
    const pairs = lines.map((line) => {
      const at = line.indexOf("=");
      return at > 0 ? { key: line.slice(0, at).trim(), value: line.slice(at + 1) } : null;
    });
    const valid = pairs.filter((pair): pair is { key: string; value: string } => pair !== null && secretKeySchema.safeParse(pair.key).success && pair.value.length > 0);
    if (valid.length !== lines.length) {
      setError("KEY=VALUE 줄만 저장해요. 키는 영문 · 숫자 · _만 써요.");
      return;
    }
    try {
      await Promise.all(
        valid.map(async ({ key, value }) => {
          const response = await fetch("/api/secrets", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ item: item.id, key, value }) });
          const body = await readJson<SecretsResponse>(response);
          if (!body.ok) throw new Error(body.error);
        }),
      );
      onKeys([...new Set([...item.keys, ...valid.map((pair) => pair.key)])]);
      setTyped("");
      setError(null);
      onDone();
    } catch (failure) {
      console.warn("[sketch] secret save failed", failure);
      setError("키체인에 저장하지 못했어요.");
    }
  };
  return (
    <foreignObject x={item.x} y={item.y} width={item.w} height={item.h}>
      <div className="flex h-full w-full flex-col gap-1 overflow-y-auto p-2.5 text-[12px]">
        <span className="text-[11px] font-semibold text-muted">비밀 값</span>
        {item.keys.map((key) => (
          <span key={key} className="flex items-center justify-between gap-2 font-mono text-fg">
            <span className="truncate">{key}</span>
            <span className="text-faint">••••••</span>
          </span>
        ))}
        {editing ? (
          <>
            <textarea
              aria-label="비밀 값 입력"
              autoFocus
              rows={2}
              value={typed}
              placeholder="KEY=VALUE"
              onChange={(event) => setTyped(event.target.value)}
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
                else if (event.key === "Escape") onDone();
              }}
              className="pointer-events-auto min-h-0 flex-1 resize-none rounded-[6px] bg-tint px-1.5 py-1 font-mono text-fg outline-none [-webkit-text-security:disc]"
            />
            {error && <span className="text-accent">{error}</span>}
            <button type="button" data-sketch-ui onPointerDown={(event) => event.stopPropagation()} onClick={() => void save()} className="pointer-events-auto self-end rounded-[6px] bg-fg px-2 py-0.5 font-semibold text-bg">
              키체인에 저장
            </button>
          </>
        ) : (
          item.keys.length === 0 && <span className="text-faint">두 번 눌러 KEY=VALUE를 넣어요</span>
        )}
      </div>
    </foreignObject>
  );
}

interface TextBodyProps {
  item: Extract<SketchItem, { kind: "note" | "text" }>;
  editing: boolean;
  onCommit: (text: string) => void;
}

interface TextEditorProps {
  item: TextBodyProps["item"];
  pad: string;
  tone: string;
  onCommit: (text: string) => void;
}

/** Edits the memo with its links shown by name, like the read view; the stored text keeps `[name](url)`. */
function TextEditor({ item, pad, tone, onCommit }: TextEditorProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    fillEditable(box, item.text);
    box.focus();
    const selection = box.ownerDocument.getSelection();
    selection?.selectAllChildren(box);
    selection?.collapseToEnd();
    // Fill once when editing opens; later renders must not reset what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={ref}
      role="textbox"
      aria-multiline
      aria-label={item.kind === "note" ? "메모 내용" : "글 내용"}
      tabIndex={0}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      data-placeholder={item.kind === "note" ? "메모" : "글"}
      data-scroll-overflow
      onBlur={(event) => onCommit(readEditable(event.currentTarget))}
      onKeyDown={(event) => {
        if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) event.currentTarget.blur();
      }}
      onPaste={(event) => {
        if (linkPastedSelection(event.currentTarget, event.clipboardData.getData("text/plain"))) event.preventDefault();
      }}
      className={`h-full w-full overflow-y-auto break-words whitespace-pre-wrap outline-none empty:before:text-muted empty:before:content-[attr(data-placeholder)] [&_a]:text-focus [&_a]:underline [&_a]:underline-offset-2 ${pad} ${tone}`}
    />
  );
}

function TextBody({ item, editing, onCommit }: TextBodyProps) {
  const pad = item.kind === "note" ? "p-3" : "p-1";
  const tone = item.kind === "note" ? "text-fg text-[14px] leading-snug" : `${INK[item.color]} text-[18px] leading-snug font-semibold`;
  return (
    <foreignObject x={item.x} y={item.y} width={item.w} height={item.h} className={item.kind === "text" ? "overflow-visible" : undefined}>
      {editing ? (
        <TextEditor item={item} pad={pad} tone={tone} onCommit={onCommit} />
      ) : (
        <div data-scroll-overflow className={`h-full w-full overflow-y-auto break-words whitespace-pre-wrap ${pad} ${tone}`}>
          {item.text ? (
            textSegments(item.text).map((segment, index) =>
              segment.url ? (
                <a
                  // Segments of one text never reorder, so the index is a stable key here.
                  key={index}
                  href={segment.url}
                  target="_blank"
                  rel="noreferrer"
                  title={segment.url}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="pointer-events-auto text-focus underline underline-offset-2"
                >
                  {segment.text}
                </a>
              ) : (
                <span key={index}>{segment.text}</span>
              ),
            )
          ) : (
            <span className="text-muted">{item.kind === "note" ? "메모" : ""}</span>
          )}
        </div>
      )}
    </foreignObject>
  );
}

interface ItemShapeProps {
  item: SketchItem;
  ui: SketchUi;
  agents: CanvasAgentContext | undefined;
  nodeRectOf: NodeRectOf | undefined;
  cable: Cable | undefined;
}

function ItemShape({ item, ui, agents, nodeRectOf, cable }: ItemShapeProps) {
  switch (item.kind) {
    case "agent":
      return agents ? (
        <AgentShape item={item} agents={agents} tint={{ stroke: STROKE[item.color], fill: NOTE_FILL[item.color] }} />
      ) : (
        <rect x={item.x} y={item.y} width={item.w} height={item.h} rx={8} strokeWidth={STROKE_WIDTH} className="fill-transparent stroke-faint" />
      );
    case "secret":
      return (
        <>
          <rect x={item.x} y={item.y} width={item.w} height={item.h} rx={6} strokeWidth={1} className={`${NOTE_FILL[item.color]} ${STROKE[item.color]} stroke-opacity-60`} />
          <SecretBody
            item={item}
            editing={ui.editingId === item.id}
            onKeys={(keys) => ui.patch(item.id, (current) => (current.kind === "secret" ? { ...current, keys } : current))}
            onDone={ui.stopEditing}
          />
        </>
      );
    case "simulator": {
      const line = screenLineOf(item.id, ui.items);
      return (
        <SimulatorItem
          item={item}
          interactive={ui.interactive}
          receiver={line && agents?.takesPrompt?.(line.receiver) ? line.receiver : null}
          task={line?.task ?? null}
            onAgent={agents?.onDevice}
          onPatch={(change) => ui.patch(item.id, (current) => (current.kind === "simulator" ? change(current) : current))}
        />
      );
    }
    case "section":
      return (
        <>
          {/* Like a FigJam section: a plain card with its name in a chip inside the top-left corner. */}
          <rect x={item.x} y={item.y} width={item.w} height={item.h} rx={3} strokeWidth={1} className="fill-canvas-card-fill stroke-hair" />
          {/* Gray is what a new section gets, so it stays the plain card; the tint is see-through and needs the card under it. */}
          {item.color !== "gray" && <rect x={item.x} y={item.y} width={item.w} height={item.h} rx={3} strokeWidth={1.5} className={`${NOTE_FILL[item.color]} ${STROKE[item.color]} stroke-opacity-60`} />}
          <foreignObject x={item.x + 8} y={item.y + 8} width={Math.max(0, item.w - 16)} height={30} className="overflow-visible">
            <span className="inline-block max-w-full truncate rounded-[5px] border border-hair bg-tint px-2 py-0.5 text-[15px] font-semibold text-fg">{item.title || "섹션"}</span>
          </foreignObject>
        </>
      );
    case "note":
      return (
        <>
          <rect x={item.x} y={item.y} width={item.w} height={item.h} rx={6} strokeWidth={1} className={`${NOTE_FILL[item.color]} ${STROKE[item.color]} stroke-opacity-60`} />
          <TextBody item={item} editing={ui.editingId === item.id} onCommit={(text) => ui.commitText(item.id, text)} />
        </>
      );
    case "text":
      return (
        <>
          <rect x={item.x} y={item.y} width={item.w} height={item.h} className="fill-transparent" />
          <TextBody item={item} editing={ui.editingId === item.id} onCommit={(text) => ui.commitText(item.id, text)} />
        </>
      );
    case "rect":
      return <rect x={item.x} y={item.y} width={item.w} height={item.h} rx={4} strokeWidth={STROKE_WIDTH} className={`fill-transparent ${STROKE[item.color]}`} />;
    case "ellipse":
      return (
        <ellipse cx={item.x + item.w / 2} cy={item.y + item.h / 2} rx={item.w / 2} ry={item.h / 2} strokeWidth={STROKE_WIDTH} className={`fill-transparent ${STROKE[item.color]}`} />
      );
    case "arrow":
      return <Arrow item={item} items={ui.items} agents={agents} nodeRectOf={nodeRectOf} cable={cable} />;
    case "pen":
      return (
        <>
          <path d={penPath(item.points)} strokeWidth={14} className="fill-none stroke-transparent" />
          <path d={penPath(item.points)} strokeWidth={STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" className={`fill-none ${STROKE[item.color]}`} />
        </>
      );
  }
}

function union(rects: SketchRect[]): SketchRect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return { x, y, w: Math.max(...rects.map((rect) => rect.x + rect.w)) - x, h: Math.max(...rects.map((rect) => rect.y + rect.h)) - y };
}

export type SectionLayer = "sections" | "project-sections" | "worktree-sections";

/**
 * The layer a section is drawn in, and how deep it sits there: just under the frames it holds, else just over the
 * frame or section it is in.
 */
function sectionLayerOf(item: SketchItem, byId: ReadonlyMap<string, SketchItem>, depth = 0): { layer: SectionLayer; depth: number } {
  const held = sectionHolds(item)[0];
  if (held) return { layer: held.startsWith(projectKey("")) ? "sections" : "project-sections", depth };
  const host = item.parent?.id;
  if (!host) return { layer: "sections", depth };
  if (host.startsWith(clusterId(""))) return { layer: "worktree-sections", depth };
  if (host.startsWith(projectKey(""))) return { layer: "project-sections", depth };
  const section = byId.get(host);
  return section && depth < byId.size ? sectionLayerOf(section, byId, depth + 1) : { layer: "sections", depth };
}

interface SketchItemsProps {
  ui: SketchUi;
  /**
   * Which drawings this layer holds. A section sits just over the frame it belongs to and under what it holds:
   * `sections` are those in no frame (behind every frame), `project-sections` those in a project frame, and
   * `worktree-sections` those in a worktree frame. `items` is everything else, with the selection on top.
   */
  layer?: SectionLayer | "items";
  agents?: CanvasAgentContext;
  nodeRectOf?: NodeRectOf;
  /** Where the arrows from box to box run, by arrow id. */
  cables?: ReadonlyMap<string, Cable>;
}

/** The drawn items, under the session boxes, with the selection outline, its color bar and an arrow's end handles. */
export function SketchItems({ ui, agents, nodeRectOf, layer, cables }: SketchItemsProps) {
  const pickedItems = ui.items.filter((item) => ui.selected.has(item.id));
  const byId = new Map(ui.items.map((item) => [item.id, item]));
  const sectionsOnly = layer !== undefined && layer !== "items";
  const rectOfEnd = attachRect(byId, nodeRectOf);
  const drawnBounds = (item: SketchItem): SketchRect => {
    if (item.kind !== "arrow") return boundsOf(item);
    const line = arrowEnds(item, rectOfEnd);
    return dragBox({ x: line.x1, y: line.y1 }, { x: line.x2, y: line.y2 });
  };
  const frame = sectionsOnly ? null : union(pickedItems.map(drawnBounds));
  const pad = 4 / ui.zoom;
  const single = !sectionsOnly && pickedItems.length === 1 ? pickedItems[0] : null;
  /** `GraphEdges` draws these with the lines between sessions. */
  const lines = new Set([...screenLinesOf(ui.items).map((line) => line.arrowId), ...flowLinesOf(ui.items).map(({ arrow }) => arrow.id)]);
  const sections = ui.items
    .filter((item) => item.kind === "section" && item.id !== DRAFT_ID)
    .map((item) => ({ item, ...sectionLayerOf(item, byId) }))
    .filter((entry) => layer === undefined || layer === entry.layer)
    .sort((a, b) => a.depth - b.depth)
    .map((entry) => entry.item);
  return (
    <g onPointerMove={ui.onMove} onPointerUp={ui.onUp} onPointerCancel={ui.onUp}>
      {/* Sections sit under everything drawn in them. */}
      {[...(layer === "items" ? [] : sections), ...(sectionsOnly ? [] : ui.items.filter((item) => (item.kind !== "section" || item.id === DRAFT_ID) && !lines.has(item.id)))].map((item) => (
        <g
          key={item.id}
          data-sketch={item.id}
          data-sketch-kind={item.kind}
          onPointerDown={(event) => ui.onItemDown(item.id, event)}
          onContextMenu={(event) => ui.onItemMenu(item.id, event)}
          onDoubleClick={() => (item.kind === "note" || item.kind === "text" || item.kind === "secret") && ui.onEdit(item.id)}
        >
          <ItemShape item={item} ui={ui} agents={agents} nodeRectOf={nodeRectOf} cable={cables?.get(item.id)} />
        </g>
      ))}
      {/* A lone arrow shows its two ends instead; a box around a line reads as an area. */}
      {frame && single?.kind !== "arrow" && (
        <rect
          x={frame.x - pad}
          y={frame.y - pad}
          width={frame.w + pad * 2}
          height={frame.h + pad * 2}
          strokeWidth={1.5 / ui.zoom}
          strokeDasharray={`${4 / ui.zoom} ${3 / ui.zoom}`}
          className="pointer-events-none fill-none stroke-focus"
        />
      )}
      {single?.kind === "arrow" && (!ui.dragging || ui.movingEnd) && <ArrowHandles arrow={single} ui={ui} rectOf={rectOfEnd} cable={cables?.get(single.id)} />}
      {single && single.kind !== "arrow" && single.kind !== "pen" && (!ui.dragging || ui.resizing) && (
        <rect
          data-sketch-ui
          aria-label="크기 조절"
          x={single.x + single.w - 5 / ui.zoom}
          y={single.y + single.h - 5 / ui.zoom}
          width={10 / ui.zoom}
          height={10 / ui.zoom}
          strokeWidth={1.5 / ui.zoom}
          onPointerDown={(event) => ui.onResizeDown(single.id, event)}
          className="cursor-nwse-resize fill-bg stroke-focus"
        />
      )}
      {frame && ui.paletteOpen && !ui.dragging && ui.editingId === null && (
        <g data-sketch-ui transform={`translate(${frame.x - pad} ${frame.y - pad - (PALETTE_H + 8) / ui.zoom}) scale(${1 / ui.zoom})`}>
          <foreignObject width={360} height={PALETTE_H} className="overflow-visible">
            <div role="toolbar" aria-label="그림 색" className="inline-flex items-center gap-1 rounded-[8px] bg-bg px-1.5 py-1 shadow-[0_6px_18px_-8px_var(--faint),inset_0_0_0_1px_var(--hair)]">
              {SKETCH_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={COLOR_NAME[color]}
                  aria-pressed={pickedItems.every((item) => item.color === color)}
                  onClick={() => ui.recolor(color)}
                  className={`h-5 w-5 rounded-full ${SWATCH[color]} aria-pressed:ring-2 aria-pressed:ring-focus aria-pressed:ring-offset-1 aria-pressed:ring-offset-bg`}
                />
              ))}
              {single && (single.kind === "arrow" || single.kind === "section") && (
                <input
                  key={single.id}
                  aria-label={single.kind === "arrow" ? "화살표 이름" : "섹션 이름"}
                  defaultValue={single.kind === "arrow" ? (single.label ?? "") : single.title}
                  placeholder={single.kind === "arrow" ? "이름 (판단 갈래)" : "섹션 이름"}
                  maxLength={SKETCH_LABEL_LIMIT}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    ui.patch(single.id, (current) =>
                      current.kind === "arrow" ? { ...current, label: value || undefined } : current.kind === "section" ? { ...current, title: value } : current,
                    );
                  }}
                  className="ml-1 w-28 rounded-[6px] bg-tint px-1.5 py-0.5 text-[12px] text-fg outline-none"
                />
              )}
              <button type="button" onClick={ui.remove} title="지우기 (Delete)" className="ml-1 rounded-[6px] px-1.5 py-0.5 text-[12px] font-semibold text-muted hover:bg-tint">
                지우기
              </button>
            </div>
          </foreignObject>
        </g>
      )}
    </g>
  );
}

/** The two end handles of a selected arrow; dragging one moves that end and attaches it where it lands. */
function ArrowHandles({ arrow, ui, rectOf, cable }: { arrow: SketchArrow; ui: SketchUi; rectOf: (id: string) => AttachRect | undefined; cable: Cable | undefined }) {
  const line = cable ? { x1: cable.start.x, y1: cable.start.y, x2: cable.end.x, y2: cable.end.y } : arrowEnds(arrow, rectOf);
  const ends: Array<{ which: "from" | "to"; x: number; y: number; label: string }> = [
    { which: "from", x: line.x1, y: line.y1, label: "화살표 시작 옮기기" },
    { which: "to", x: line.x2, y: line.y2, label: "화살표 끝 옮기기" },
  ];
  return (
    <>
      {ends.map((end) => (
        <circle
          key={end.which}
          data-sketch-ui
          aria-label={end.label}
          cx={end.x}
          cy={end.y}
          r={6 / ui.zoom}
          strokeWidth={1.5 / ui.zoom}
          onPointerDown={(event) => ui.onEndDown(arrow.id, end.which, event)}
          className="cursor-move fill-bg stroke-focus"
        />
      ))}
    </>
  );
}

/** Over everything while a drawing tool is on, so a press anywhere — a session box too — starts drawing. */
export function SketchCapture({ ui }: { ui: SketchUi }) {
  return (
    <rect
      data-sketch-capture
      x={-1e6}
      y={-1e6}
      width={2e6}
      height={2e6}
      className="cursor-crosshair fill-transparent"
      onPointerDown={ui.onCaptureDown}
      onPointerMove={ui.onMove}
      onPointerUp={ui.onUp}
      onPointerCancel={ui.onUp}
    />
  );
}
