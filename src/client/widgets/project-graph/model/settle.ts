import type { SketchItem } from "@/common/sketch/types";
import { resolveLayout } from "./canvasState";
import { rebaseDrawings } from "./drawings";
import { boxSizeOf, drawingReachOf, frameRects, type AreaMembers, type FrameExtents, type ProjectFrameRect, type SectionGroup } from "./frames";
import { projectKey, type GraphCluster, type ProjectGraph } from "./graph";
import { areaKey, CLUSTER_GAP, CONDUCTOR_GAP, intersects, MAX_COLUMNS, NODE_GAP, NODE_H, nodeRect, PROJECT_GAP, PROJECT_HEAD, PROJECT_PAD, unionRect, type AutoLayout, type HeadWidths, type Point, type Rect, type Sizes } from "./layout";
import { freeBelow, freeSpot, separate } from "./placement";

/** What just changed: `lead` keeps its frame where it is, `yielding` is the frame that makes room. */
export interface SettleFocus {
  lead?: readonly string[];
  yielding?: readonly string[];
  was?: ReadonlyMap<string, Rect>;
}

export interface SettleInput<A extends AreaMembers> {
  graph: ProjectGraph;
  auto: AutoLayout;
  saved: Record<string, Point>;
  /** Where a person asked for a box that has no saved spot yet, such as a right-click that started it. */
  requested?: Record<string, Point>;
  inArea: ReadonlySet<string>;
  sizes: Sizes;
  areas: ReadonlyArray<A>;
  projectFrames: boolean;
  headWidths?: HeadWidths;
  /** How far the sections drawn in each frame reach; a frame grows to wrap them. */
  extents?: FrameExtents;
  /** Sections holding frames: they keep together with the frames they hold when frames make room. */
  groups?: ReadonlyArray<SectionGroup>;
  focus?: SettleFocus;
  drawings?: readonly SketchItem[];
  collide?: boolean;
}

export interface Settled {
  positions: Map<string, Point>;
  anchors: Map<string, Point>;
  /** Spots that differ from the saved-or-auto ones, to save so the next draw finds them. */
  changed: Map<string, Point>;
  drawings: SketchItem[];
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
  section?: true;
  grouped?: true;
  home?: Point;
  was?: Rect;
  grown?: true;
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
export function settleLayout<A extends AreaMembers>({ graph, auto, saved, requested = {}, inArea, sizes, areas, projectFrames, headWidths = {}, extents, groups = [], focus = {}, drawings, collide = false }: SettleInput<A>): Settled {
  const drawn = { items: [...(drawings ?? [])] };
  const reach = () => (drawings ? drawingReachOf(drawn.items) : { groups, ...(extents ? { extents } : {}) });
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
  const geometry = () => frameRects({ graph, positions, anchorOf: (id) => anchors.get(id) ?? { x: 0, y: 0 }, sizes, areas, projectFrames, headWidths, ...reach() });
  const moveBy = (ids: string[], dx: number, dy: number) =>
    ids.forEach((id) => {
      const point = positions.get(id);
      if (point) positions.set(id, { x: point.x + dx, y: point.y + dy });
      const anchor = anchors.get(id);
      if (anchor) anchors.set(id, { x: anchor.x + dx, y: anchor.y + dy });
    });

  /** Started from a right-click and not saved yet: it goes where the click was. */
  const asked = (id: string) => !placed(id) && requested[id] !== undefined && positions.has(id);
  Object.keys(requested).filter(asked).forEach((id) => positions.set(id, requested[id]!));

  const areaRects = geometry().areas;
  const isShell = (id: string) => graph.nodes.get(id)?.kind === "shell";
  const openerOf = new Map(graph.edges.filter((edge) => edge.toShell && edge.kind === "delegate").map((edge) => [edge.to, edge.from]));
  graph.clusters.forEach((cluster) => {
    const ids = loose(cluster);
    const settledIn = ids.some(placed);
    if (!settledIn && !ids.some(asked)) return;
    const taken = [...ids.filter(placed).map(boxRect), ...areaRects.filter((entry) => entry.clusterId === cluster.id).map((entry) => entry.rect)];
    // Sessions make the rows; terminals hang under whoever opened them and stay out of the rows.
    const rows = ids.filter((id) => placed(id) && !isShell(id)).map(boxRect);
    const nextInRows = (id: string): Point => {
      const size = sizeOf(id);
      const bottomTop = Math.max(...rows.map((rect) => rect.y));
      const bottomRow = rows.filter((rect) => Math.abs(rect.y - bottomTop) < NODE_H / 2);
      if (bottomRow.length < MAX_COLUMNS) {
        const beside = { x: Math.max(...bottomRow.map((rect) => rect.x + rect.w)) + NODE_GAP, y: Math.min(...bottomRow.map((rect) => rect.y)), ...size };
        const clear = freeSpot(beside, taken, NODE_GAP);
        if (clear.x === beside.x && clear.y === beside.y) return clear;
      }
      const left = Math.min(...rows.map((rect) => rect.x));
      const bottom = Math.max(...rows.map((rect) => rect.y + rect.h));
      return freeBelow({ x: left, y: bottom + NODE_GAP, ...size }, taken, NODE_GAP);
    };
    ids
      .filter((id) => !placed(id) && (settledIn || asked(id)))
      .sort((a, b) => Number(isShell(a)) - Number(isShell(b)))
      .forEach((id) => {
        const opener = openerOf.get(id);
        const under = !asked(id) && opener && ids.includes(opener) ? boxRect(opener) : null;
        const spot = asked(id)
          ? freeSpot(boxRect(id), taken, NODE_GAP)
          : under
            ? freeBelow({ ...sizeOf(id), x: under.x, y: under.y + under.h + NODE_GAP }, taken, NODE_GAP)
            : rows.length > 0
              ? nextInRows(id)
              : freeSpot(boxRect(id), taken, NODE_GAP);
        positions.set(id, spot);
        taken.push(boxRect(id));
        if (!asked(id) && !under && !isShell(id)) rows.push(boxRect(id));
      });
  });

  const looseSections = (host: string | null): Item[] => {
    const corner = host === null ? null : geometry().origins.get(host);
    return drawn.items.flatMap((item) => {
      if (item.kind !== "section" || (item.holds?.length ?? 0) > 0 || (item.parent?.id ?? null) !== host) return [];
      const at = item.parent && corner ? { x: item.x + corner.x - item.parent.x, y: item.y + corner.y - item.parent.y } : { x: item.x, y: item.y };
      return [{ id: item.id, rect: { ...at, w: item.w, h: item.h }, members: [], inside: [], frame: true, section: true }];
    });
  };
  const wrapHeld = () => {
    if (!collide) return;
    const { clusters, projects, origins } = geometry();
    const rectOf = (id: string) => clusters.get(id) ?? projects.find((project) => projectKey(project.repo) === id)?.rect;
    drawn.items = drawn.items.map((item) => {
      const held = item.kind === "section" ? (item.holds ?? []).flatMap((id) => rectOf(id) ?? []) : [];
      const corner = item.parent && origins.get(item.parent.id);
      const inner = unionRect(held);
      if (item.kind !== "section" || !item.parent || !corner || !inner) return item;
      const shift = { x: corner.x - item.parent.x, y: corner.y - item.parent.y };
      const now = { x: item.x + shift.x, y: item.y + shift.y };
      const left = inner.x < now.x ? inner.x - PROJECT_PAD : now.x;
      const top = inner.y < now.y ? inner.y - PROJECT_HEAD : now.y;
      const right = inner.x + inner.w > now.x + item.w ? inner.x + inner.w + PROJECT_PAD : now.x + item.w;
      const bottom = inner.y + inner.h > now.y + item.h ? inner.y + inner.h + PROJECT_PAD : now.y + item.h;
      if (left === now.x && top === now.y && right === now.x + item.w && bottom === now.y + item.h) return item;
      return { ...item, x: left - shift.x, y: top - shift.y, w: right - left, h: bottom - top };
    });
  };
  const clusterPlaced = (cluster: GraphCluster) => placed(cluster.id) || loose(cluster).some(placed);
  const membersOf = (cluster: GraphCluster) => [cluster.id, ...areaKeysOf(cluster.id), ...cluster.nodeIds];
  /** Each new 시아 to the right of the rightmost box in `row`, top-aligned with it. */
  const lineUp = (fresh: string[], row: Rect[], gap: number) =>
    fresh.reduce((last, id) => {
      positions.set(id, { x: last.x + last.w + gap, y: last.y });
      return boxRect(id);
    }, row.reduce((right, rect) => (rect.x + rect.w > right.x + right.w ? rect : right)));
  const freshOf = (ids: string[]) => ids.filter((id) => !placed(id) && !asked(id) && positions.has(id));
  /**
   * A project's new 시아 join its row of 시아. The first one goes above its placed worktrees, lined up
   * with their left edge; no box moves, the frame grows up to hold her.
   */
  const placeConductors = (ids: string[], clusters: GraphCluster[]) => {
    const fresh = freshOf(ids);
    if (fresh.length === 0) return;
    const row = ids.filter(placed).map(boxRect);
    if (row.length > 0) return lineUp(fresh, row, NODE_GAP);
    const rects = geometry().clusters;
    const content = unionRect(clusters.filter(clusterPlaced).flatMap((cluster) => rects.get(cluster.id) ?? []));
    if (!content) return;
    const [first, ...rest] = fresh;
    positions.set(first!, { x: content.x, y: content.y - sizeOf(first!).h - CONDUCTOR_GAP / 2 });
    lineUp(rest, [boxRect(first!)], NODE_GAP);
  };
  if (projectFrames) {
    graph.projects.forEach((project) => {
      if (project.repo !== "") return placeConductors(project.conductorIds, graph.clusters.filter((cluster) => cluster.worktree.repo === project.repo));
      // 시아 outside every project line up to the right of the centre 시아.
      const fresh = freshOf(project.conductorIds);
      const row = [...project.conductorIds.filter(placed), ...(graph.sia && placed(graph.sia.id) ? [graph.sia.id] : [])].map(boxRect);
      if (fresh.length > 0 && row.length > 0) lineUp(fresh, row, PROJECT_GAP);
    });
  } else placeConductors(graph.conductors.map((node) => node.id), graph.clusters);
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
        const y = freeBelow({ ...rect, x: content.x, y: bottom + CLUSTER_GAP }, looseSections(projectFrames ? projectKey(cluster.worktree.repo) : null).map((item) => item.rect), CLUSTER_GAP).y;
        moveBy(membersOf(cluster), content.x - rect.x, y - rect.y);
        return y + rect.h;
      }, content.y + content.h);
  };
  if (projectFrames) [...new Set(graph.clusters.map((cluster) => cluster.worktree.repo))].forEach((repo) => stackNew(graph.clusters.filter((cluster) => cluster.worktree.repo === repo)));
  else stackNew(graph.clusters);

  const isSia = (id: string) => Boolean(graph.nodes.get(id)?.agent.orchestration?.conductor) || graph.sia?.id === id;
  /** A frame a person just dropped, or the frame of a box they just dropped (a 시아 dropped in a frame moves no frame). */
  const justDropped = (item: Item) => yielding.has(item.id) || item.inside.some((id) => yielding.has(id) && !isSia(id));
  const boxItem = (id: string): Item => ({ id, rect: boxRect(id), members: [id], inside: [], frame: false });
  const clusterItem = (cluster: GraphCluster, rect: Rect): Item => ({
    id: cluster.id,
    rect,
    members: membersOf(cluster),
    inside: loose(cluster),
    frame: true,
  });
  const projectItem = (project: ProjectFrameRect): Item => ({
    id: projectKey(project.repo),
    rect: project.rect,
    members: [projectKey(project.repo), ...project.conductorIds, ...project.clusters.flatMap(membersOf)],
    inside: [...project.conductorIds, ...project.clusters.flatMap((cluster) => [cluster.id, ...loose(cluster)])],
    frame: true,
  });
  const rank = (item: Item) => {
    if (item.grown) return KEEPS;
    if (yielding.has(item.id)) return MAKES_ROOM;
    if (item.section) return lead.has(item.id) ? KEEPS : PLACED;
    if (lead.has(item.id) || item.inside.some((id) => lead.has(id) || yielding.has(id))) return KEEPS;
    if (!placed(item.id) && !item.inside.some(placed)) return NEW;
    return item.inside.some((id) => !placed(id)) ? KEEPS : PLACED;
  };
  const dropOrigins = geometry().origins;
  const stayed = new Set(
    reach().groups.flatMap((group) => {
      const was = focus.was?.get(group.id);
      const corner = dropOrigins.get(group.anchor);
      return was && corner && Math.hypot(corner.x + group.offset.x - was.x, corner.y + group.offset.y - was.y) < 0.5 ? [group.id] : [];
    }),
  );
  /** The frames a section holds make room, and are made room for, as one block with the section. */
  const grouped = (all: Item[]): Item[] => {
    const held = reach().groups;
    const corners = held.length > 0 ? geometry().origins : new Map<string, Point>();
    return held.reduce((current, group) => {
      const held = current.filter((item) => item.frame && group.frames.includes(item.id));
      const first = held[0];
      const corner = corners.get(group.anchor);
      // The section moves with the frame it is kept by; a block without that frame would push away from a section that never follows it.
      if (!first || !corner || !held.some((item) => item.id === group.anchor)) return current;
      const section = { ...group.offset, x: corner.x + group.offset.x, y: corner.y + group.offset.y };
      const riders = current.filter((item) => !item.frame && within({ x: item.rect.x + item.rect.w / 2, y: item.rect.y + item.rect.h / 2 }, section));
      const block: Item = {
        id: held.find((item) => yielding.has(item.id))?.id ?? first.id,
        rect: unionRect([section, ...held.map((item) => item.rect)]) ?? first.rect,
        members: [...held, ...riders].flatMap((item) => item.members),
        inside: [...held.map((item) => item.id), ...held.flatMap((item) => item.inside)],
        frame: true,
        grouped: true,
      };
      const before = unionRect([group.id, ...held.map((item) => item.id)].flatMap((id) => focus.was?.get(id) ?? []));
      if (before) block.was = before;
      const kept = held.find((item) => yielding.has(item.id));
      const at = kept && focus.was?.get(kept.id);
      if (kept && stayed.has(group.id)) block.grown = true;
      if (kept && at) block.home = { x: block.rect.x + at.x - kept.rect.x, y: block.rect.y + at.y - kept.rect.y };
      return [...current.filter((item) => !held.includes(item) && !riders.includes(item)), block];
    }, all);
  };
  const pushed = new Map<string, Point>();
  const isFrame = (id: string) => id.startsWith(projectKey("")) || graph.clusters.some((cluster) => cluster.id === id);
  const push = (item: Item, dx: number, dy: number) => {
    moveBy(item.members, dx, dy);
    item.members.filter(isFrame).forEach((id) => pushed.set(id, { x: (pushed.get(id)?.x ?? 0) + dx, y: (pushed.get(id)?.y ?? 0) + dy }));
  };
  const settleLevel = (given: Item[], gap: number, floor?: Point) => {
    const before = collide ? geometry().origins : null;
    const drift = new Map<string, Point>();
    pushed.clear();
    const all = grouped(given);
    // A 시아 may sit inside a frame, and a frame growing around her leaves her there. Only a frame a person drops onto
    // her makes room, and she never moves for it.
    const dropped = all.filter((item) => item.frame && justDropped(item)).map((item) => item.rect);
    const items = all.filter((item) => item.frame || (!lead.has(item.id) && dropped.some((rect) => intersects(rect, item.rect))));
    const ordered = items
      .map((item, index) => ({ item, index, rank: rank(item) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((entry) => entry.item);
    const cornerBefore = (id: string): Point | undefined => {
      const rect = focus.was?.get(id);
      return rect && { x: rect.x, y: rect.y };
    };
    const wasAt = (item: Item) => item.was ?? focus.was?.get(item.id);
    const overBefore = (item: Item) => {
      const own = item.section && !lead.has(item.id) && !yielding.has(item.id) ? wasAt(item) : undefined;
      if (!own) return undefined;
      return new Set(ordered.flatMap((other) => {
        const rect = wasAt(other);
        return rect && intersects(own, rect) ? [other.id] : [];
      }));
    };
    const moved = separate(
      // Only what grew or was just dropped holds its spot; anything placed makes room once crowded, moving right or down.
      // A frame a person just dropped makes room the nearest way instead.
      ordered.map((item) => ({ ...item, fixed: rank(item) === KEEPS || !item.frame, placed: rank(item) === PLACED, forward: rank(item) !== MAKES_ROOM, home: rank(item) === MAKES_ROOM ? (item.home ?? cornerBefore(item.id)) : undefined, floor: item.section || item.grouped ? floor : undefined, over: overBefore(item) })),
      gap,
    );
    ordered.forEach((item) => {
      const to = moved.get(item.id);
      if (!to) return;
      if (item.section) {
        drift.set(item.id, { x: to.x - item.rect.x, y: to.y - item.rect.y });
        moveBy(item.members, to.x - item.rect.x, to.y - item.rect.y);
      } else push(item, to.x - item.rect.x, to.y - item.rect.y);
    });
    if (before) drawn.items = rebaseDrawings(before, geometry().origins, pushed, drift)(drawn.items);
  };
  const centreSia = graph.sia && positions.has(graph.sia.id) ? [graph.sia.id] : [];
  /** 시아 put down inside a frame ride along with it: each frame item takes the boxes whose centre lies in it. */
  const withRiders = (frames: Item[], boxes: string[]): Item[] => {
    const centre = (id: string) => {
      const rect = boxRect(id);
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
    };
    // A frame a person just dropped onto a 시아 takes no one and moves off her; one she was carried in with keeps her.
    const corners = geometry().origins;
    const dropped = reach().groups.flatMap(({ id, anchor, offset, frames: held }) => {
      const corner = corners.get(anchor);
      return corner && !stayed.has(id) && held.some((frame) => yielding.has(frame)) ? [{ ...offset, x: corner.x + offset.x, y: corner.y + offset.y }] : [];
    });
    const inDropped = (id: string) => lead.has(id) && dropped.some((rect) => within(centre(id), rect));
    const holder = (id: string) => inDropped(id) ? undefined : [...frames].sort((a, b) => Number(Boolean(b.section)) - Number(Boolean(a.section))).find((frame) => (frame.section || (id !== graph.sia?.id && (lead.has(id) || !justDropped(frame)))) && within(centre(id), frame.rect));
    const riders = new Map(boxes.map((id) => [id, holder(id)]));
    return [
      ...frames.map((frame) => {
        const own = boxes.filter((id) => riders.get(id) === frame && !frame.members.includes(id));
        return own.length > 0 ? { ...frame, members: [...frame.members, ...own] } : frame;
      }),
      ...boxes.filter((id) => !riders.get(id)).map(boxItem),
    ];
  };

  const partHeld = () => {
    if (!collide) return;
    reach().groups.forEach((group) => {
      const { clusters, projects, origins } = geometry();
      if (group.frames.length < 2 || !group.frames.some((id) => yielding.has(id)) || !stayed.has(group.id)) return;
      const held = withRiders(
        group.frames.flatMap((id) => {
          const cluster = graph.clusters.find((entry) => entry.id === id);
          const rect = clusters.get(id);
          const project = projects.find((entry) => projectKey(entry.repo) === id);
          return cluster && rect ? [clusterItem(cluster, rect)] : project ? [projectItem(project)] : [];
        }),
        graph.conductors.map((node) => node.id).filter((id) => positions.has(id)),
      )
        .filter((item) => item.frame)
        .sort((a, b) => Number(yielding.has(a.id)) - Number(yielding.has(b.id)));
      const moved = separate(
        held.map((item) => ({ ...item, fixed: !yielding.has(item.id) })),
        group.anchor.startsWith(projectKey("")) ? PROJECT_GAP : CLUSTER_GAP,
      );
      if (moved.size === 0) return;
      pushed.clear();
      held.forEach((item) => {
        const to = moved.get(item.id);
        if (to) push(item, to.x - item.rect.x, to.y - item.rect.y);
      });
      const by = pushed.get(group.anchor);
      drawn.items = rebaseDrawings(origins, geometry().origins, pushed)(drawn.items).map((item) =>
        by && item.id === group.id && item.parent ? { ...item, parent: { ...item.parent, x: item.parent.x + by.x, y: item.parent.y + by.y } } : item,
      );
    });
  };
  const colliding = (host: string | null) => (collide ? looseSections(host) : []);
  const floorOf = (key: string, corner: Point | undefined) => {
    const was = yielding.has(key) ? undefined : focus.was?.get(key);
    return corner && { x: Math.min(corner.x, was?.x ?? corner.x) + PROJECT_PAD, y: Math.min(corner.y, was?.y ?? corner.y) + PROJECT_HEAD };
  };
  partHeld();
  wrapHeld();
  if (projectFrames) {
    const inner = geometry();
    // Sessions outside every project (sias) get no drawn frame, so each one keeps clear of the others on its own.
    const framed = (projects: ProjectFrameRect[]) => projects.filter((project) => project.repo !== "");
    const unframed = inner.projects.filter((project) => project.repo === "").flatMap((project) => project.conductorIds.filter((id) => positions.has(id)));
    framed(inner.projects).forEach((project) =>
      settleLevel(
        withRiders(
          [
            ...project.clusters.flatMap((cluster) => {
              const rect = inner.clusters.get(cluster.id);
              return rect ? [clusterItem(cluster, rect)] : [];
            }),
            ...colliding(projectKey(project.repo)),
          ],
          project.conductorIds.filter((id) => positions.has(id)),
        ),
        CLUSTER_GAP,
        floorOf(projectKey(project.repo), inner.origins.get(projectKey(project.repo))),
      ),
    );
    wrapHeld();
    settleLevel(withRiders([...framed(geometry().projects).map(projectItem), ...colliding(null)], [...unframed, ...centreSia]), PROJECT_GAP);
    // A frame with something in it is drawn around that, not at its anchor; the anchor follows, so the frame keeps its corner once it is empty.
    const settledFrames = geometry();
    settledFrames.projects.forEach((project) => {
      const key = projectKey(project.repo);
      anchors.set(key, settledFrames.origins.get(key) ?? { x: project.rect.x, y: project.rect.y });
    });
  } else {
    const frames = geometry();
    settleLevel(
      withRiders(
        [
          ...graph.clusters.flatMap((cluster) => {
            const rect = frames.clusters.get(cluster.id);
            return rect ? [clusterItem(cluster, rect)] : [];
          }),
          ...colliding(null),
        ],
        [...graph.conductors.map((node) => node.id).filter((id) => positions.has(id)), ...centreSia],
      ),
      CLUSTER_GAP,
    );
  }

  const same = (a: Point | undefined, b: Point) => a !== undefined && a.x === b.x && a.y === b.y;
  const changed = new Map<string, Point>([
    ...[...positions].filter(([id, point]) => !inArea.has(id) && !same(resolved.positions.get(id), point)),
    ...[...anchors].filter(([id, point]) => !id.startsWith(areaKey("")) && !same(resolved.anchors.get(id), point)),
  ]);
  return { positions, anchors, changed, drawings: drawn.items };
}

/**
 * Every box and frame drawn at a spot that is not saved yet. Saving them pins the canvas: the next
 * draw puts them back exactly there, however the auto layout shifts when items come or go. Boxes in
 * an area and area headers stay out — their area lays them out.
 */
const within = (point: Point, rect: Rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;

export function missingPins(saved: Record<string, Point>, positions: ReadonlyMap<string, Point>, anchors: ReadonlyMap<string, Point>, inArea: ReadonlySet<string>): Map<string, Point> {
  const unsaved = ([id, point]: [string, Point]) => saved[id]?.x !== point.x || saved[id]?.y !== point.y;
  return new Map([
    ...[...positions].filter(([id]) => !inArea.has(id)).filter(unsaved),
    ...[...anchors].filter(([id]) => !id.startsWith(areaKey(""))).filter(unsaved),
  ]);
}
