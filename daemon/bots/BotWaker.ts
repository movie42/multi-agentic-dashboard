import { CONTEXT_LIMIT_PERCENT, handoffText, isNotice, type HandoffCarry, type RotateReason } from "../../src/common/bots/thread.ts";
import type { BotDefinition } from "../../src/common/bots/types.ts";
import type { ConductorLaunch } from "../../src/common/orchestration/types.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import type { Orchestration } from "../orchestration/Orchestration.ts";
import { botHomeOf, botRole } from "./botHome.ts";
import { recentExchanges } from "./handoff.ts";
import { claudeTranscripts, type TranscriptSource } from "./transcripts.ts";

/** How long after a turn the bot must still be idle before it is moved, so a message typed right then is not cut off. */
export const ROTATE_DELAY_MS = 5_000;
const HANDOFF_EXCHANGES = 5;

export interface BotWakerDeps {
  orchestration: Orchestration;
  list: () => RunnerSession[];
  launch: (request: RunnerLaunchRequest) => RunnerSession;
  close: (id: string) => boolean;
  botsFolder: string;
  bot: (id: string) => Promise<BotDefinition | null>;
  role?: (bot: BotDefinition, home: string, others: readonly BotDefinition[]) => Promise<string>;
  /** Every sia, so each one's rules name the others and their areas. */
  allBots?: () => Promise<BotDefinition[]>;
  transcripts?: TranscriptSource;
  setTimer?: (work: () => Promise<void>, ms: number) => void;
  /** Asks the app server to copy the bot's transcripts into its database. */
  copyThread?: (botId: string) => void;
  /** Records a folder as trusted in Claude Code's config, so a sia's session in a new home opens without the trust dialog. */
  trustFolder?: (folder: string) => Promise<unknown>;
}

export interface WakeRequest {
  prompt: string | null;
  /** Folders the bot may open workers in; when it is already awake its scope stays as it was. */
  projects: string[];
  knownProjects: string[];
}

interface Pending {
  reason: Extract<RotateReason, "bot" | "context">;
  note: string | null;
}

/**
 * Sends words to a bot: into its open session when awake, otherwise it wakes with them. The person sees one
 * chat with the bot; behind it the bot is moved into a fresh conversation whenever it is idle at a check, asked
 * for it, or its context filled up. Each fresh conversation opens with the end of the last one.
 */
export class BotWaker {
  #deps: Required<BotWakerDeps>;
  #pending = new Map<string, Pending>();

  constructor(deps: BotWakerDeps) {
    this.#deps = {
      role: botRole,
      allBots: async () => [],
      transcripts: claudeTranscripts,
      setTimer: (work, ms) => void setTimeout(() => void work().catch((error: unknown) => console.error("[bots] rotation failed", error)), ms),
      copyThread: () => {},
      trustFolder: async () => {},
      ...deps,
    };
  }

  awake(botId: string): RunnerSession | null {
    return this.#deps.list().find((session) => session.status !== "exited" && this.#deps.orchestration.conductor(session.id)?.bot === botId) ?? null;
  }

  async wake(bot: BotDefinition, request: WakeRequest): Promise<RunnerSession> {
    const awake = this.awake(bot.id);
    if (awake) {
      if (request.prompt) this.#deps.orchestration.deliver(awake.id, request.prompt, null, !isNotice(request.prompt));
      return awake;
    }
    const home = botHomeOf(this.#deps.botsFolder, bot.id);
    await this.#trustBotsFolder();
    const carry = this.#excerpt(bot, await this.#deps.transcripts.latest(home));
    const role = await this.#deps.role(bot, home, await this.#deps.allBots());
    // Another wake may have opened the bot while this one read its files; hand the words to that session instead.
    const woken = this.awake(bot.id);
    if (woken) {
      if (request.prompt) this.#deps.orchestration.deliver(woken.id, request.prompt, null, !isNotice(request.prompt));
      return woken;
    }
    const prompt = carry ? handoffText("wake", carry, request.prompt) : request.prompt;
    const scope = { kind: "app" as const, root: home, paths: [], projects: [...new Set(request.projects)] };
    return this.#launch(bot, prompt, { scope, knownProjects: [...new Set(request.knownProjects)], bot: bot.id }, role, request.prompt);
  }

  /**
   * Replaces the idle bot's session with a fresh one: same scope and lines, its rules and MEMORY.md read again,
   * and a first message carrying the bot's note (or the end of the last conversation) and `prompt`.
   * Null when the bot is asleep or busy.
   */
  async rotate(bot: BotDefinition, reason: RotateReason, extra: { prompt?: string | null; note?: string | null }): Promise<RunnerSession | null> {
    const { orchestration } = this.#deps;
    const old = this.awake(bot.id);
    const was = old ? orchestration.conductor(old.id) : null;
    if (!old || !was || !orchestration.isFree(old.id)) return null;
    const home = botHomeOf(this.#deps.botsFolder, bot.id);
    await this.#trustBotsFolder();
    const carry: HandoffCarry | null = extra.note?.trim() ? { kind: "note", text: extra.note } : this.#excerpt(bot, await this.#deps.transcripts.of(old));
    const role = await this.#deps.role(bot, home, await this.#deps.allBots());
    if (!orchestration.isFree(old.id) || this.awake(bot.id)?.id !== old.id) return null;
    const fresh = this.#launch(bot, handoffText(reason, carry, extra.prompt ?? null), { scope: was.scope, knownProjects: was.knownProjects, bot: bot.id }, role, extra.prompt ?? null);
    orchestration.handover(old.id, fresh.id);
    this.#pending.delete(old.id);
    this.#deps.close(old.id);
    console.log("[bots] moved to a fresh conversation", bot.id, reason, old.id, "->", fresh.id);
    return fresh;
  }

  /** The bot asked to continue in a fresh conversation once its current turn ends. */
  requestRotation(sessionId: string, note: string | null): void {
    this.#pending.set(sessionId, { reason: "bot", note });
  }

  /**
   * A bot's turn ended: its words are copied into storage, and if it asked for it or its context is past the limit,
   * it moves to a fresh conversation once it is still idle a moment later.
   */
  turnEnded(sessionId: string): void {
    const botId = this.#deps.orchestration.conductor(sessionId)?.bot;
    const session = this.#deps.list().find((each) => each.id === sessionId);
    if (!botId || !session) return;
    this.#deps.copyThread(botId);
    if (!this.#pending.has(sessionId) && (session.context?.percent ?? 0) >= CONTEXT_LIMIT_PERCENT) this.#pending.set(sessionId, { reason: "context", note: null });
    const pending = this.#pending.get(sessionId);
    if (!pending) return;
    this.#deps.setTimer(async () => {
      const bot = await this.#deps.bot(botId);
      if (bot && this.awake(botId)?.id === sessionId) await this.rotate(bot, pending.reason, { note: pending.note });
    }, ROTATE_DELAY_MS);
  }

  /** Trust on the bots folder covers every sia's home under it, the ones made after this call included. */
  async #trustBotsFolder(): Promise<void> {
    await this.#deps.trustFolder(this.#deps.botsFolder).catch((error: unknown) => console.warn("[bots] could not record the bots folder as trusted", error));
  }

  #excerpt(bot: BotDefinition, transcript: string | null): HandoffCarry | null {
    const text = transcript ? recentExchanges(transcript, bot.name, HANDOFF_EXCHANGES) : "";
    return text ? { kind: "excerpt", text } : null;
  }

  /** `words` is the message inside `prompt`, without the handoff around it. */
  #launch(bot: BotDefinition, prompt: string | null, conductor: ConductorLaunch, role: string, words: string | null): RunnerSession {
    const session = this.#deps.launch({
      cwd: conductor.scope.root,
      ...(prompt ? { prompt } : {}),
      conductor,
      extraRole: role,
    });
    this.#deps.orchestration.addConductor(session.id, conductor);
    if (prompt) this.#deps.orchestration.openedWith(session.id, words !== null && !isNotice(words));
    return session;
  }
}
