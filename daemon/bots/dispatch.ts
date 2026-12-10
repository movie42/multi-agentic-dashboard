import path from "node:path";
import { ASSIGNMENT_LABEL } from "../../src/common/bots/assignment.ts";
import type { BotDefinition } from "../../src/common/bots/types.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import type { TemplateRun, WorkflowTemplate } from "../../src/common/templates/types.ts";
import { TODO_CARD_KIND_LABEL, type TodoCard } from "../../src/common/todos/types.ts";
import { openConductorUnder } from "../orchestration/conductorMcp.ts";
import type { Orchestration } from "../orchestration/Orchestration.ts";
import type { BotWaker } from "./BotWaker.ts";
import type { BotWorker } from "./BotDb.ts";
import type { TodoAccess } from "./todoClient.ts";

type RunResult = { ok: true; run: TemplateRun } | { ok: false; error: string };

export interface DispatchDeps {
  todos: TodoAccess;
  waker: BotWaker;
  orchestration: Orchestration;
  launch: (request: RunnerLaunchRequest) => RunnerSession;
  template: (id: string) => Promise<WorkflowTemplate | null>;
  runs: { expand: (template: WorkflowTemplate, cwd: string, intent: string) => RunResult; start: (runId: string) => RunResult };
  recordWorker?: (worker: BotWorker) => void;
}

export class DispatchError extends Error {}

export function cardBrief(card: TodoCard): string {
  const links = [...card.jira.map((jira) => jira.url), ...card.links.map((link) => link.url)];
  return [`할일 카드: ${card.title}`, card.memo.trim() ? `메모:\n${card.memo.trim()}` : "", links.length > 0 ? `링크:\n${links.map((url) => `- ${url}`).join("\n")}` : ""]
    .filter(Boolean)
    .join("\n\n");
}

export function conductorPrompt(card: TodoCard, readonly: boolean): string {
  return [
    "[Agent Control] sia가 이 할일 카드를 맡겼어요. 이 워크트리에서 일꾼을 열어 일을 나누고, 끝나면 결과를 짧게 보고해 주세요.",
    cardBrief(card),
    readonly
      ? "이 카드는 조사만 해요. 일꾼은 코드와 파일을 고칠 수 없으니, 알아본 것을 근거와 함께 정리하게 해 주세요."
      : "계획 없이 바로 진행하고, 무엇을 바꿨는지 보고해 주세요. push나 PR은 하지 마세요.",
  ].join("\n\n");
}

/**
 * Starts an approved card the way its kind is assigned: a workflow template run, or a conductor under the
 * bot that opens the workers. The card is taken by the bot, its sessions are attached, and template sessions
 * opened later follow.
 */
export class Dispatcher {
  #deps: DispatchDeps;
  #runCards = new Map<string, string>();
  #attached = new Set<string>();

  constructor(deps: DispatchDeps) {
    this.#deps = deps;
  }

  async dispatch(bot: BotDefinition, cardId: string): Promise<string> {
    const { todos } = this.#deps;
    const card = (await todos.read()).cards.find((each) => each.id === cardId);
    if (!card) throw new DispatchError("카드를 찾을 수 없어요");
    const missing = !card.kind ? "종류" : bot.assignments[card.kind].mode === "none" ? TODO_CARD_KIND_LABEL[card.kind] : !card.worktreePath ? "워크트리" : null;
    if (missing || !card.kind || !card.worktreePath) return this.#handToSia(bot, card, missing ?? "워크트리");
    const assignment = bot.assignments[card.kind];
    const cwd = card.worktreePath;
    await todos.apply({ type: "card-update", cardId, assignee: bot.id }, "sia");

    if (assignment.mode === "template") {
      const template = assignment.templateId ? await this.#deps.template(assignment.templateId) : null;
      if (!template) throw new DispatchError("배정표의 워크플로 템플릿을 찾지 못했어요");
      const expanded = this.#deps.runs.expand(template, cwd, cardBrief(card));
      const started = expanded.ok ? this.#deps.runs.start(expanded.run.id) : expanded;
      if (!started.ok) throw new DispatchError(started.error);
      this.#runCards.set(started.run.id, cardId);
      await todos.apply({ type: "card-activity", cardId, text: `${path.basename(cwd)}에서 ${template.name} 시작` }, "sia");
      await this.follow([started.run]);
      return `템플릿 ${template.name}을 시작했어요`;
    }

    const readonly = assignment.mode === "readonly";
    const sia = await this.#deps.waker.wake(bot, { prompt: null, projects: [cwd], knownProjects: [cwd] });
    this.#deps.orchestration.addScopePath(sia.id, cwd);
    const conductor = openConductorUnder(this.#deps, sia.id, {
      cwd,
      prompt: conductorPrompt(card, readonly),
      knownProjects: [cwd],
      cardId,
      label: card.title,
      ...(readonly ? { workersReadOnly: true } : {}),
    });
    await todos.apply({ type: "session-attach", cardId, sessionId: conductor.id }, "sia");
    await todos.apply({ type: "card-activity", cardId, text: `${path.basename(cwd)}에 지휘자를 엶 (${ASSIGNMENT_LABEL[assignment.mode]})`, sessionId: conductor.id }, "sia");
    this.#deps.orchestration.deliver(
      sia.id,
      `[Agent Control] The person approved card ${cardId} ('${card.title}'). Conductor ${conductor.id} is open on it in ${cwd}, opens its own workers and reports to you. Keep the card's now line current with set_card_now, and close the conductor with close_session when its work is done.`,
      null,
    );
    return "지휘자를 열었어요";
  }

  /**
   * A card the assignment table cannot start by itself — no kind, no worktree, or a person's task — goes to
   * sia's own session, attached to the card, which settles what is missing with the person or fills it in.
   */
  async #handToSia(bot: BotDefinition, card: TodoCard, missing: string): Promise<string> {
    const { todos } = this.#deps;
    const sia = await this.#deps.waker.wake(bot, { prompt: null, projects: card.worktreePath ? [card.worktreePath] : [], knownProjects: [] });
    if (card.worktreePath) this.#deps.orchestration.addScopePath(sia.id, card.worktreePath);
    await todos.apply({ type: "card-update", cardId: card.id, assignee: bot.id }, "sia");
    if (!card.sessionIds.includes(sia.id)) await todos.apply({ type: "session-attach", cardId: card.id, sessionId: sia.id }, "sia");
    await todos.apply({ type: "card-activity", cardId: card.id, text: `시아에게 넘김 (${missing} 정하기부터)`, sessionId: sia.id }, "sia");
    const next =
      missing === "종류"
        ? "Read the card, choose its kind with classify_card, then start it the way its kind is assigned."
        : missing === "워크트리"
          ? "Pick the project and ask for a worktree with request_worktree (or ask the person which one), then start the work there."
          : "This is the person's own task. Ask the person what they want from you, then help directly or open a session or conductor for it.";
    this.#deps.orchestration.deliver(
      sia.id,
      `[Agent Control] The person handed card ${card.id} ('${card.title}') to you. Missing: ${missing}. ${next}\n\n${cardBrief(card)}`,
      null,
    );
    return "시아에게 넘겼어요";
  }

  /** Attaches the sessions a dispatched template run has opened since, so every step shows on its card. */
  async follow(runs: readonly TemplateRun[]): Promise<void> {
    const pending = runs.flatMap((run) => {
      const cardId = this.#runCards.get(run.id);
      return cardId ? Object.values(run.sessions).map((sessionId) => ({ cardId, sessionId })) : [];
    }).filter(({ cardId, sessionId }) => !this.#attached.has(`${cardId}:${sessionId}`));
    if (pending.length === 0) return;
    const board = await this.#deps.todos.read().catch(() => null);
    for (const { cardId, sessionId } of pending) {
      const card = board?.cards.find((each) => each.id === cardId);
      if (!card) continue;
      this.#attached.add(`${cardId}:${sessionId}`);
      if (card.sessionIds.includes(sessionId) || card.ignoredSessionIds.includes(sessionId)) continue;
      await this.#deps.todos.apply({ type: "session-attach", cardId, sessionId }, "sia").catch((error: unknown) => console.warn("[bots] could not attach a template session", cardId, error));
    }
  }
}
