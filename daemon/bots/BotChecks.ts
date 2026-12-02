import type { BotDefinition, BriefingDay } from "../../src/common/bots/types.ts";
import type { RunnerSession } from "../../src/common/runner/types.ts";
import type { BotBriefings } from "./briefing.ts";
import { wrapupMarkdown } from "./briefing.ts";
import type { BotWaker } from "./BotWaker.ts";
import { checkPrompt } from "./checkPrompt.ts";
import { gatherProgress, progressMarkdown, progressPorts, type ProgressPorts } from "./progressBriefing.ts";
import type { CheckKind } from "./Schedule.ts";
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

/**
 * One check: an idle bot starts it in a fresh conversation, a busy or sleeping one gets it as it is. The last
 * check of the day also writes the wrap-up from the board.
 */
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

  async run(bot: BotDefinition, kind: CheckKind): Promise<RunnerSession> {
    const now = this.#deps.now();
    const projects = bot.watch.map((watch) => watch.project);
    const prompt = checkPrompt(bot, kind, now);
    const session = (await this.#deps.waker.rotate(bot, "check", { prompt })) ?? (await this.#deps.waker.wake(bot, { prompt, projects, knownProjects: projects }));
    if (kind === "wrapup") await this.writeWrapup(bot, now);
    return session;
  }

  async writeWrapup(bot: BotDefinition, now: number): Promise<void> {
    const { todos } = this.#deps;
    if (!todos) return;
    try {
      const board = await todos.read();
      const sessions = new Map(this.#deps.sessions().map((session) => [session.id, session]));
      const waitingOnMe = (card: { sessionIds: string[] }) =>
        card.sessionIds.some((id) => {
          const session = sessions.get(id);
          return session !== undefined && session.status !== "exited" && (session.status === "waiting" || session.permission !== null);
        });
      await this.#deps.briefings.saveWrapup(bot.id, wrapupMarkdown(board, now, waitingOnMe), now);
    } catch (error) {
      console.error("[bots] wrap-up failed", bot.id, error);
    }
  }
}
