import { MAX_TRIPS } from "../../src/common/orchestration/types.ts";
import { resolveAgent, type AgentRole } from "../../src/common/roles/roles.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import type { SketchAgent, SketchItem } from "../../src/common/sketch/types.ts";
import { composeLaunch } from "../../src/server/canvas/composeLaunch.ts";
import { agentOf } from "./canvasBoard.ts";

type Boards = Record<string, SketchItem[]>;

export interface CanvasFlowDeps {
  boards: () => Promise<Boards>;
  update: (edit: (boards: Boards) => Boards | null) => Promise<void>;
  roles: () => Promise<readonly AgentRole[]>;
  launch: (request: RunnerLaunchRequest) => Promise<RunnerSession>;
  /** The session is open and can take a message. */
  alive: (sessionId: string) => boolean;
  /** Queues the text for the session and puts it in once the session is free. */
  deliver: (to: string, text: string) => boolean;
  /** Records the folder as trusted, so an agent started with nobody watching is not held at Claude's question. */
  trust: (folder: string) => Promise<unknown>;
}

interface Branch {
  judge: boolean;
  /** The label the judge picked this turn; null when it picked none. */
  picked: string | null;
}

/**
 * The agents an agent's arrows lead to, in board order. A judge follows its unlabelled arrows and the
 * one labelled with its pick; any other agent follows every arrow, since only a judge picks a branch.
 */
export function followersOf(items: SketchItem[], agentId: string, branch: Branch): SketchAgent[] {
  const agents = new Map(items.flatMap((item) => (item.kind === "agent" ? [[item.id, item] as const] : [])));
  const targets = items.flatMap((item) => {
    if (item.kind !== "arrow" || item.from !== agentId || item.to === undefined) return [];
    const label = item.label?.trim() || null;
    if (branch.judge && label !== null && label !== branch.picked) return [];
    const target = agents.get(item.to);
    return target ? [target] : [];
  });
  return targets.filter((target, index) => targets.findIndex((other) => other.id === target.id) === index);
}

const labelsOf = (items: SketchItem[], agentId: string): string[] =>
  items.flatMap((item) => (item.kind === "arrow" && item.from === agentId && item.label?.trim() ? [item.label.trim()] : []));

/** The one branch label the answer names; null when it names none or several, so no branch opens by guess. */
export function branchNamedIn(answer: string, labels: readonly string[]): string | null {
  const named = [...new Set(labels)].filter((label) => answer.includes(label));
  return named.length === 1 ? (named[0] ?? null) : null;
}

/** What a follower gets: the previous agent's last answer. */
export function handoffText(answer: string): string {
  return `[sia] 앞 단계 에이전트가 끝났어요. 마지막 답을 가지고 맡은 일을 해 주세요.\n\n앞 단계의 마지막 답:\n${answer.trim()}`;
}

/**
 * Moves work along the canvas when a turn ends: an agent the arrows lead to starts with the answer,
 * or gets it as a message when it is already running. The board is read at every turn end, so an
 * arrow drawn after the start counts too.
 */
export class CanvasFlow {
  /** Items being started now, so two turns ending together start a follower once. */
  #starting = new Set<string>();
  /** How often each arrow ("from>to", by item id) handed an answer on since a person last wrote to either end. */
  #trips = new Map<string, number>();
  /** The canvas item each session seen at a turn end belongs to. */
  #itemOf = new Map<string, string>();

  constructor(private readonly deps: CanvasFlowDeps) {}

  /** The branches a judge on the canvas picks from: the labels on its arrows. Any other agent has none. */
  async branchesOf(sessionId: string): Promise<string[]> {
    const boards = await this.deps.boards();
    const found = agentOf(boards, sessionId);
    const items = found ? boards[found.key] : undefined;
    if (!found || !items) return [];
    const judge = resolveAgent(await this.deps.roles(), found.agent).role.mode === "judge";
    return judge ? [...new Set(labelsOf(items, found.agent.id))] : [];
  }

  /** A person wrote to the session: the arrows at its agent may hand answers on again. */
  personPrompted(sessionId: string): void {
    const itemId = this.#itemOf.get(sessionId);
    if (!itemId) return;
    [...this.#trips.keys()].filter((key) => key.split(">").includes(itemId)).forEach((key) => this.#trips.delete(key));
  }

  /**
   * Counts one hand-off along the arrow. An arrow that already handed MAX_TRIPS answers on since a person
   * last wrote to either end stops, so agents whose arrows form a loop do not run each other forever.
   */
  #tripAllowed(from: string, to: string): boolean {
    const key = `${from}>${to}`;
    const trips = this.#trips.get(key) ?? 0;
    if (trips >= MAX_TRIPS) {
      console.log("[canvas] arrow stopped after handing on", MAX_TRIPS, "times", from, "->", to);
      return false;
    }
    this.#trips.set(key, trips + 1);
    return true;
  }

  async afterTurn(sessionId: string, answer: string, picked: string | null): Promise<void> {
    const boards = await this.deps.boards();
    const found = agentOf(boards, sessionId);
    const items = found ? boards[found.key] : undefined;
    if (!found || !items) return;
    this.#itemOf.set(sessionId, found.agent.id);
    const roles = await this.deps.roles();
    const judge = resolveAgent(roles, found.agent).role.mode === "judge";
    const chosen = judge ? (picked ?? branchNamedIn(answer, labelsOf(items, found.agent.id))) : null;
    const followers = followersOf(items, found.agent.id, { judge, picked: chosen });
    await Promise.all(
      followers.map(async (follower) => {
        if (!this.#tripAllowed(found.agent.id, follower.id)) return;
        // An open session takes the answer; deliver holds it until a turn the session is busy with ends.
        if (follower.sessionId !== null && this.deps.alive(follower.sessionId)) {
          this.#itemOf.set(follower.sessionId, follower.id);
          this.deps.deliver(follower.sessionId, handoffText(answer));
          return;
        }
        await this.start(found.key, follower, items, roles, answer);
      }),
    );
  }

  private async start(key: string, agent: SketchAgent, items: SketchItem[], roles: readonly AgentRole[], answer: string): Promise<void> {
    if (this.#starting.has(agent.id)) return;
    if (!agent.cwd) {
      console.warn("[canvas] follower has no folder; not started", agent.id);
      return;
    }
    this.#starting.add(agent.id);
    try {
      const request = this.requestOf(agent, agent.cwd, items, roles, answer);
      await this.deps.trust(agent.cwd);
      const session = await this.deps.launch(request);
      await this.deps.update((boards) => {
        const board = boards[key];
        if (!board) return null;
        return { ...boards, [key]: board.map((item) => (item.kind === "agent" && item.id === agent.id ? { ...item, sessionId: session.id } : item)) };
      });
    } catch (error) {
      console.error("[canvas] follower start failed", agent.id, error);
    } finally {
      this.#starting.delete(agent.id);
    }
  }

  private requestOf(agent: SketchAgent, cwd: string, items: SketchItem[], roles: readonly AgentRole[], answer: string): RunnerLaunchRequest {
    const launch = composeLaunch(agent, items, roles);
    return {
      cwd,
      prompt: handoffText(answer),
      model: launch.model,
      effort: launch.effort,
      harness: launch.harness,
      ...(launch.secrets.length > 0 ? { secrets: launch.secrets } : {}),
      // A conductor started here reaches its own folder; the board's worktree tree lives in the app.
      ...(launch.mode === "conductor" ? { conductor: { scope: { kind: "worktree", root: cwd, paths: [cwd], projects: [] }, knownProjects: [] } } : {}),
    };
  }
}
