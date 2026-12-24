import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { FileOverlap } from "@/common/projects/overlaps";
import type { LinkKind } from "@/common/orchestration/types";
import type { TemplateCard, TemplateRun } from "@/common/templates/types";

export type NodeKind = "conductor" | "session" | "shell";

export interface GraphNode {
  id: string;
  kind: NodeKind;
  agent: AgentCard;
  /** Set on a conductor from outside this project drawn here because it works with sessions here: its project name, or null for an app conductor. */
  outside?: { repo: string | null };
}

/**
 * A worktree in another project that a session here has a route to, drawn as a far-off port:
 * `out` from a conductor here to its workers there, `home` from a conductor drawn here back to the
 * worktree it runs in. Only a project canvas has ports: on the all-projects canvas a session that is
 * not drawn is hidden by a filter, not far off.
 */
export interface GraphPort {
  /** `port:<worktreeId>` */
  id: string;
  repo: string;
  worktreeId: string;
  worktreeName: string;
  routes: PortRoute[];
}

export interface PortRoute {
  nodeId: string;
  direction: "out" | "home";
  /** Workers there, for an `out` route. */
  count: number;
  /** Terminals there, for an `out` route. */
  shells: number;
}

export const portId = (worktreeId: string) => `port:${worktreeId}`;

export interface GraphCluster {
  /** `wt:<worktreeId>` — shares the id space with nodes so an edge can end on a cluster. */
  id: string;
  worktree: WorktreeSummary;
  nodeIds: string[];
}

export type EdgeKind = LinkKind | "fork" | "overlap";

export interface ReservedCard {
  id: string;
  run: TemplateRun;
  card: TemplateCard;
}

export interface GraphEdge {
  id: string;
  kind: EdgeKind;
  from: string;
  to: string;
  /** The daemon link behind a delegate / report / next edge, for unlinking and resuming. */
  linkId: string | null;
  paused: boolean;
  /** What a next line sends, kept so the line can be moved to another box without losing it. */
  prompt: string | null;
  /** Files both worktrees changed, for an overlap edge. */
  files: string[];
  /** The template run line behind a next / report edge between run cards. */
  route?: { runId: string; routeId: string; label: string | null };
  /** The canvas arrow behind a simulator's line, the simulator's name, and whether the other end can be handed work. */
  screen?: { arrowId: string; device: string; takesTask: boolean };
  /** The canvas arrow between two agent shapes, its branch name, and the sessions the shapes hold. */
  flow?: { arrowId: string; name: string | null; fromSession: string | null; toSession: string | null };
  /** A line 시아 drew: she opened the box it points at. */
  fromSia?: boolean;
  /** A line to a terminal, drawn dotted. */
  toShell?: boolean;
}

/** The canvas arrow a line is kept as; null for a line the daemon or a run keeps. */
export const arrowIdOf = (edge: GraphEdge): string | null => edge.screen?.arrowId ?? edge.flow?.arrowId ?? null;

/** Where 시아 sits: her session, or her spot while she sleeps. */
export interface SiaSpot {
  id: string;
  agent: AgentCard | null;
  /** On a project canvas she is a dashed placeholder over the conductors, not the centre. */
  ghost: boolean;
}

/** The spot's id while 시아 has no session. */
export const SIA_SPOT_ID = "sia-spot";

/** A project frame on the all-projects canvas: its worktrees and the conductors that work in it. */
export interface GraphProject {
  /** "" for the frame of conductors outside every project. */
  repo: string;
  conductorIds: string[];
}

export const projectKey = (repo: string) => `project:${repo}`;

export interface GraphOptions {
  /** Draw 시아 on this canvas; `agent` is null while she sleeps. */
  sia?: { agent: AgentCard | null; ghost?: boolean };
  /** The projects shown, in order, for a canvas of project frames. */
  repos?: string[];
}

export interface ProjectGraph {
  conductors: GraphNode[];
  /** Each conductor's workers by conductor id, including workers on other projects' boards. */
  conducted: Map<string, AgentCard[]>;
  /** Other projects' worktrees that sessions here have routes to. */
  ports: GraphPort[];
  clusters: GraphCluster[];
  nodes: Map<string, GraphNode>;
  reserved: Map<string, ReservedCard>;
  runs: TemplateRun[];
  edges: GraphEdge[];
  sia: SiaSpot | null;
  /** Filled only when `repos` is given. */
  projects: GraphProject[];
}

export const clusterId = (worktreeId: string) => `wt:${worktreeId}`;

export const reservedId = (runId: string, cardKey: string) => `run:${runId}:${cardKey}`;

export function runCardNode(run: TemplateRun, cardKey: string, nodes: ReadonlyMap<string, GraphNode>): string {
  const session = run.sessions[cardKey];
  return session && nodes.has(session) ? session : reservedId(run.id, cardKey);
}

export function runOfNode(runs: TemplateRun[], nodeId: string): TemplateRun | null {
  return runs.find((run) => nodeId.startsWith(`run:${run.id}:`) || Object.values(run.sessions).includes(nodeId)) ?? null;
}

/**
 * Turns one project's board data into boxes and lines. Conductors leave their worktree and sit on
 * top; every other session stays in its worktree's cluster. A conductor from another project (or one
 * opened outside every project) that works with a session here is drawn on top too, marked as from
 * outside. Other lines whose far end is not on this project's board are dropped; routes to other
 * projects' worktrees become `ports` instead.
 */
export function buildGraph(
  agents: AgentCard[],
  worktrees: WorktreeSummary[],
  overlaps: FileOverlap[],
  runs: TemplateRun[] = [],
  everyAgent: AgentCard[] = agents,
  options: GraphOptions = {},
): ProjectGraph {
  const nodes = new Map<string, GraphNode>();
  const kindOf = (agent: AgentCard): NodeKind => (agent.orchestration?.conductor ? "conductor" : agent.agentType === "shell" ? "shell" : "session");
  // The sia passed as `options.sia` has her own spot; every other sia is a box like any conductor.
  const ownSpot = options.sia?.agent?.id ?? null;
  for (const agent of agents) {
    if (agent.id === ownSpot) continue;
    nodes.set(agent.id, { id: agent.id, kind: kindOf(agent), agent });
  }
  const here = new Set(nodes.keys());
  const touchesHere = (conductor: AgentCard) =>
    (conductor.orchestration?.links ?? []).some((link) => here.has(link.to)) ||
    agents.some((agent) => agent.parentId === conductor.id || (agent.orchestration?.links ?? []).some((link) => link.to === conductor.id));
  for (const agent of everyAgent) {
    if (nodes.has(agent.id) || agent.id === ownSpot || !agent.orchestration?.conductor || !touchesHere(agent)) continue;
    nodes.set(agent.id, { id: agent.id, kind: "conductor", agent, outside: { repo: agent.repo || null } });
  }
  const byId = new Map(everyAgent.map((agent) => [agent.id, agent]));
  const ports = new Map<string, GraphPort>();
  const addRoute = (target: AgentCard, route: PortRoute) => {
    const id = portId(target.worktreeId);
    const port = ports.get(id) ?? { id, repo: target.repo, worktreeId: target.worktreeId, worktreeName: target.worktreeName, routes: [] };
    const same = port.routes.find((entry) => entry.nodeId === route.nodeId && entry.direction === route.direction);
    if (same) {
      same.count += route.count;
      same.shells += route.shells;
    } else port.routes.push(route);
    ports.set(id, port);
  };
  if (!options.repos) {
    for (const agent of agents) {
      if (!here.has(agent.id)) continue;
      for (const link of agent.orchestration?.links ?? []) {
        const target = link.kind === "delegate" && !nodes.has(link.to) ? byId.get(link.to) : undefined;
        if (!target?.repo || target.repo === agent.repo) continue;
        const shell = kindOf(target) === "shell";
        addRoute(target, { nodeId: agent.id, direction: "out", count: shell ? 0 : 1, shells: shell ? 1 : 0 });
      }
    }
    for (const node of nodes.values()) {
      if (node.outside?.repo) addRoute(node.agent, { nodeId: node.id, direction: "home", count: 1, shells: 0 });
    }
  }
  const conductors = [...nodes.values()].filter((node) => node.kind === "conductor");
  const conducted = new Map(
    conductors.flatMap((node) => {
      const workers = everyAgent.filter((agent) => agent.parentId === node.id);
      return workers.length > 0 ? [[node.id, workers] as const] : [];
    }),
  );
  const clusters: GraphCluster[] = worktrees.map((worktree) => ({
    id: clusterId(worktree.worktreeId),
    worktree,
    nodeIds: agents.filter((agent) => agent.worktreeId === worktree.worktreeId && isLoose(nodes.get(agent.id)?.kind)).map((agent) => agent.id),
  }));
  const clusterIds = new Set(clusters.map((cluster) => cluster.id));

  const siaAgent = options.sia?.agent ?? null;
  const sia: SiaSpot | null = options.sia ? { id: siaAgent?.id ?? SIA_SPOT_ID, agent: siaAgent, ghost: options.sia.ghost ?? false } : null;
  const edges: GraphEdge[] = [];
  const toShell = (id: string) => nodes.get(id)?.kind === "shell";
  for (const agent of agents) {
    for (const link of agent.orchestration?.links ?? []) {
      if (!nodes.has(link.from) || !nodes.has(link.to)) continue;
      edges.push({ id: link.id, kind: link.kind, from: link.from, to: link.to, linkId: link.id, paused: link.paused, prompt: link.prompt, files: [], ...(toShell(link.to) ? { toShell: true } : {}) });
    }
  }
  // Only her delegate lines: the report line back from each box she opened says nothing the delegate line does not.
  for (const link of siaAgent?.orchestration?.links ?? []) {
    if (link.kind !== "delegate" || !nodes.has(link.to)) continue;
    edges.push({ id: link.id, kind: link.kind, from: link.from, to: link.to, linkId: link.id, paused: link.paused, prompt: link.prompt, files: [], fromSia: true, ...(toShell(link.to) ? { toShell: true } : {}) });
  }
  for (const worktree of worktrees) {
    if (!worktree.parentWorktreeId) continue;
    const parent = clusterId(worktree.parentWorktreeId);
    if (!clusterIds.has(parent)) continue;
    edges.push({ id: `fork:${worktree.worktreeId}`, kind: "fork", from: parent, to: clusterId(worktree.worktreeId), linkId: null, paused: false, prompt: null, files: [] });
  }
  for (const overlap of overlaps) {
    const from = clusterId(overlap.a);
    const to = clusterId(overlap.b);
    if (!clusterIds.has(from) || !clusterIds.has(to)) continue;
    edges.push({ id: `overlap:${overlap.a}:${overlap.b}`, kind: "overlap", from, to, linkId: null, paused: false, prompt: null, files: overlap.files });
  }
  const reserved = new Map<string, ReservedCard>();
  const shownRuns = runs.filter((run) => clusters.some((cluster) => cluster.worktree.path === run.cwd));
  for (const run of shownRuns) {
    const cluster = clusters.find((entry) => entry.worktree.path === run.cwd);
    if (!cluster) continue;
    for (const card of run.cards) {
      const id = runCardNode(run, card.key, nodes);
      if (nodes.has(id) || reserved.has(id)) continue;
      reserved.set(id, { id, run, card });
      cluster.nodeIds.push(id);
    }
    for (const route of run.routes) {
      const from = runCardNode(run, route.from, nodes);
      const to = runCardNode(run, route.to, nodes);
      if (from === to) continue;
      edges.push({
        id: `route:${run.id}:${route.id}`,
        kind: route.kind,
        from,
        to,
        linkId: null,
        paused: false,
        prompt: route.prompt,
        files: [],
        route: { runId: run.id, routeId: route.id, label: route.label },
      });
    }
  }
  return { conductors, conducted, ports: [...ports.values()], clusters, nodes, reserved, runs: shownRuns, edges, sia, projects: projectsOf(options.repos, conductors) };
}

const isLoose = (kind: NodeKind | undefined) => kind === "session" || kind === "shell";

/** The given projects in order, then any other project a conductor works in, then the frame outside every project. */
function projectsOf(repos: string[] | undefined, conductors: GraphNode[]): GraphProject[] {
  if (!repos) return [];
  const homes = [...new Set([...repos, ...conductors.map((node) => node.agent.repo).filter((repo) => repo !== "")])];
  const outside = conductors.some((node) => node.agent.repo === "") ? [""] : [];
  return [...homes, ...outside].map((repo) => ({ repo, conductorIds: conductors.filter((node) => node.agent.repo === repo).map((node) => node.id) }));
}

/** Lines touching one session, for the side panel. */
export function edgesOf(graph: ProjectGraph, nodeId: string): GraphEdge[] {
  return graph.edges.filter((edge) => edge.linkId !== null && (edge.from === nodeId || edge.to === nodeId));
}
