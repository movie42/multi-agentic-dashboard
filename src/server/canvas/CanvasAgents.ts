import type { WorktreeSummary } from "@/common/board/types";
import type { LinkKind } from "@/common/orchestration/types";
import type { AgentRole } from "@/common/roles/roles";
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

/** Starts agents drawn on the canvas and joins them to each other along the arrows between them. */
export class CanvasAgents {
  constructor(private readonly deps: CanvasAgentDeps) {}

  /** Starts the agent and every unstarted agent after it; returns each started item's session id. */
  async start(items: SketchItem[], itemId: string): Promise<Record<string, string>> {
    const [roles, worktrees] = await Promise.all([this.deps.roles(), this.deps.worktrees()]);
    const agents = new Map(items.flatMap((item) => (item.kind === "agent" ? [[item.id, item] as const] : [])));
    const order = agentsToStart(itemId, items).flatMap((id) => {
      const agent = agents.get(id);
      return agent ? [agent] : [];
    });
    if (order.some((agent) => !agent.cwd)) throw new Error("작업 폴더가 없는 에이전트가 있어요. 워크트리 틀 안에 놓아 주세요.");
    const started = await order.reduce<Promise<Record<string, string>>>(async (previous, agent) => {
      const done = await previous;
      const session = await this.deps.runner.launch(this.launchOf(agent, items, roles, worktrees));
      return { ...done, [agent.id]: session.id };
    }, Promise.resolve({}));
    await this.join(items, started);
    return started;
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
  private async join(items: SketchItem[], started: Record<string, string>): Promise<void> {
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
      return from && to && touchesNew ? [{ from, to, label: item.label?.trim() || null }] : [];
    });
    await lines.reduce(async (previous, line) => {
      await previous;
      await this.deps.runner.connect(line.from, line.to, "next", null, line.label);
    }, Promise.resolve());
  }
}
