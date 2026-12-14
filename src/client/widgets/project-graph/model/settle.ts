import { resolveLayout } from "./canvasState";
import { boxSizeOf, frameRects, type AreaMembers, type ProjectFrameRect } from "./frames";
import { projectKey, type GraphCluster, type ProjectGraph } from "./graph";
import { areaKey, CLUSTER_GAP, NODE_GAP, nodeRect, PROJECT_GAP, unionRect, type AutoLayout, type HeadWidths, type Point, type Rect, type Sizes } from "./layout";
import { freeSpot, separate } from "./placement";

/** What just changed: `lead` keeps its frame where it is, `yielding` is the frame that makes room. */
export interface SettleFocus {
  lead?: readonly string[];
  yielding?: readonly string[];
}

export interface SettleInput<A extends AreaMembers> {
  graph: ProjectGraph;
  auto: AutoLayout;
  saved: Record<string, Point>;
  inArea: ReadonlySet<string>;
  sizes: Sizes;
  areas: ReadonlyArray<A>;
  projectFrames: boolean;
  headWidths?: HeadWidths;
  focus?: SettleFocus;
}

export interface Settled {
  positions: Map<string, Point>;
  anchors: Map<string, Point>;
  /** Spots that differ from the saved-or-auto ones, to save so the next draw finds them. */
  changed: Map<string, Point>;
}

/** Something that sits beside its siblings: a box, a worktree frame or a project frame. */
interface Item {
  id: string;
  rect: Rect;
  /** Every id that moves with it. */
  members: string[];
  /** Ids inside it that can have a saved spot. */
  inside: string[];
  frame: boolean;
}

const KEEPS = 0;
const PLACED = 1;
const NEW = 2;
const MAKES_ROOM = 3;

/**
 * The saved-or-auto layout, where only what is being placed finds room. A new session goes to the
 * nearest clear spot beside its worktree's placed sessions, and a new worktree goes under its
 * project's placed worktrees, lined up with their left edge, so a project only grows down. Then at
 * each level — worktrees and conductors inside a project frame, then the frames themselves and 시아 —
 * the frame that grew or was just dropped keeps its spot, and only a frame that now overlaps it or
 * sits closer than the level's gap moves to the nearest clear spot, carrying everything in it. A
 * frame nothing crowds never moves.
 */
export function settleLayout<A extends AreaMembers>({ graph, auto, saved, inArea, sizes, areas, projectFrames, headWidths = {}, focus = {} }: SettleInput<A>): Settled {
  const resolved = resolveLayout(auto, saved, inArea);
  const positions = new Map(resolved.positions);
  const anchors = new Map(resolved.anchors);
  const sizeOf = boxSizeOf(graph, sizes);
  const placed = (id: string) => saved[id] !== undefined;
  const lead = new Set(focus.lead ?? []);
  const yielding = new Set(focus.yielding ?? []);
  const loose = (cluster: GraphCluster) => cluster.nodeIds.filter((id) => !inArea.has(id) && positions.has(id));
  const areaKeysOf = (id: string) => areas.filter((entry) => entry.clusterId === id).map((entry) => areaKey(entry.area.id));
  const boxRect = (id: string) => nodeRect(positions.get(id) ?? { x: 0, y: 0 }, sizeOf(id));
  const geometry = () => frameRects({ graph, positions, anchorOf: (id) => anchors.get(id) ?? { x: 0, y: 0 }, sizes, areas, projectFrames, headWidths });
  const moveBy = (ids: string[], dx: number, dy: number) =>
    ids.forEach((id) => {
      const point = positions.get(id);
      if (point) positions.set(id, { x: point.x + dx, y: point.y + dy });
      const anchor = anchors.get(id);
      if (anchor) anchors.set(id, { x: anchor.x + dx, y: anchor.y + dy });
    });

  const areaRects = geometry().areas;
  graph.clusters.forEach((cluster) => {
    const ids = loose(cluster);
    if (!ids.some(placed)) return;
    const taken = [...ids.filter(placed).map(boxRect), ...areaRects.filter((entry) => entry.clusterId === cluster.id).map((entry) => entry.rect)];
    ids
      .filter((id) => !placed(id))
      .forEach((id) => {
        const spot = freeSpot(boxRect(id), taken, NODE_GAP);
        positions.set(id, spot);
        taken.push(boxRect(id));
      });
  });

  const clusterPlaced = (cluster: GraphCluster) => placed(cluster.id) || loose(cluster).some(placed);
  /** New worktrees stack under the placed ones of their project (or of the canvas), left edges lined up. */
  const stackNew = (clusters: GraphCluster[]) => {
    const rects = geometry().clusters;
    const content = unionRect(clusters.filter(clusterPlaced).flatMap((cluster) => rects.get(cluster.id) ?? []));
    if (!content) return;
    clusters
      .filter((cluster) => !clusterPlaced(cluster))
      .reduce((bottom, cluster) => {
        const rect = rects.get(cluster.id);
        if (!rect) return bottom;
        const y = bottom + CLUSTER_GAP;
        moveBy([cluster.id, ...areaKeysOf(cluster.id), ...cluster.nodeIds], content.x - rect.x, y - rect.y);
        return y + rect.h;
      }, content.y + content.h);
  };
  if (projectFrames) [...new Set(graph.clusters.map((cluster) => cluster.worktree.repo))].forEach((repo) => stackNew(graph.clusters.filter((cluster) => cluster.worktree.repo === repo)));
  else stackNew(graph.clusters);

  const boxItem = (id: string): Item => ({ id, rect: boxRect(id), members: [id], inside: [], frame: false });
  const clusterItem = (cluster: GraphCluster, rect: Rect): Item => ({
    id: cluster.id,
    rect,
    members: [cluster.id, ...areaKeysOf(cluster.id), ...cluster.nodeIds],
    inside: loose(cluster),
    frame: true,
  });
  const projectItem = (project: ProjectFrameRect): Item => ({
    id: projectKey(project.repo),
    rect: project.rect,
    members: [projectKey(project.repo), ...project.conductorIds, ...project.clusters.flatMap((cluster) => [cluster.id, ...areaKeysOf(cluster.id), ...cluster.nodeIds])],
    inside: [...project.conductorIds, ...project.clusters.flatMap((cluster) => [cluster.id, ...loose(cluster)])],
    frame: true,
  });
  const rank = (item: Item) => {
    if (yielding.has(item.id)) return MAKES_ROOM;
    if (lead.has(item.id) || item.inside.some((id) => lead.has(id) || yielding.has(id))) return KEEPS;
    if (!placed(item.id) && !item.inside.some(placed)) return NEW;
    return item.inside.some((id) => !placed(id)) ? KEEPS : PLACED;
  };
  const settleLevel = (items: Item[], gap: number) => {
    const ordered = items
      .map((item, index) => ({ item, index, rank: rank(item) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((entry) => entry.item);
    const moved = separate(
      // Only what grew or was just dropped holds its spot; anything placed makes room once crowded.
      ordered.map((item) => ({ ...item, fixed: rank(item) === KEEPS, placed: rank(item) === PLACED })),
      gap,
    );
    ordered.forEach((item) => {
      const to = moved.get(item.id);
      if (to) moveBy(item.members, to.x - item.rect.x, to.y - item.rect.y);
    });
  };
  const siaItems = graph.sia && positions.has(graph.sia.id) ? [boxItem(graph.sia.id)] : [];

  if (projectFrames) {
    const inner = geometry();
    // Sessions outside every project (sias) get no drawn frame, so each one keeps clear of the others on its own.
    const framed = (projects: ProjectFrameRect[]) => projects.filter((project) => project.repo !== "");
    const unframed = inner.projects.filter((project) => project.repo === "").flatMap((project) => project.conductorIds.filter((id) => positions.has(id)));
    framed(inner.projects).forEach((project) =>
      settleLevel(
        [
          ...project.clusters.flatMap((cluster) => {
            const rect = inner.clusters.get(cluster.id);
            return rect ? [clusterItem(cluster, rect)] : [];
          }),
          ...project.conductorIds.filter((id) => positions.has(id)).map(boxItem),
        ],
        CLUSTER_GAP,
      ),
    );
    settleLevel([...framed(geometry().projects).map(projectItem), ...unframed.map(boxItem), ...siaItems], PROJECT_GAP);
    // A frame with something in it is drawn around that, not at its anchor; the anchor follows, so the frame keeps its corner once it is empty.
    geometry().projects.forEach((project) => anchors.set(projectKey(project.repo), { x: project.rect.x, y: project.rect.y }));
  } else {
    const frames = geometry();
    settleLevel(
      [
        ...graph.clusters.flatMap((cluster) => {
          const rect = frames.clusters.get(cluster.id);
          return rect ? [clusterItem(cluster, rect)] : [];
        }),
        ...graph.conductors.map((node) => node.id).filter((id) => positions.has(id)).map(boxItem),
        ...siaItems,
      ],
      CLUSTER_GAP,
    );
  }

  const same = (a: Point | undefined, b: Point) => a !== undefined && a.x === b.x && a.y === b.y;
  const changed = new Map<string, Point>([
    ...[...positions].filter(([id, point]) => !inArea.has(id) && !same(resolved.positions.get(id), point)),
    ...[...anchors].filter(([id, point]) => !id.startsWith(areaKey("")) && !same(resolved.anchors.get(id), point)),
  ]);
  return { positions, anchors, changed };
}

/**
 * Every box and frame drawn at a spot that is not saved yet. Saving them pins the canvas: the next
 * draw puts them back exactly there, however the auto layout shifts when items come or go. Boxes in
 * an area and area headers stay out — their area lays them out.
 */
export function missingPins(saved: Record<string, Point>, positions: ReadonlyMap<string, Point>, anchors: ReadonlyMap<string, Point>, inArea: ReadonlySet<string>): Map<string, Point> {
  const unsaved = ([id, point]: [string, Point]) => saved[id]?.x !== point.x || saved[id]?.y !== point.y;
  return new Map([
    ...[...positions].filter(([id]) => !inArea.has(id)).filter(unsaved),
    ...[...anchors].filter(([id]) => !id.startsWith(areaKey(""))).filter(unsaved),
  ]);
}
