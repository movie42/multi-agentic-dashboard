import type { SketchItem } from "@/common/sketch/types";
import { screenLinesOf } from "@/common/sketch/screenComments";
import { flowLinesOf } from "@/common/sketch/wiring";
import type { GraphEdge, ProjectGraph } from "./graph";

/** The sessions canvas shapes hold; a node matches by its id or its terminal handle. */
export function canvasSessionIds(graph: ProjectGraph, items: readonly SketchItem[]): Set<string> {
  const held = new Set(items.flatMap((item) => (item.kind === "agent" && item.sessionId ? [item.sessionId] : [])));
  if (held.size === 0) return held;
  return new Set([...graph.nodes.values()].filter((node) => held.has(node.id) || (node.agent.terminalHandle !== null && held.has(node.agent.terminalHandle))).map((node) => node.id));
}

/**
 * The graph without the sessions a canvas shape holds: those show as their shape, not as an auto-laid box.
 * A 끝나면 line between two held sessions is left out where an arrow between their shapes shows it already.
 */
export function withoutCanvasAgents(graph: ProjectGraph, items: readonly SketchItem[]): ProjectGraph {
  const held = canvasSessionIds(graph, items);
  if (held.size === 0) return graph;
  const drawn = new Set(flowLinesOf(items).map(({ from, to }) => `${from.sessionId}>${to.sessionId}`));
  const handleOf = (id: string) => graph.nodes.get(id)?.agent.terminalHandle ?? id;
  const isDrawn = ({ kind, from, to }: GraphEdge) => kind === "next" && [from, handleOf(from)].some((a) => [to, handleOf(to)].some((b) => drawn.has(`${a}>${b}`)));
  return {
    ...graph,
    nodes: new Map([...graph.nodes].filter(([id]) => !held.has(id))),
    conductors: graph.conductors.filter((node) => !held.has(node.id)),
    clusters: graph.clusters.map((cluster) => ({ ...cluster, nodeIds: cluster.nodeIds.filter((id) => !held.has(id)) })),
    edges: graph.edges.filter((edge) => !isDrawn(edge)),
  };
}

/** Whether a message typed for this box reaches an agent: a terminal would run it, and a sleeping 시아 has no session. */
export function takesPrompt(graph: ProjectGraph, id: string): boolean {
  const node = graph.nodes.get(id);
  return node ? node.kind !== "shell" : graph.sia?.id === id && graph.sia.agent !== null;
}

/**
 * The graph with the lines kept as canvas arrows, so they are drawn and picked like the lines between sessions: each
 * simulator's line to the session its comments go to, and each arrow between two agent shapes. Only the newest line of
 * a simulator counts, as `receiverOf` reads it.
 */
export function withArrowLines(graph: ProjectGraph, items: readonly SketchItem[]): ProjectGraph {
  const newest = new Map(screenLinesOf(items).map((line) => [line.simulatorId, line]));
  const screens = [...newest.values()].map(
    ({ arrowId, simulatorId, receiver, device, task }): GraphEdge => ({
      ...arrowEdge(arrowId, "delegate", simulatorId, receiver),
      prompt: task,
      screen: { arrowId, device, takesTask: takesPrompt(graph, receiver) },
    }),
  );
  const flows = flowLinesOf(items).map(
    ({ arrow, from, to }): GraphEdge => ({
      ...arrowEdge(arrow.id, "next", from.id, to.id),
      flow: { arrowId: arrow.id, name: arrow.label ?? null, fromSession: from.sessionId, toSession: to.sessionId },
    }),
  );
  return screens.length + flows.length === 0 ? graph : { ...graph, edges: [...graph.edges, ...screens, ...flows] };
}

const arrowEdge = (arrowId: string, kind: GraphEdge["kind"], from: string, to: string): GraphEdge => ({ id: `arrow:${arrowId}`, kind, from, to, linkId: null, paused: false, prompt: null, files: [] });
