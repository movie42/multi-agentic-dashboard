import type { BotDefinition, BriefingDay } from "../../src/common/bots/types.ts";
import type { RunnerSession } from "../../src/common/runner/types.ts";
import type { BotBriefings } from "./briefing.ts";
import type { BotWaker } from "./BotWaker.ts";
import { checkPrompt } from "./checkPrompt.ts";
import { gatherProgress, progressMarkdown, progressPorts, type ProgressPorts } from "./progressBriefing.ts";
import type { TodoAccess } from "./todoClient.ts";

export interface BotChecksDeps {
  waker: Pick<BotWaker, "rotate" | "wake">;
  briefings: BotBriefings;
  todos?: TodoAccess;
  sessions: () => RunnerSession[];
  now?: () => number;
  /** Where a rebuilt briefing reads sessions, answers, git and pull requests from. */
  progress?: ProgressPorts;
}

/** One check on request: an idle bot starts it in a fresh conversation, a busy or sleeping one gets it as it is. */
export class BotChecks {
  #deps: Required<Omit<BotChecksDeps, "todos">> & Pick<BotChecksDeps, "todos">;

  constructor(deps: BotChecksDeps) {
    this.#deps = { now: Date.now, progress: progressPorts(deps.sessions), ...deps };
  }

  /**
   * Rebuilds today's briefing now from how far each card's sessions got: their last answers, the worktree's git and
   * its pull request, not the column the card sits in.
   */
  async syncBriefing(bot: BotDefinition): Promise<BriefingDay> {
    const { todos } = this.#deps;
    if (!todos) throw new Error("할일 보드에 연결되지 않았어요.");
    const now = this.#deps.now();
    const cards = await gatherProgress(await todos.read(), this.#deps.progress);
    return this.#deps.briefings.saveSyncedBriefing(bot.id, progressMarkdown(cards), now);
  }

  async run(bot: BotDefinition): Promise<RunnerSession> {
    const projects = bot.watch.map((watch) => watch.project);
    const prompt = checkPrompt(bot, this.#deps.now());
    return (await this.#deps.waker.rotate(bot, "check", { prompt })) ?? (await this.#deps.waker.wake(bot, { prompt, projects, knownProjects: projects }));
  }
}
