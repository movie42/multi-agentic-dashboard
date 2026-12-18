import {
  HANDOFF_ATTEMPTS,
  HANDOFF_COMMAND,
  HANDOFF_COOLDOWN_MS,
  HANDOFF_DELAY_MS,
  WORKER_HANDOFF_PERCENT,
  continueText,
  handoffPathOf,
  type HandoffFailure,
  type WorkerHandoffState,
} from "../../src/common/handoff/worker.ts";
import type { ConductorLaunch } from "../../src/common/orchestration/types.ts";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import type { Orchestration } from "../orchestration/Orchestration.ts";
import { backgroundOnScreen } from "./background.ts";

/**
 * A handoff between opening the fresh session and closing the old one, saved so a daemon restart can finish
 * it. Ids are conversation ids, the ones restored sessions come back under.
 */
export interface HandoffEntry {
  old: string;
  fresh: string;
  phase: "launched" | "moved";
}

export interface WorkerHandoffDeps {
  orchestration: Orchestration;
  get: (id: string) => RunnerSession | null;
  launch: (request: RunnerLaunchRequest) => RunnerSession;
  close: (id: string) => boolean;
  screen: (id: string) => Promise<string[] | null>;
  /** The file's text, or null when it does not exist. */
  readFile: (path: string) => Promise<string | null>;
  setTimer?: (work: () => Promise<void>, ms: number) => void;
  now?: () => number;
  percent?: number;
  onChange?: () => void;
  saveJournal?: (entries: HandoffEntry[]) => void;
  /** The old conversation continues in the new one; the past sessions list links the two. */
  recordLineage?: (from: string, to: string) => void;
}

/**
 * Moves a worker session into a fresh one before Claude Code auto-compacts it: the session writes a handoff
 * document with /handoff, a fresh session in the same worktree reads it, and once the fresh one has answered,
 * the report lines move over and the old session closes. Sessions that report to someone go automatically;
 * any session goes when the person asks.
 */
export class WorkerHandoff {
  #deps: Required<WorkerHandoffDeps>;
  #pending = new Map<string, symbol>();
  /** 넘기기 pressed while the session was busy: it hands off at the next turn's end it can. */
  #reserved = new Set<string>();
  /** Sessions in their /handoff turn. */
  #turns = new Set<string>();
  /** Fresh session → the old one it replaces, until the fresh one's first answer. */
  #awaiting = new Map<string, string>();
  #failures = new Map<string, number>();
  #failed = new Map<string, HandoffFailure>();
  #cooldownUntil = new Map<string, number>();
  #from = new Map<string, string>();
  #entries: HandoffEntry[] = [];
  /** The journal keys a fresh session was written under at launch; its conversation id may come only later. */
  #journalKeys = new Map<string, { old: string; fresh: string }>();

  constructor(deps: WorkerHandoffDeps) {
    this.#deps = {
      setTimer: (work, ms) => void setTimeout(() => void work().catch((error: unknown) => console.error("[handoff] failed", error)), ms),
      now: Date.now,
      percent: WORKER_HANDOFF_PERCENT,
      onChange: () => {},
      saveJournal: () => {},
      recordLineage: () => {},
      ...deps,
    };
  }

  /** Whether the session's work is reported to someone: those are handed off without being asked. */
  reportsUp(id: string): boolean {
    return this.#deps.orchestration.links().some((link) => link.kind === "report" && link.from === id);
  }

  stateOf(id: string): WorkerHandoffState | null {
    if (this.#reserved.has(id) || this.#turns.has(id) || [...this.#awaiting.values()].includes(id)) return { phase: "handing-off" };
    const reason = this.#failed.get(id);
    return reason ? { phase: "failed", reason } : null;
  }

  /** The fresh session a handoff opened names the one it replaces from the start, so its box can take that one's spot. */
  handedOverFrom(id: string): string | null {
    return this.#from.get(id) ?? this.#awaiting.get(id) ?? null;
  }

  decorate(sessions: RunnerSession[]): RunnerSession[] {
    return sessions.map((session) => ({ ...session, handoff: this.stateOf(session.id), handedOverFrom: this.handedOverFrom(session.id) }));
  }

  /**
   * Called before the orchestration lines fire on a Stop: a fresh session's first answer takes over the old
   * session's lines first, so that answer is already reported from the fresh session. True when it was one.
   */
  beforeStop(id: string): boolean {
    const old = this.#awaiting.get(id);
    if (old === undefined) return false;
    this.#awaiting.delete(id);
    this.#finish(old, id);
    return true;
  }

  /**
   * Called after the orchestration lines on a Stop. "handoff" when the turn was the /handoff turn, whose
   * answer is no one's business but this class's.
   */
  async turnEnded(id: string, answer: string | null): Promise<"handoff" | null> {
    if (this.#turns.delete(id)) {
      await this.#launchFrom(id, answer);
      return "handoff";
    }
    if (this.#reserved.has(id) ? !this.#pending.has(id) : this.#isDue(id)) this.#schedule(id);
    return null;
  }

  /** A person typed into the session: a handoff waiting or under way gives way to them. */
  personPrompted(id: string): void {
    const cancelled = [this.#pending.delete(id), this.#reserved.delete(id), this.#turns.delete(id)].some(Boolean);
    const fresh = [...this.#awaiting].find(([, old]) => old === id)?.[0];
    if (fresh !== undefined) {
      this.#awaiting.delete(fresh);
      this.#dropEntry(fresh);
      this.#deps.close(fresh);
    }
    if (!cancelled && fresh === undefined) return;
    this.#deps.orchestration.release(id);
    console.log("[handoff] a person typed; handoff called off", id);
    this.#deps.onChange();
  }

  /**
   * The person pressed 넘기기: the same sequence, whatever the session's context or lines. A busy session — at
   * work, waiting on a question, running something in the background — hands off once it is free.
   */
  async request(id: string): Promise<"started" | "reserved" | "refused"> {
    const session = this.#deps.get(id);
    if (!session || session.kind !== "claude" || session.status === "exited" || this.#deps.orchestration.conductor(id)?.bot) return "refused";
    if (this.stateOf(id)?.phase === "handing-off") return "reserved";
    this.#pending.delete(id);
    if (await this.#start(id)) return "started";
    this.#reserved.add(id);
    this.#failed.delete(id);
    if (session.status === "idle") this.#retry(id);
    this.#deps.onChange();
    return "reserved";
  }

  /**
   * A reservation on an idle session gets no Stop to wait for, such as one running a background task: it is
   * tried again until it starts. A session at work or on a question is left to its next Stop.
   */
  #retry(id: string): void {
    this.#deps.setTimer(async () => {
      if (!this.#reserved.has(id)) return;
      const session = this.#deps.get(id);
      if (!session || session.status === "exited") {
        this.#reserved.delete(id);
        this.#deps.onChange();
        return;
      }
      if (session.status === "idle" && !this.#pending.has(id) && !(await this.#start(id))) this.#retry(id);
    }, HANDOFF_DELAY_MS);
  }

  /**
   * Called when the daemon's sessions change. A fresh session gone before its first answer leaves the old one
   * to go on; reservations and handed-over marks of gone sessions are dropped.
   */
  sessionsChanged(liveIds: ReadonlySet<string>): void {
    const lost = [...this.#awaiting].filter(([fresh]) => !liveIds.has(fresh));
    lost.forEach(([fresh, old]) => {
      this.#awaiting.delete(fresh);
      this.#dropEntry(fresh);
      this.#fail(old, "launch-failed");
    });
    [...this.#reserved].filter((id) => !liveIds.has(id)).forEach((id) => this.#reserved.delete(id));
    [...this.#from.keys()].filter((id) => !liveIds.has(id)).forEach((id) => this.#from.delete(id));
  }

  /**
   * After a restart: a handoff whose fresh session came back is finished, one whose fresh session did not is
   * dropped, and the old session goes on. A /handoff turn under way is simply forgotten.
   */
  recover(entries: readonly HandoffEntry[]): void {
    this.#entries = [...entries];
    entries.forEach((entry) => {
      if (entry.phase === "launched" && this.#deps.get(entry.fresh) !== null) {
        this.#finish(entry.old, entry.fresh);
        return;
      }
      if (entry.phase === "moved") {
        this.#from.set(entry.fresh, entry.old);
        if (this.#deps.get(entry.old)) this.#deps.close(entry.old);
        return;
      }
      console.log("[handoff] undone after a restart; the old session goes on", entry.old);
    });
    this.#setEntries([]);
  }

  #isDue(id: string): boolean {
    const session = this.#deps.get(id);
    if (!session || session.kind !== "claude" || this.#deps.orchestration.conductor(id)?.bot) return false;
    if (this.#pending.has(id) || this.stateOf(id)?.phase === "handing-off") return false;
    if ((this.#failures.get(id) ?? 0) >= HANDOFF_ATTEMPTS || this.#deps.now() < (this.#cooldownUntil.get(id) ?? 0)) return false;
    return this.reportsUp(id) && (session.context?.percent ?? 0) >= this.#deps.percent;
  }

  #schedule(id: string): void {
    const token = Symbol(id);
    this.#pending.set(id, token);
    this.#deps.setTimer(async () => {
      if (this.#pending.get(id) !== token) return;
      this.#pending.delete(id);
      await this.#start(id);
    }, HANDOFF_DELAY_MS);
  }

  async #start(id: string): Promise<boolean> {
    const { orchestration } = this.#deps;
    // The screen is read first: the session may take a prompt while it is read.
    const background = backgroundOnScreen((await this.#deps.screen(id)) ?? []);
    if (background || !orchestration.isFree(id)) return false;
    orchestration.deliver(id, HANDOFF_COMMAND, null);
    orchestration.hold(id);
    this.#reserved.delete(id);
    this.#turns.add(id);
    this.#failed.delete(id);
    console.log("[handoff] asked for a handoff document", id);
    this.#deps.onChange();
    return true;
  }

  async #launchFrom(id: string, answer: string | null): Promise<void> {
    const old = this.#deps.get(id);
    const path = handoffPathOf(answer);
    const text = path ? await this.#deps.readFile(path) : null;
    const failure: HandoffFailure | null = !answer?.trim() || !old ? "turn-failed" : !path ? "no-path-line" : text === null ? "missing-file" : !text.trim() ? "empty-file" : null;
    if (failure || !old || !path) {
      this.#fail(id, failure ?? "turn-failed");
      return;
    }
    const was = this.#deps.orchestration.conductor(id);
    const conductor: ConductorLaunch | null = was ? { scope: was.scope, knownProjects: was.knownProjects } : null;
    const fresh = this.#tryLaunch({
      cwd: old.cwd,
      prompt: continueText(path),
      ...(old.modelId ? { model: old.modelId } : {}),
      ...(old.effort ? { effort: old.effort } : {}),
      ...(old.permissionMode ? { permissionMode: old.permissionMode } : {}),
      ...(conductor ? { conductor } : {}),
      ...(old.agent ? { harness: old.agent.harness, secrets: old.agent.secrets } : {}),
    });
    if (!fresh) {
      this.#fail(id, "launch-failed");
      return;
    }
    if (conductor) this.#deps.orchestration.addConductor(fresh.id, conductor);
    this.#awaiting.set(fresh.id, id);
    this.#cooldownUntil.set(fresh.id, this.#deps.now() + HANDOFF_COOLDOWN_MS);
    const keys = { old: this.#key(id), fresh: this.#key(fresh.id) };
    this.#journalKeys.set(fresh.id, keys);
    this.#setEntries([...this.#entries, { ...keys, phase: "launched" }]);
    console.log("[handoff] opened the fresh session", id, "->", fresh.id, path);
    this.#deps.onChange();
  }

  #tryLaunch(request: RunnerLaunchRequest): RunnerSession | null {
    try {
      return this.#deps.launch(request);
    } catch (error) {
      console.warn("[handoff] the fresh session did not start", error);
      return null;
    }
  }

  #fail(id: string, reason: HandoffFailure): void {
    this.#failures.set(id, (this.#failures.get(id) ?? 0) + 1);
    this.#failed.set(id, reason);
    this.#deps.orchestration.release(id);
    console.warn("[handoff] failed; the session goes on", id, reason);
    this.#deps.onChange();
  }

  #finish(old: string, fresh: string): void {
    const launchedAs = this.#journalKeys.get(fresh)?.fresh ?? fresh;
    this.#deps.orchestration.handover(old, fresh);
    this.#setEntries(this.#entries.map((each) => (each.fresh === launchedAs ? { ...each, phase: "moved" as const } : each)));
    this.#deps.recordLineage(this.#journalKeys.get(fresh)?.old ?? this.#key(old), this.#key(fresh));
    this.#from.set(fresh, old);
    this.#failures.delete(old);
    this.#failed.delete(old);
    this.#deps.close(old);
    this.#dropEntry(fresh);
    console.log("[handoff] handed over", old, "->", fresh);
    this.#deps.onChange();
  }

  #dropEntry(fresh: string): void {
    const launchedAs = this.#journalKeys.get(fresh)?.fresh ?? this.#key(fresh);
    this.#journalKeys.delete(fresh);
    this.#setEntries(this.#entries.filter((entry) => entry.fresh !== launchedAs));
  }

  #key(id: string): string {
    return this.#deps.get(id)?.conversationId ?? id;
  }

  #setEntries(entries: HandoffEntry[]): void {
    this.#entries = entries;
    this.#deps.saveJournal(entries);
  }
}
