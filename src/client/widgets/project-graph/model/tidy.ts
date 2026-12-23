import { resolveTree } from "@/common/sketch/tree";
import type { SketchItem } from "@/common/sketch/types";
import { splitByArea, type SessionArea } from "@/client/entities/session-area";
import { resolveLayout } from "./canvasState";
import { boxSizeOf, drawingReachOf, frameRects, type AreaMembers } from "./frames";
import { projectKey, type GraphCluster, type ProjectGraph } from "./graph";
import { autoLayout, CLUSTER_GAP, flowRows, intersects, nodeRect, NODE_GAP, PROJECT_COLUMNS, PROJECT_GAP, PROJECT_HEAD, PROJECT_PAD, unionRect, worktreeColumns, MAX_COLUMNS, GRID_COLUMNS, type HeadWidths, type Point, type Rect, type Sizes } from "./layout";
import { freeSpot } from "./placement";
import { missingPins, settleLayout } from "./settle";

export type TidyUnit = { kind: "canvas" } | { kind: "project"; repo: string } | { kind: "worktree"; id: string };

export interface TidyInput<A extends AreaMembers> {
  graph: ProjectGraph;
  saved: Record<string, Point>;
  inArea: ReadonlySet<string>;
  sizes: Sizes;
  areas: ReadonlyArray<A>;
  areasOf: (worktreeId: string) => SessionArea[];
  projectFrames: boolean;
  headWidths: HeadWidths;
  items: readonly SketchItem[];
}

export interface Tidied {
  positions: Record<string, Point>;
  carry: (items: SketchItem[]) => SketchItem[];
  laidOut: ReadonlySet<string>;
}

interface Block {
  rect: Rect;
  ids: string[];
}

type Origins = ReadonlyMap<string, Point>;

const NONE: Point = { x: 0, y: 0 };
const EPSILON = 0.001;
const centerIn = (outer: Rect, inner: Rect) => {
  const x = inner.x + inner.w / 2;
  const y = inner.y + inner.h / 2;
  return x >= outer.x && x <= outer.x + outer.w && y >= outer.y && y <= outer.y + outer.h;
};
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const isMove = (by: Point) => Math.abs(by.x) > EPSILON || Math.abs(by.y) > EPSILON;

function carryDrawings(before: Origins, after: Origins, moved: Origins, drift: Origins) {
  return (items: SketchItem[]): SketchItem[] => {
    const next = items.map((item): SketchItem => {
      const push = drift.get(item.id);
      const placed = push && item.kind === "section" ? { ...item, x: item.x + push.x, y: item.y + push.y } : item;
      const from = item.parent && before.get(item.parent.id);
      const to = item.parent && after.get(item.parent.id);
      if (!item.parent || !from || !to) return placed;
      const off = minus(minus(to, from), moved.get(item.parent.id) ?? NONE);
      return isMove(off) ? { ...placed, parent: { ...item.parent, x: item.parent.x + off.x, y: item.parent.y + off.y } } : placed;
    });
    return next.some((item, index) => item !== items[index]) ? next : items;
  };
}

export function tidyLayout<A extends AreaMembers>(input: TidyInput<A>, unit: TidyUnit): Tidied {
  const { graph, saved, inArea, sizes, areas, areasOf, projectFrames, headWidths } = input;
  const auto = autoLayout(graph, { sizes, byProject: projectFrames, areasOf, headWidths });
  const drawing = { graph, sizes, areas, projectFrames, headWidths };
  const look = (spots: Record<string, Point>, items: readonly SketchItem[]) => {
    const { positions, anchors } = resolveLayout(auto, spots, inArea);
    return { positions, frames: frameRects({ ...drawing, positions, anchorOf: (id) => anchors.get(id) ?? NONE, ...drawingReachOf(items) }) };
  };
  const settled = (spots: Record<string, Point>, items: readonly SketchItem[], lead: string[]) => {
    const result = settleLayout({ ...drawing, auto, saved: spots, inArea, ...drawingReachOf(items), focus: { lead } });
    return { pushed: result.pushed, spots: { ...spots, ...Object.fromEntries(missingPins(spots, result.positions, result.anchors, inArea)) } };
  };

  const items = [...input.items];
  const base = settled(saved, items, []).spots;
  const now = look(base, items);
  const unchanged: Tidied = { positions: base, carry: (current) => current, laidOut: new Set() };
  const shown = resolveTree(items, { frames: [], origins: now.frames.origins });
  const sizeOf = boxSizeOf(graph, sizes);
  const boxRect = (id: string) => nodeRect(now.positions.get(id) ?? NONE, sizeOf(id));
  const drawnAt = (ids: string[]) => ids.filter((id) => now.positions.has(id));

  const next: Record<string, Point> = { ...base };
  const moved = new Map<string, Point>();
  const drift = new Map<string, Point>();
  const move = (ids: string[], by: Point) => {
    if (!isMove(by)) return;
    ids.forEach((id) => {
      const from = next[id];
      if (from) next[id] = { x: from.x + by.x, y: from.y + by.y };
      if (now.frames.origins.has(id)) moved.set(id, by);
    });
  };

  const cards = drawnAt([...graph.conductors.map((node) => node.id), ...(graph.sia ? [graph.sia.id] : [])]);
  const clusterIds = (cluster: GraphCluster) => [cluster.id, ...cluster.nodeIds];
  const ridersOf = (rect: Rect, among: string[]) => among.filter((id) => centerIn(rect, boxRect(id)));
  const worktreeBlocks = (clusters: GraphCluster[], sias: string[]) =>
    clusters.flatMap((cluster) => {
      const rect = now.frames.clusters.get(cluster.id);
      if (!rect) return [];
      const riders = ridersOf(rect, sias);
      return [{ frame: cluster.id, rect: unionRect([rect, ...riders.map(boxRect)]) ?? rect, ids: [...clusterIds(cluster), ...riders] }];
    });
  const joined = (frames: Array<Block & { frame: string }>): Block[] => {
    const reach = drawingReachOf(items).groups.map((group) => {
      const corner = now.frames.origins.get(group.anchor);
      return { frames: group.frames, rect: corner ? { ...group.offset, x: corner.x + group.offset.x, y: corner.y + group.offset.y } : null };
    });
    const together = reach.reduce<Array<{ frames: string[]; rects: Rect[] }>>((groups, { frames: held, rect }) => {
      const here = held.filter((id) => frames.some((entry) => entry.frame === id));
      if (!rect || here.length === 0) return groups;
      const touching = groups.filter((group) => group.frames.some((id) => here.includes(id)));
      const merged = { frames: [...new Set([...touching.flatMap((group) => group.frames), ...here])], rects: [...touching.flatMap((group) => group.rects), rect] };
      return [...groups.filter((group) => !touching.includes(group)), merged];
    }, []);
    return frames.flatMap((entry): Block[] => {
      const group = together.find((candidate) => candidate.frames.includes(entry.frame));
      if (!group) return [entry];
      const members = frames.filter((other) => group.frames.includes(other.frame));
      if (members[0] !== entry) return [];
      return [{ rect: unionRect([...group.rects, ...members.map((member) => member.rect)]) ?? entry.rect, ids: [...new Set(members.flatMap((member) => member.ids))] }];
    });
  };
  const looseSections = (frame: string | null, boxes: string[]) =>
    shown
      .flatMap((item) => {
        if (item.kind !== "section" || (item.holds?.length ?? 0) > 0 || (item.parent?.id ?? null) !== frame) return [];
        const rect: Rect = { x: item.x, y: item.y, w: item.w, h: item.h };
        return [{ id: item.id, rect, ids: boxes.filter((id) => centerIn(rect, boxRect(id))) }];
      })
      .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const lineUp = (blocks: Block[], columns: number, gap: number, at: Point): Rect[] =>
    flowRows(blocks.map((block) => block.rect), columns, gap).spots.map((spot, index) => {
      const block = blocks[index]!;
      const to = { x: at.x + spot.x, y: at.y + spot.y };
      move(block.ids, minus(to, block.rect));
      return { ...block.rect, ...to };
    });
  const giveWay = (loose: Array<Block & { id?: string }>, taken: Rect[], gap: number) =>
    loose.reduce((all, block) => {
      if (!all.some((rect) => intersects(rect, block.rect))) return [...all, block.rect];
      const spot = freeSpot(block.rect, all, gap, true);
      const by = minus(spot, block.rect);
      move(block.ids, by);
      if (block.id !== undefined) drift.set(block.id, by);
      return [...all, { ...block.rect, ...spot }];
    }, taken);
  const withoutSeated = (ids: string[], sections: Block[]) => ids.filter((id) => !sections.some((section) => section.ids.includes(id)));

  const finish = (lead: string[], laidOut: ReadonlySet<string> = new Set()): Tidied => {
    const placed = look(next, items);
    const first = carryDrawings(now.frames.origins, placed.frames.origins, moved, drift);
    const carried = first(items);
    const { pushed, spots } = settled(next, carried, lead);
    const second = carryDrawings(placed.frames.origins, look(spots, carried).frames.origins, pushed, new Map());
    return { positions: spots, carry: (current) => second(first(current)), laidOut };
  };

  if (unit.kind === "canvas") {
    const projects = now.frames.projects.filter((project) => project.repo !== "");
    const frames = projectFrames
      ? projects.map((project) => ({
          frame: projectKey(project.repo),
          rect: project.rect,
          ids: [...new Set([projectKey(project.repo), ...project.conductorIds, ...project.clusters.flatMap(clusterIds), ...ridersOf(project.rect, cards)])],
        }))
      : worktreeBlocks(graph.clusters, cards);
    const blocks = joined(frames);
    const corner = unionRect(blocks.map((block) => block.rect));
    if (!corner) return unchanged;
    const riding = new Set(blocks.flatMap((block) => block.ids));
    const free = cards.filter((id) => !riding.has(id));
    const sections = looseSections(null, free);
    const gap = projectFrames ? PROJECT_GAP : CLUSTER_GAP;
    const columns = projectFrames ? PROJECT_COLUMNS : GRID_COLUMNS;
    const { w, h } = flowRows(blocks.map((block) => block.rect), columns, gap);
    const inTheWay = [...sections.map((section) => section.rect), ...withoutSeated(free, sections).map(boxRect)];
    lineUp(blocks, columns, gap, freeSpot({ x: corner.x, y: corner.y, w, h }, inTheWay, gap, true));
    return finish([]);
  }

  if (unit.kind === "project") {
    const key = projectKey(unit.repo);
    const project = now.frames.projects.find((entry) => entry.repo === unit.repo);
    if (!project) return unchanged;
    const sessions = drawnAt(project.conductorIds);
    const worktrees = joined(worktreeBlocks(project.clusters, sessions));
    const riding = new Set(worktrees.flatMap((block) => block.ids));
    const own = sessions.filter((id) => !riding.has(id));
    const sections = looseSections(key, own);
    const sias = withoutSeated(own, sections).map((id): Block => ({ rect: boxRect(id), ids: [id] }));
    if (worktrees.length + sias.length === 0) return unchanged;
    const at = { x: project.rect.x + PROJECT_PAD, y: project.rect.y + PROJECT_HEAD };
    const top = lineUp(sias, MAX_COLUMNS, CLUSTER_GAP, at);
    const bottom = unionRect(top);
    const rows = lineUp(worktrees, worktreeColumns(worktrees.length), CLUSTER_GAP, { x: at.x, y: bottom ? bottom.y + bottom.h + CLUSTER_GAP : at.y });
    giveWay(sections, [...top, ...rows], CLUSTER_GAP);
    next[key] = { x: project.rect.x, y: project.rect.y };
    return finish([key]);
  }

  const cluster = graph.clusters.find((entry) => entry.id === unit.id);
  const rect = now.frames.clusters.get(unit.id);
  if (!cluster || !rect) return unchanged;
  const loose = splitByArea(drawnAt(cluster.nodeIds).map((id) => ({ id })), areasOf(cluster.worktree.worktreeId)).unassigned.map((entry) => entry.id);
  const sections = looseSections(cluster.id, loose);
  const free = withoutSeated(loose, sections);
  if (free.length === 0) return unchanged;
  const alone = autoLayout({ ...graph, clusters: [{ ...cluster, nodeIds: free }], conductors: [], projects: [], sia: null }, { sizes, headWidths });
  const corner = alone.anchors.get(cluster.id) ?? NONE;
  free.forEach((id) => {
    const spot = alone.positions.get(id);
    if (spot) next[id] = { x: rect.x + spot.x - corner.x, y: rect.y + spot.y - corner.y };
  });
  next[cluster.id] = { x: rect.x, y: rect.y };
  const placed = look(next, items);
  const boxes = free.map((id) => nodeRect(placed.positions.get(id) ?? NONE, sizeOf(id)));
  const areaRects = placed.frames.areas.filter((entry) => entry.clusterId === cluster.id).map((entry) => entry.rect);
  giveWay(sections, [...boxes, ...areaRects], NODE_GAP);
  return finish([cluster.id], new Set(free));
}
