import { harnessOf, resolveAgent, type AgentEffort, type AgentModel, type AgentRole, type RoleMode } from "@/common/roles/roles";
import type { SecretRef } from "@/common/runner/types";
import type { SketchAgent, SketchItem } from "@/common/sketch/types";
import { inputsOf } from "@/common/sketch/wiring";

export interface ComposedLaunch {
  /** The first request; none for an agent that waits for the previous agent's answer. */
  prompt?: string;
  harness: string;
  model: AgentModel;
  effort: AgentEffort;
  mode: RoleMode;
  secrets: SecretRef[];
}

const agentIds = (items: SketchItem[]) => new Set(items.filter((item) => item.kind === "agent").map((item) => item.id));

/** Arrows from one agent to another: the order work moves along the canvas. */
function agentArrows(items: SketchItem[]) {
  const agents = agentIds(items);
  return items.flatMap((item) => (item.kind === "arrow" && item.from !== undefined && item.to !== undefined && agents.has(item.from) && agents.has(item.to) ? [item] : []));
}

/** How a canvas agent starts: its role's rules, what is linked to it, its secrets, and the model it runs on. */
export function composeLaunch(agent: SketchAgent, items: SketchItem[], roles: readonly AgentRole[]): ComposedLaunch {
  const { role, model, effort } = resolveAgent(roles, agent);
  const inputs = inputsOf(agent.id, items);
  const arrows = agentArrows(items);
  const waits = arrows.some((arrow) => arrow.to === agent.id);
  const branches = arrows.flatMap((arrow) => (arrow.from === agent.id && arrow.label ? [arrow.label] : []));
  const task = agent.prompt.trim();
  const harness = [
    harnessOf(role, agent.persona),
    inputs.texts.length > 0 ? `캔버스에서 이 에이전트에 이어진 메모:\n${inputs.texts.map((input) => `- ${input.text}`).join("\n")}` : "",
    waits && task ? `맡은 일: ${task}\n앞 에이전트의 결과가 메시지로 오면 그 결과를 가지고 이 일을 한다.` : "",
    role.mode === "judge" && branches.length > 0 ? `일을 마치기 전에 choose_branch 도구로 다음 갈래 하나를 고른다: ${branches.join(", ")}.` : "",
    "캔버스에 이어진 메모가 바뀌었을 수 있으면 read_canvas 도구로 다시 읽는다.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    ...(!waits && task ? { prompt: task } : {}),
    harness,
    model,
    effort,
    mode: role.mode,
    secrets: inputs.secrets.flatMap((secret) => secret.keys.map((key) => ({ item: secret.id, key }))),
  };
}

/**
 * The agent and every unstarted agent downstream of it, each once, in the order the arrows reach them.
 * A running agent on the way is passed through, since its answer will reach the agents after it.
 */
export function agentsToStart(startId: string, items: SketchItem[]): string[] {
  const started = new Set(items.flatMap((item) => (item.kind === "agent" && item.sessionId !== null ? [item.id] : [])));
  const arrows = agentArrows(items);
  const visit = (queue: string[], seen: string[]): string[] => {
    const [next, ...rest] = queue;
    if (next === undefined) return seen.filter((id) => !started.has(id));
    if (seen.includes(next)) return visit(rest, seen);
    const after = arrows.flatMap((arrow) => (arrow.from === next && arrow.to !== undefined ? [arrow.to] : []));
    return visit([...rest, ...after], [...seen, next]);
  };
  return visit([startId], []);
}
