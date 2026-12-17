import type { TreeFrames } from "@/common/sketch/tree";
import { projectKey, type GraphCluster, type ProjectGraph } from "./graph";
import { areaKey, areaRect, clusterRect, EMPTY_PROJECT, nodeRect, nodeSize, projectRect, siaSize, unionRect, type HeadWidths, type Point, type Rect, type Size, type Sizes } from "./layout";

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
  /** Each worktree and project frame's corner before its sections widened it: what its drawings are placed by. */
  origins: Map<string, Point>;
}

/** Where the sections of a frame reach, by frame id, measured from the frame's own corner. */
export type FrameExtents = ReadonlyMap<string, readonly Rect[]>;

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
export function frameRects<A extends AreaMembers>({ graph, positions, anchorOf, sizes, areas, projectFrames, headWidths = {}, extents }: FrameInput<A>): FrameRects<A> {
  const sizeOf = boxSizeOf(graph, sizes);
  const origins = new Map<string, Point>();
  /** A frame grown to wrap the sections put in it; its corner before that is what they are placed by. */
  const reaching = (id: string, rect: Rect): Rect => {
    origins.set(id, { x: rect.x, y: rect.y });
    const boxes = (extents?.get(id) ?? []).map((box) => ({ ...box, x: rect.x + box.x, y: rect.y + box.y }));
    return boxes.length > 0 ? (unionRect([rect, ...boxes]) ?? rect) : rect;
  };
  const areaRects = areas.map((entry) => ({ ...entry, rect: areaRect(entry.memberIds, positions, anchorOf(areaKey(entry.area.id)), sizes) }));
  const clusters = new Map(
    graph.clusters.map((cluster) => [
      cluster.id,
      reaching(cluster.id, clusterRect(
        cluster.id,
        cluster.nodeIds,
        positions,
        anchorOf(cluster.id),
        sizes,
        areaRects.filter((entry) => entry.clusterId === cluster.id).map((entry) => entry.rect),
        headWidths[cluster.id] ?? 0,
      )),
    ]),
  );
  const projects: ProjectFrameRect[] = !projectFrames
    ? []
    : graph.projects.length > 0
      ? graph.projects.map((project) => {
          const own = graph.clusters.filter((cluster) => cluster.worktree.repo === project.repo);
          const inside = [
            ...own.flatMap((cluster) => clusters.get(cluster.id) ?? []),
            ...project.conductorIds.flatMap((id) => {
              const point = positions.get(id);
              return point ? [nodeRect(point, sizeOf(id))] : [];
            }),
          ];
          const key = projectKey(project.repo);
          const headWidth = headWidths[key] ?? 0;
          const saved = sizes[key];
          const rect = reaching(key, projectRect(inside, headWidth, saved && { ...anchorOf(key), ...saved }) ?? { ...anchorOf(key), ...EMPTY_PROJECT, w: Math.max(EMPTY_PROJECT.w, headWidth) });
          return { repo: project.repo, rect, clusters: own, conductorIds: project.conductorIds };
        })
      : [...new Set(graph.clusters.map((cluster) => cluster.worktree.repo))].flatMap((repo) => {
          const own = graph.clusters.filter((cluster) => cluster.worktree.repo === repo);
          const key = projectKey(repo);
          const saved = sizes[key];
          const rect = projectRect(own.flatMap((cluster) => clusters.get(cluster.id) ?? []), headWidths[key] ?? 0, saved && { ...anchorOf(key), ...saved });
          return rect ? [{ repo, rect: reaching(key, rect), clusters: own, conductorIds: NO_CONDUCTORS }] : [];
        });
  return { areas: areaRects, clusters, projects, origins };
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
  return {
    frames: [
      ...projects.filter((project) => project.repo !== "").map((project) => ({ id: projectKey(project.repo), rect: project.rect, ...bodyOf(projectKey(project.repo)) })),
      ...[...clusters].map(([id, rect]) => {
        const within = projectOf.get(id);
        return { id, rect, ...(within ? { within } : {}), ...bodyOf(id) };
      }),
    ],
    origins,
  };
}
