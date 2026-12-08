/** "row" places panes side by side (⌘D); "column" stacks them (⌘⇧D). */
export type SplitDirection = "row" | "column";
export type FocusSide = "left" | "right" | "up" | "down";

export type PaneTree =
  | { kind: "leaf"; sessionId: string }
  | { kind: "split"; direction: SplitDirection; ratio: number; first: PaneTree; second: PaneTree };

export interface PaneLayout {
  tree: PaneTree;
  focusId: string;
  zoomedId: string | null;
}

const MIN_RATIO = 0.1;
const MAX_RATIO = 0.9;

export function newLayout(sessionId: string): PaneLayout {
  return { tree: { kind: "leaf", sessionId }, focusId: sessionId, zoomedId: null };
}

export function sessionIdsOf(tree: PaneTree): string[] {
  return tree.kind === "leaf" ? [tree.sessionId] : [...sessionIdsOf(tree.first), ...sessionIdsOf(tree.second)];
}

export function splitFocused(layout: PaneLayout, sessionId: string, direction: SplitDirection): PaneLayout {
  const split = (tree: PaneTree): PaneTree => {
    if (tree.kind === "split") return { ...tree, first: split(tree.first), second: split(tree.second) };
    if (tree.sessionId !== layout.focusId) return tree;
    return { kind: "split", direction, ratio: 0.5, first: tree, second: { kind: "leaf", sessionId } };
  };
  return { tree: split(layout.tree), focusId: sessionId, zoomedId: null };
}

function withoutSession(tree: PaneTree, sessionId: string): PaneTree | null {
  if (tree.kind === "leaf") return tree.sessionId === sessionId ? null : tree;
  const first = withoutSession(tree.first, sessionId);
  const second = withoutSession(tree.second, sessionId);
  if (!first) return second;
  if (!second) return first;
  return { ...tree, first, second };
}

function settle(layout: PaneLayout, tree: PaneTree | null): PaneLayout | null {
  if (!tree) return null;
  const ids = sessionIdsOf(tree);
  const focusId = ids.includes(layout.focusId) ? layout.focusId : (ids[0] ?? layout.focusId);
  const zoomedId = layout.zoomedId && ids.includes(layout.zoomedId) ? layout.zoomedId : null;
  return { tree, focusId, zoomedId };
}

/** The pane that takes the closed one's space: the first pane of its sibling. */
function heirOf(tree: PaneTree, sessionId: string): string | null {
  if (tree.kind === "leaf") return null;
  const [first, second] = [tree.first, tree.second];
  if (first.kind === "leaf" && first.sessionId === sessionId) return sessionIdsOf(second)[0] ?? null;
  if (second.kind === "leaf" && second.sessionId === sessionId) return sessionIdsOf(first)[0] ?? null;
  return heirOf(first, sessionId) ?? heirOf(second, sessionId);
}

export function closePane(layout: PaneLayout, sessionId: string): PaneLayout | null {
  const heir = layout.focusId === sessionId ? heirOf(layout.tree, sessionId) : null;
  return settle(heir ? { ...layout, focusId: heir } : layout, withoutSession(layout.tree, sessionId));
}

export function keepSessions(layout: PaneLayout, live: ReadonlySet<string>): PaneLayout | null {
  const gone = sessionIdsOf(layout.tree).filter((id) => !live.has(id));
  return gone.reduce<PaneLayout | null>((rest, id) => (rest ? closePane(rest, id) : null), layout);
}

export interface PaneRect {
  sessionId: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DividerRect {
  /** The split it resizes, as `resizeSplit` takes it. */
  path: number[];
  direction: SplitDirection;
  /** The area of the split the line divides. */
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Where the line sits: an x share for a row split, a y share for a column split. */
  at: number;
}

/** Every pane and divider as shares (0–1) of the whole area, panes in reading order. */
export function paneRects(tree: PaneTree): { panes: PaneRect[]; dividers: DividerRect[] } {
  const walk = (node: PaneTree, path: number[], left: number, top: number, right: number, bottom: number): { panes: PaneRect[]; dividers: DividerRect[] } => {
    if (node.kind === "leaf") return { panes: [{ sessionId: node.sessionId, left, top, right, bottom }], dividers: [] };
    const row = node.direction === "row";
    const at = row ? left + (right - left) * node.ratio : top + (bottom - top) * node.ratio;
    const first = row ? walk(node.first, [...path, 0], left, top, at, bottom) : walk(node.first, [...path, 0], left, top, right, at);
    const second = row ? walk(node.second, [...path, 1], at, top, right, bottom) : walk(node.second, [...path, 1], left, at, right, bottom);
    const divider: DividerRect = { path, direction: node.direction, left, top, right, bottom, at };
    return { panes: [...first.panes, ...second.panes], dividers: [divider, ...first.dividers, ...second.dividers] };
  };
  return walk(tree, [], 0, 0, 1, 1);
}

const EPSILON = 1e-9;

export function moveFocus(layout: PaneLayout, side: FocusSide): PaneLayout {
  const rects = paneRects(layout.tree).panes;
  const from = rects.find((rect) => rect.sessionId === layout.focusId);
  if (!from) return layout;
  const touches = (rect: PaneRect): boolean => {
    if (side === "left") return Math.abs(rect.right - from.left) < EPSILON && rect.top < from.bottom && rect.bottom > from.top;
    if (side === "right") return Math.abs(rect.left - from.right) < EPSILON && rect.top < from.bottom && rect.bottom > from.top;
    if (side === "up") return Math.abs(rect.bottom - from.top) < EPSILON && rect.left < from.right && rect.right > from.left;
    return Math.abs(rect.top - from.bottom) < EPSILON && rect.left < from.right && rect.right > from.left;
  };
  // Of the panes on that side, the one level with the focused pane's top-left corner wins.
  const target = rects
    .filter(touches)
    .sort((a, b) => Math.abs(a.top - from.top) + Math.abs(a.left - from.left) - (Math.abs(b.top - from.top) + Math.abs(b.left - from.left)))[0];
  return target ? { ...layout, focusId: target.sessionId, zoomedId: null } : layout;
}

/** `path` walks from the root: 0 is `first`, 1 is `second`; the split it ends on takes the ratio. */
export function resizeSplit(layout: PaneLayout, path: readonly number[], ratio: number): PaneLayout {
  const resize = (tree: PaneTree, rest: readonly number[]): PaneTree => {
    if (tree.kind === "leaf") return tree;
    const [step, ...after] = rest;
    if (step === undefined) return { ...tree, ratio: Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio)) };
    return step === 0 ? { ...tree, first: resize(tree.first, after) } : { ...tree, second: resize(tree.second, after) };
  };
  return { ...layout, tree: resize(layout.tree, path) };
}

export function toggleZoom(layout: PaneLayout): PaneLayout {
  return { ...layout, zoomedId: layout.zoomedId ? null : layout.focusId };
}
