import type { WorktreeSummary } from "@/common/board/types";
import type { LinkKind } from "@/common/orchestration/types";
import { resolveAgent, type AgentRole } from "@/common/roles/roles";
import type { RunnerLaunchRequest, RunnerSession } from "@/common/runner/types";
import type { SketchAgent, SketchItem } from "@/common/sketch/types";
import { boardProjects, conductorScope } from "../orchestration/conductorScope";
import { agentsToStart, composeLaunch } from "./composeLaunch";

export interface CanvasAgentDeps {
  roles: () => Promise<AgentRole[]>;
  worktrees: () => Promise<WorktreeSummary[]>;
  runner: {
    launch(request: RunnerLaunchRequest): Promise<RunnerSession>;
    connect(from: string, to: string, kind: LinkKind, prompt: string | null, label: string | null): Promise<void>;
  };
}

/** What a start did: the started items' session ids, and why the rest did not start. */
export interface CanvasStart {
  started: Record<string, string>;
  error?: string;
}

/** Starts agents drawn on the canvas and joins them to each other along the arrows between them. */
export class CanvasAgents {
  constructor(private readonly deps: CanvasAgentDeps) {}

  /**
   * Starts the agent and every unstarted agent after it, and returns each started item's session id.
   * Every launch is checked before any starts; a launch that fails stops the chain there, and what
   * started is still returned and joined, with the reason.
   */
  async start(items: SketchItem[], itemId: string): Promise<CanvasStart> {
    const [roles, worktrees] = await Promise.all([this.deps.roles(), this.deps.worktrees()]);
    const agents = new Map(items.flatMap((item) => (item.kind === "agent" ? [[item.id, item] as const] : [])));
    const order = agentsToStart(itemId, items).flatMap((id) => {
      const agent = agents.get(id);
      return agent ? [agent] : [];
    });
    if (order.some((agent) => !agent.cwd)) throw new Error("작업 폴더가 없는 에이전트가 있어요. 워크트리 틀 안에 놓아 주세요.");
    const launches = order.map((agent) => ({ agent, request: this.launchOf(agent, items, roles, worktrees) }));
    const run = await launches.reduce<Promise<CanvasStart>>(async (previous, { agent, request }) => {
      const done = await previous;
      if (done.error) return done;
      try {
        const session = await this.deps.runner.launch(request);
        return { started: { ...done.started, [agent.id]: session.id } };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[canvas-agents] launch failed", agent.id, message);
        return { ...done, error: message };
      }
    }, Promise.resolve({ started: {} }));
    await this.join(items, run.started, roles);
    return run;
  }

  private launchOf(agent: SketchAgent, items: SketchItem[], roles: AgentRole[], worktrees: WorktreeSummary[]): RunnerLaunchRequest {
    const cwd = agent.cwd ?? "";
    const launch = composeLaunch(agent, items, roles);
    const scope = launch.mode === "conductor" ? conductorScope(worktrees, "worktree", cwd) : null;
    if (launch.mode === "conductor" && !scope) throw new Error("보드에서 이 지휘자의 워크트리를 찾지 못했어요");
    return {
      cwd,
      ...(launch.prompt ? { prompt: launch.prompt } : {}),
      model: launch.model,
      effort: launch.effort,
      harness: launch.harness,
      ...(launch.secrets.length > 0 ? { secrets: launch.secrets } : {}),
      ...(scope ? { conductor: { scope, knownProjects: boardProjects(worktrees) } } : {}),
    };
  }

  /** Every arrow between two running agents becomes a next line; the daemon keeps one line per pair. */
  private async join(items: SketchItem[], started: Record<string, string>, roles: AgentRole[]): Promise<void> {
    const sessionOf = (id: string | undefined) => {
      if (id === undefined) return null;
      const item = items.find((candidate) => candidate.id === id);
      return started[id] ?? (item?.kind === "agent" ? item.sessionId : null);
    };
    const lines = items.flatMap((item) => {
      if (item.kind !== "arrow") return [];
      const from = sessionOf(item.from);
      const to = sessionOf(item.to);
      const touchesNew = (item.from !== undefined && item.from in started) || (item.to !== undefined && item.to in started);
      // Only a judge picks a branch, so a label on any other agent's arrow would hold that line shut.
      const source = items.find((candidate) => candidate.id === item.from);
      const judge = source?.kind === "agent" && resolveAgent(roles, source).role.mode === "judge";
      return from && to && touchesNew ? [{ from, to, label: judge ? item.label?.trim() || null : null }] : [];
    });
    await lines.reduce(async (previous, line) => {
      await previous;
      await this.deps.runner.connect(line.from, line.to, "next", null, line.label);
    }, Promise.resolve());
  }
}
