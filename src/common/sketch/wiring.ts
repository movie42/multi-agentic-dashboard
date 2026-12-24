import { boundsOf } from "./ops";
import type { SketchAgent, SketchArrow, SketchItem, SketchPoint, SketchRect } from "./types";

const center = (rect: SketchRect): SketchPoint => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });

/** The line a shape is drawn with, which an attached arrow end sits on. */
export type SketchOutline = "box" | "diamond" | "ellipse";

/** A box an arrow end can attach to, with the outline drawn inside it. */
export type AttachRect = SketchRect & { outline?: SketchOutline };

const ROUND_SHAPES: ReadonlySet<string> = new Set(["circle", "star", "hexagon"]);

export function outlineOf(item: SketchItem): SketchOutline {
  if (item.kind === "ellipse") return "ellipse";
  if (item.kind !== "agent") return "box";
  if (item.shape === "diamond") return "diamond";
  return ROUND_SHAPES.has(item.shape) ? "ellipse" : "box";
}

/** Where the line from the shape's center toward `toward` crosses the shape's outline. */
function edgePoint(rect: AttachRect, toward: SketchPoint): SketchPoint {
  const from = center(rect);
  const dx = toward.x - from.x;
  const dy = toward.y - from.y;
  if (dx === 0 && dy === 0) return from;
  const rx = Math.abs(dx) / (rect.w / 2);
  const ry = Math.abs(dy) / (rect.h / 2);
  const scale = rect.outline === "diamond" ? 1 / (rx + ry) : rect.outline === "ellipse" ? 1 / Math.hypot(rx, ry) : 1 / Math.max(rx, ry);
  return { x: from.x + dx * scale, y: from.y + dy * scale };
}

/** An arrow's drawn ends: an attached end sits on its shape's outline, facing the other end. */
export function arrowEnds(arrow: SketchArrow, rectOf: (id: string) => AttachRect | undefined) {
  const fromRect = arrow.from === undefined ? undefined : rectOf(arrow.from);
  const toRect = arrow.to === undefined ? undefined : rectOf(arrow.to);
  const start = fromRect ? center(fromRect) : { x: arrow.x1, y: arrow.y1 };
  const end = toRect ? center(toRect) : { x: arrow.x2, y: arrow.y2 };
  const from = fromRect ? edgePoint(fromRect, end) : start;
  const to = toRect ? edgePoint(toRect, start) : end;
  return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
}

export interface AgentInputs {
  texts: { id: string; text: string }[];
  secrets: { id: string; keys: string[] }[];
}

const inside = (outer: SketchRect, inner: SketchRect) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;

/** The words an item gives an agent it points at; null for an item that gives none. */
function textOf(item: SketchItem): string | null {
  if (item.kind === "note" || item.kind === "text") return item.text.trim() || null;
  if (item.kind === "rect" || item.kind === "ellipse") return item.text?.trim() || null;
  return null;
}

/**
 * What an agent reads: notes, text and shape words pointing at it, and the secrets pointing at it,
 * then the notes and secrets lying in a section the agent lies in. Each item counts once.
 */
export function inputsOf(agentId: string, items: SketchItem[]): AgentInputs {
  const byId = new Map(items.map((item) => [item.id, item]));
  const pointing = items.flatMap((item) => (item.kind === "arrow" && item.to === agentId && item.from !== undefined ? [byId.get(item.from)] : []));
  const agent = byId.get(agentId);
  const sections = agent ? items.filter((item) => item.kind === "section" && inside(boundsOf(item), boundsOf(agent))) : [];
  const shared = items.filter(
    (item) => (item.kind === "note" || item.kind === "secret") && sections.some((section) => inside(boundsOf(section), boundsOf(item))),
  );
  const sources = [...pointing, ...shared].filter((item, index, all): item is SketchItem => item !== undefined && all.findIndex((other) => other?.id === item.id) === index);
  return {
    texts: sources.flatMap((item) => {
      const text = textOf(item);
      return text === null ? [] : [{ id: item.id, text }];
    }),
    secrets: sources.flatMap((item) => (item.kind === "secret" && item.keys.length > 0 ? [{ id: item.id, keys: item.keys }] : [])),
  };
}

/** An arrow between two agents, the first's answer going to the second when its turn ends. */
export interface FlowLine {
  arrow: SketchArrow;
  from: SketchAgent;
  to: SketchAgent;
}

export function flowLinesOf(items: readonly SketchItem[]): FlowLine[] {
  const agents = new Map(items.flatMap((item) => (item.kind === "agent" ? [[item.id, item] as const] : [])));
  return items.flatMap((arrow): FlowLine[] => {
    if (arrow.kind !== "arrow" || !arrow.from || !arrow.to) return [];
    const [from, to] = [agents.get(arrow.from), agents.get(arrow.to)];
    return from && to ? [{ arrow, from, to }] : [];
  });
}

/** The notes an agent writes its last answer into. */
export function outputsOf(agentId: string, items: SketchItem[]): string[] {
  const notes = new Set(items.filter((item) => item.kind === "note").map((item) => item.id));
  return items.flatMap((item) => (item.kind === "arrow" && item.from === agentId && item.to !== undefined && notes.has(item.to) ? [item.to] : []));
}

const ATTACHABLE: ReadonlySet<SketchItem["kind"]> = new Set(["agent", "note", "secret", "text", "rect", "ellipse", "simulator"]);

const contains = (rect: SketchRect, point: SketchPoint) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;

/** What an arrow end dropped at `point` attaches to: the topmost drawn box, else a session box on the canvas. */
export function targetAt(point: SketchPoint, items: SketchItem[], sessions: ReadonlyArray<SketchRect & { id: string }>): string | null {
  const drawn = items.findLast((item) => ATTACHABLE.has(item.kind) && contains(boundsOf(item), point));
  return drawn?.id ?? sessions.find((session) => contains(session, point))?.id ?? null;
}
