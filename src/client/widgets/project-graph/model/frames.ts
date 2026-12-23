import { frameExtentsOf, type FrameExtent } from "@/common/sketch/ops";
import { resolveTree, sectionHolds, type TreeFrames } from "@/common/sketch/tree";
import type { SketchItem } from "@/common/sketch/types";
import { projectKey, type GraphCluster, type ProjectGraph } from "./graph";
import { areaKey, areaRect, CLUSTER_HEAD, CLUSTER_PAD, clusterRect, EMPTY_PROJECT, nodeRect, nodeSize, PROJECT_HEAD, PROJECT_PAD, projectRect, siaSize, unionRect, type HeadWidths, type Point, type Rect, type Size, type Sizes } from "./layout";

/** An area of a worktree and the sessions shown in it. */
export interface AreaMembers {
  area: { id: string };
  clusterId: string;
  memberIds: string[];
}

export interface ProjectFrameRect {
  repo: string;
  rect: Rect;
  clusters: GraphCluster[];
  conductorIds: string[];
}

export interface FrameRects<A extends AreaMembers> {
  areas: Array<A & { rect: Rect }>;
  clusters: Map<string, Rect>;
  projects: ProjectFrameRect[];
  /** Each worktree and project frame's corner before any drawing widened it: what its drawings are placed by. */
  origins: Map<string, Point>;
}

/** Where the sections of a frame reach, by frame id, measured from the frame's own corner. */
export type FrameExtents = ReadonlyMap<string, readonly FrameExtent[]>;

/** A section holding frames: where it sits from the corner of the first frame it holds (`anchor`), and the frames. */
export interface SectionGroup {
  id: string;
  anchor: string;
  offset: Rect;
  frames: readonly string[];
}

export interface DrawingReach {
  extents: FrameExtents;
  groups: ReadonlyArray<SectionGroup>;
}

export function drawingReachOf(items: readonly SketchItem[]): DrawingReach {
  const groups = items.flatMap((item): SectionGroup[] => {
    const held = sectionHolds(item);
    const anchor = held[0];
    if (item.kind !== "section" || !anchor || item.parent?.id !== anchor) return [];
    return [{ id: item.id, anchor, offset: { x: item.x - item.parent.x, y: item.y - item.parent.y, w: item.w, h: item.h }, frames: held }];
  });
  return { extents: frameExtentsOf(items), groups };
}

export interface FrameInput<A extends AreaMembers> {
  graph: ProjectGraph;
  positions: ReadonlyMap<string, Point>;
  anchorOf: (id: string) => Point;
  sizes: Sizes;
  areas: ReadonlyArray<A>;
  /** The all-projects canvas, where every project is drawn as a frame. */
  projectFrames: boolean;
  headWidths?: HeadWidths;
  extents?: FrameExtents;
  groups?: ReadonlyArray<SectionGroup>;
}

/** A box's size: 시아 has her own, every other box its saved or default size. */
export const boxSizeOf = (graph: ProjectGraph, sizes: Sizes) => (id: string): Size =>
  graph.sia && id === graph.sia.id ? siaSize(graph.sia.ghost) : nodeSize(sizes, id);

const NO_CONDUCTORS: string[] = [];

/**
 * Where every frame is drawn: an area wraps its sessions, a worktree wraps its sessions and areas,
 * and a project frame wraps its worktrees and the conductors that work in it. An empty frame stays
 * at its anchor.
 */
export function frameRects<A extends AreaMembers>({ graph, positions, anchorOf, sizes, areas, projectFrames, headWidths = {}, extents, groups = [] }: FrameInput<A>): FrameRects<A> {
  const sizeOf = boxSizeOf(graph, sizes);
  const origins = new Map<string, Point>();
  /** A frame grown to wrap the drawings put in it, a section with the frame's padding; its corner before that is what they are placed by. */
  const reaching = (id: string, bare: Rect, pad: number, head: number, around: Rect[] = []): Rect => {
    origins.set(id, { x: bare.x, y: bare.y });
    const boxes = (extents?.get(id) ?? []).map(({ section, ...box }): Rect => {
      const rect = { ...box, x: bare.x + box.x, y: bare.y + box.y };
      return section ? { x: rect.x - pad, y: rect.y - head, w: rect.w + pad * 2, h: rect.h + head + pad } : rect;
    });
    return unionRect([bare, ...around, ...boxes]) ?? bare;
  };
  const areaRects = areas.map((entry) => ({ ...entry, rect: areaRect(entry.memberIds, positions, anchorOf(areaKey(entry.area.id)), sizes) }));
  const bareClusters = new Map(
    graph.clusters.map((cluster) => [
      cluster.id,
      clusterRect(
        cluster.id,
        cluster.nodeIds,
        positions,
        anchorOf(cluster.id),
        sizes,
        areaRects.filter((entry) => entry.clusterId === cluster.id).map((entry) => entry.rect),
        headWidths[cluster.id] ?? 0,
      ),
    ]),
  );
  const clusters = new Map([...bareClusters].map(([id, bare]) => [id, reaching(id, bare, CLUSTER_PAD, CLUSTER_HEAD)]));
  const projectAround = (repo: string, own: GraphCluster[], conductorIds: string[]): ProjectFrameRect | null => {
    const key = projectKey(repo);
    const headWidth = headWidths[key] ?? 0;
    const saved = sizes[key];
    const boxes = conductorIds.flatMap((id) => {
      const point = positions.get(id);
      return point ? [nodeRect(point, sizeOf(id))] : [];
    });
    const rectsOf = (rects: ReadonlyMap<string, Rect>) => own.flatMap((cluster) => rects.get(cluster.id) ?? []);
    const bare = projectRect([...rectsOf(bareClusters), ...boxes], headWidth, saved && { ...anchorOf(key), ...saved });
    if (!bare) return null;
    const sections = groups.flatMap(({ anchor, offset }) => {
      const corner = own.some((cluster) => cluster.id === anchor) ? origins.get(anchor) : undefined;
      return corner ? [{ ...offset, x: corner.x + offset.x, y: corner.y + offset.y }] : [];
    });
    const wrapped = projectRect([...rectsOf(clusters), ...boxes, ...sections]);
    return { repo, rect: reaching(key, bare, PROJECT_PAD, PROJECT_HEAD, wrapped ? [wrapped] : []), clusters: own, conductorIds };
  };
  const emptyProject = (repo: string): ProjectFrameRect => {
    const key = projectKey(repo);
    const bare = { ...anchorOf(key), ...EMPTY_PROJECT, w: Math.max(EMPTY_PROJECT.w, headWidths[key] ?? 0) };
    return { repo, rect: reaching(key, bare, PROJECT_PAD, PROJECT_HEAD), clusters: [], conductorIds: NO_CONDUCTORS };
  };
  const clustersOf = (repo: string) => graph.clusters.filter((cluster) => cluster.worktree.repo === repo);
  const projects: ProjectFrameRect[] = !projectFrames
    ? []
    : graph.projects.length > 0
      ? graph.projects.map((project) => projectAround(project.repo, clustersOf(project.repo), project.conductorIds) ?? { ...emptyProject(project.repo), conductorIds: project.conductorIds })
      : [...new Set(graph.clusters.map((cluster) => cluster.worktree.repo))].flatMap((repo) => projectAround(repo, clustersOf(repo), NO_CONDUCTORS) ?? []);
  return { areas: areaRects, clusters, projects, origins };
}

export function shownRects<A extends AreaMembers>(frames: FrameRects<A>, items: readonly SketchItem[]): Map<string, Rect> {
  return new Map<string, Rect>([
    ...frames.clusters,
    ...frames.projects.map((project) => [projectKey(project.repo), project.rect] as const),
    ...resolveTree([...items], { frames: [], origins: frames.origins }).flatMap((item) => (item.kind === "section" ? [[item.id, { x: item.x, y: item.y, w: item.w, h: item.h }] as const] : [])),
  ]);
}

export function keepingCorners<A extends AreaMembers>(now: FrameRects<A>, before: FrameRects<A>, moving: ReadonlySet<string>): FrameRects<A> {
  const held = (id: string, rect: Rect): Rect => {
    const was = moving.has(id) ? undefined : (before.clusters.get(id) ?? before.projects.find((project) => projectKey(project.repo) === id)?.rect);
    return (was && unionRect([rect, { x: was.x, y: was.y, w: 0, h: 0 }])) ?? rect;
  };
  return {
    ...now,
    clusters: new Map([...now.clusters].map(([id, rect]) => [id, held(id, rect)])),
    projects: now.projects.map((project) => ({ ...project, rect: held(projectKey(project.repo), project.rect) })),
  };
}

/** The frames the canvas's memos and drawings can sit in: each worktree (in its project frame) and each project frame. */
type SketchFrameSource = Pick<FrameRects<AreaMembers>, "clusters" | "projects" | "origins">;

/** The frames the sketch tree places drawings by; `bare` is the same layout without the drawings, each frame's own body. */
export function sketchFramesOf({ clusters, projects, origins }: SketchFrameSource, bare?: SketchFrameSource): TreeFrames {
  const projectOf = new Map(projects.flatMap((project) => (project.repo === "" ? [] : project.clusters.map((cluster): [string, string] => [cluster.id, projectKey(project.repo)]))));
  const bodyOf = (id: string) => {
    const body = bare?.clusters.get(id) ?? bare?.projects.find((project) => projectKey(project.repo) === id)?.rect;
    return body ? { body } : {};
  };
  const innerOf = (rect: Rect): Rect => ({ x: rect.x + CLUSTER_PAD, y: rect.y + CLUSTER_HEAD, w: rect.w - CLUSTER_PAD, h: rect.h - CLUSTER_HEAD });
  return {
    frames: [
      ...projects.filter((project) => project.repo !== "").map((project) => ({ id: projectKey(project.repo), rect: project.rect, ...bodyOf(projectKey(project.repo)) })),
      ...[...clusters].map(([id, rect]) => {
        const within = projectOf.get(id);
        return { id, rect, ...(within ? { within } : {}), inner: innerOf(bare?.clusters.get(id) ?? rect), ...bodyOf(id) };
      }),
    ],
    origins,
  };
}
