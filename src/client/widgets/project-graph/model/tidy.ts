import { resolveTree } from "@/common/sketch/tree";
import type { SketchItem } from "@/common/sketch/types";
import { splitByArea, type SessionArea } from "@/client/entities/session-area";
import { resolveLayout } from "./canvasState";
import { isMove, minus, rebaseDrawings, replayDrawings } from "./drawings";
import { boxSizeOf, drawingReachOf, frameRects, shownRects, type AreaMembers } from "./frames";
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

const NONE: Point = { x: 0, y: 0 };
const centerIn = (outer: Rect, inner: Rect) => {
  const x = inner.x + inner.w / 2;
  const y = inner.y + inner.h / 2;
  return x >= outer.x && x <= outer.x + outer.w && y >= outer.y && y <= outer.y + outer.h;
};

export function tidyLayout<A extends AreaMembers>(input: TidyInput<A>, unit: TidyUnit): Tidied {
  const { graph, saved, inArea, sizes, areas, areasOf, projectFrames, headWidths } = input;
  const auto = autoLayout(graph, { sizes, byProject: projectFrames, areasOf, headWidths });
  const drawing = { graph, sizes, areas, projectFrames, headWidths };
  const look = (spots: Record<string, Point>, items: readonly SketchItem[]) => {
    const { positions, anchors } = resolveLayout(auto, spots, inArea);
    return { positions, frames: frameRects({ ...drawing, positions, anchorOf: (id) => anchors.get(id) ?? NONE, ...drawingReachOf(items) }) };
  };
  const settled = (spots: Record<string, Point>, items: readonly SketchItem[], lead: string[], was: ReadonlyMap<string, Rect>) => {
    const result = settleLayout({ ...drawing, auto, saved: spots, inArea, drawings: items, collide: true, focus: { lead, was } });
    return { drawings: result.drawings, spots: { ...spots, ...Object.fromEntries(missingPins(spots, result.positions, result.anchors, inArea)) } };
  };

  const untouched = settleLayout({ ...drawing, auto, saved, inArea, drawings: input.items });
  const opening = look({ ...saved, ...Object.fromEntries(missingPins(saved, untouched.positions, untouched.anchors, inArea)) }, input.items).frames;
  const start = settled(saved, input.items, unit.kind === "canvas" ? [] : [unit.kind === "project" ? projectKey(unit.repo) : unit.id], shownRects(opening, input.items));
  const items = start.drawings;
  const base = start.spots;
  const opened = replayDrawings(input.items, items);
  const now = look(base, items);
  const unchanged: Tidied = { positions: base, carry: opened, laidOut: new Set() };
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
    const first = rebaseDrawings(now.frames.origins, placed.frames.origins, moved, drift);
    const carried = first(items);
    const { drawings, spots } = settled(next, carried, lead, shownRects(now.frames, items));
    const second = replayDrawings(carried, drawings);
    return { positions: spots, carry: (current) => second(first(opened(current))), laidOut };
  };

  if (unit.kind === "canvas") {
    const projects = now.frames.projects.filter((project) => project.repo !== "");
    const members = new Set(projects.flatMap((project) => project.conductorIds));
    const order = projectFrames ? projects.map((project) => projectKey(project.repo)) : graph.clusters.map((cluster) => cluster.id);
    const frameOf = new Map(graph.clusters.flatMap((cluster) => cluster.nodeIds.map((id) => [id, projectFrames ? projectKey(cluster.worktree.repo) : cluster.id] as const)));
    const frameRect = (id: string) => now.frames.clusters.get(id) ?? projects.find((project) => projectKey(project.repo) === id)?.rect;
    const seats = new Map(
      cards.flatMap((id) => {
        if (members.has(id)) return [];
        const workers = new Set([
          ...(graph.conducted.get(id) ?? []).map((agent) => agent.id),
          ...graph.edges.flatMap((edge) => (edge.from === id ? [edge.to] : edge.to === id ? [edge.from] : [])),
        ]);
        const counts = order.map((frame) => ({ frame, count: [...workers].filter((worker) => frameOf.get(worker) === frame).length }));
        const most = counts.reduce<{ frame: string; count: number } | null>((best, entry) => (entry.count > (best?.count ?? 0) ? entry : best), null);
        const rect = most && frameRect(most.frame);
        if (!most || !rect || centerIn(rect, boxRect(id))) return [];
        const tops = graph.clusters.flatMap((cluster) => (cluster.nodeIds.some((node) => workers.has(node) && frameOf.get(node) === most.frame) ? [now.frames.clusters.get(cluster.id)?.y ?? rect.y] : []));
        return [[id, { frame: most.frame, y: Math.min(...tops) }] as const];
      }),
    );
    const roaming = cards.filter((id) => !seats.has(id));
    const frames = projectFrames
      ? projects.map((project) => ({
          frame: projectKey(project.repo),
          rect: project.rect,
          ids: [...new Set([projectKey(project.repo), ...project.conductorIds, ...project.clusters.flatMap(clusterIds), ...ridersOf(project.rect, roaming)])],
        }))
      : worktreeBlocks(graph.clusters, roaming);
    const blocks = joined(frames).map((block) => {
      const beside = [...seats].flatMap(([id, seat]) => (block.ids.includes(seat.frame) ? [{ id, y: seat.y }] : [])).sort((a, b) => a.y - b.y);
      const seated = beside.reduce<Rect[]>((above, { id, y }) => {
        const size = sizeOf(id);
        const last = above.at(-1);
        const rect = { x: block.rect.x - CLUSTER_GAP - size.w, y: Math.max(y, last ? last.y + last.h + NODE_GAP : y), ...size };
        next[id] = { x: rect.x, y: rect.y };
        return [...above, rect];
      }, []);
      return { rect: unionRect([block.rect, ...seated]) ?? block.rect, ids: [...block.ids, ...beside.map((seat) => seat.id)] };
    });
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
    const held = opening.projects.find((entry) => entry.repo === unit.repo)?.rect;
    if (!project || !held) return unchanged;
    const sessions = drawnAt(project.conductorIds);
    const worktrees = joined(worktreeBlocks(project.clusters, sessions));
    const riding = new Set(worktrees.flatMap((block) => block.ids));
    const own = sessions.filter((id) => !riding.has(id));
    const sections = looseSections(key, own);
    const sias = withoutSeated(own, sections).map((id): Block => ({ rect: boxRect(id), ids: [id] }));
    if (worktrees.length + sias.length === 0) return unchanged;
    const at = { x: held.x + PROJECT_PAD, y: held.y + PROJECT_HEAD };
    const top = lineUp(sias, MAX_COLUMNS, CLUSTER_GAP, at);
    const bottom = unionRect(top);
    const rows = lineUp(worktrees, worktreeColumns(worktrees.length), CLUSTER_GAP, { x: at.x, y: bottom ? bottom.y + bottom.h + CLUSTER_GAP : at.y });
    giveWay(sections, [...top, ...rows], CLUSTER_GAP);
    next[key] = { x: held.x, y: held.y };
    return finish([key]);
  }

  const cluster = graph.clusters.find((entry) => entry.id === unit.id);
  const rect = opening.clusters.get(unit.id);
  if (!cluster || !rect) return unchanged;
  const loose = splitByArea(drawnAt(cluster.nodeIds).map((id) => ({ id })), areasOf(cluster.worktree.worktreeId)).unassigned.map((entry) => entry.id);
  const riders = ridersOf(now.frames.clusters.get(cluster.id) ?? rect, cards);
  const sections = looseSections(cluster.id, [...loose, ...riders]);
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
  const taken = giveWay(sections, [...boxes, ...areaRects], NODE_GAP);
  const covered = withoutSeated(riders, sections).map((id): Block => ({ rect: boxRect(id), ids: [id] })).filter((block) => taken.some((other) => intersects(other, block.rect)));
  const others = [...now.frames.clusters].flatMap(([id, other]) => (id === cluster.id ? [] : [other]));
  covered.reduce((all, block) => giveWay([block], all, NODE_GAP), [...taken, ...others]);
  return finish([cluster.id], new Set(free));
}
