import type { SketchItem } from "@/common/sketch/types";
import type { ProjectGraph } from "./graph";

/** The sessions canvas shapes hold; a node matches by its id or its terminal handle. */
export function canvasSessionIds(graph: ProjectGraph, items: readonly SketchItem[]): Set<string> {
  const held = new Set(items.flatMap((item) => (item.kind === "agent" && item.sessionId ? [item.sessionId] : [])));
  if (held.size === 0) return held;
  return new Set([...graph.nodes.values()].filter((node) => held.has(node.id) || (node.agent.terminalHandle !== null && held.has(node.agent.terminalHandle))).map((node) => node.id));
}

/**
 * The graph without the sessions a canvas shape holds: those show as their shape, not as an auto-laid box.
 * A line between two held sessions is left out too, since the person drew it as an arrow already.
 */
export function withoutCanvasAgents(graph: ProjectGraph, items: readonly SketchItem[]): ProjectGraph {
  const held = canvasSessionIds(graph, items);
  if (held.size === 0) return graph;
  return {
    ...graph,
    nodes: new Map([...graph.nodes].filter(([id]) => !held.has(id))),
    conductors: graph.conductors.filter((node) => !held.has(node.id)),
    clusters: graph.clusters.map((cluster) => ({ ...cluster, nodeIds: cluster.nodeIds.filter((id) => !held.has(id)) })),
    edges: graph.edges.filter((edge) => !(held.has(edge.from) && held.has(edge.to))),
  };
}
