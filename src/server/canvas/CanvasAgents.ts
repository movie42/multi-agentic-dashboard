import type { WorktreeSummary } from "@/common/board/types";
import type { AgentRole } from "@/common/roles/roles";
import type { RunnerLaunchRequest, RunnerSession } from "@/common/runner/types";
import type { SketchAgent, SketchItem } from "@/common/sketch/types";
import { boardProjects, conductorScope } from "../orchestration/conductorScope";
import { composeLaunch } from "./composeLaunch";

export interface CanvasAgentDeps {
  roles: () => Promise<AgentRole[]>;
  worktrees: () => Promise<WorktreeSummary[]>;
  runner: {
    launch(request: RunnerLaunchRequest): Promise<RunnerSession>;
    handoff(from: string, to: string): Promise<void>;
  };
}

/** What a start did: the started items' session ids, and why the rest did not start. */
export interface CanvasStart {
  started: Record<string, string>;
  error?: string;
}

/** Starts agents drawn on the canvas; the daemon starts the agents after one when its turn ends. */
export class CanvasAgents {
  constructor(private readonly deps: CanvasAgentDeps) {}

  /** Starts the one agent a person started, with its own request, and returns its session id. */
  async start(items: SketchItem[], itemId: string): Promise<CanvasStart> {
    const agent = items.find((item): item is SketchAgent => item.kind === "agent" && item.id === itemId);
    if (!agent) throw new Error("캔버스에서 이 에이전트를 찾지 못했어요.");
    if (!agent.cwd) throw new Error("작업 폴더가 없는 에이전트가 있어요. 워크트리 틀 안에 놓아 주세요.");
    const [roles, worktrees] = await Promise.all([this.deps.roles(), this.deps.worktrees()]);
    const request = this.launchOf(agent, agent.cwd, items, roles, worktrees);
    try {
      const session = await this.deps.runner.launch(request);
      return { started: { [agent.id]: session.id } };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[canvas-agents] launch failed", agent.id, message);
      return { started: {}, error: message };
    }
  }

  /** Puts the agent's last answer into another session once, when a person hands the work over. */
  handoff(from: string, to: string): Promise<void> {
    return this.deps.runner.handoff(from, to);
  }

  private launchOf(agent: SketchAgent, cwd: string, items: SketchItem[], roles: AgentRole[], worktrees: WorktreeSummary[]): RunnerLaunchRequest {
    const launch = composeLaunch(agent, items, roles);
    const scope = launch.mode === "conductor" ? conductorScope(worktrees, "worktree", cwd) : null;
    if (launch.mode === "conductor" && !scope) throw new Error("보드에서 이 지휘자의 워크트리를 찾지 못했어요");
    const prompt = agent.prompt.trim();
    return {
      cwd,
      // A person starting an agent by hand means now, even when arrows lead to it.
      ...(prompt ? { prompt } : {}),
      model: launch.model,
      effort: launch.effort,
      harness: launch.harness,
      ...(launch.mode === "judge" ? { judge: true } : {}),
      ...(launch.secrets.length > 0 ? { secrets: launch.secrets } : {}),
      ...(scope ? { conductor: { scope, knownProjects: boardProjects(worktrees) } } : {}),
    };
  }
}
