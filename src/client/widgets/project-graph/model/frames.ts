import { projectKey, type GraphCluster, type ProjectGraph } from "./graph";
import { areaKey, areaRect, clusterRect, EMPTY_PROJECT, nodeRect, nodeSize, projectRect, siaSize, type HeadWidths, type Point, type Rect, type Size, type Sizes } from "./layout";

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
export function frameRects<A extends AreaMembers>({ graph, positions, anchorOf, sizes, areas, projectFrames, headWidths = {} }: FrameInput<A>): FrameRects<A> {
  const sizeOf = boxSizeOf(graph, sizes);
  const areaRects = areas.map((entry) => ({ ...entry, rect: areaRect(entry.memberIds, positions, anchorOf(areaKey(entry.area.id)), sizes) }));
  const clusters = new Map(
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
          const rect = projectRect(inside, headWidth, saved && { ...anchorOf(key), ...saved }) ?? { ...anchorOf(key), ...EMPTY_PROJECT, w: Math.max(EMPTY_PROJECT.w, headWidth) };
          return { repo: project.repo, rect, clusters: own, conductorIds: project.conductorIds };
        })
      : [...new Set(graph.clusters.map((cluster) => cluster.worktree.repo))].flatMap((repo) => {
          const own = graph.clusters.filter((cluster) => cluster.worktree.repo === repo);
          const key = projectKey(repo);
          const saved = sizes[key];
          const rect = projectRect(own.flatMap((cluster) => clusters.get(cluster.id) ?? []), headWidths[key] ?? 0, saved && { ...anchorOf(key), ...saved });
          return rect ? [{ repo, rect, clusters: own, conductorIds: NO_CONDUCTORS }] : [];
        });
  return { areas: areaRects, clusters, projects };
}
