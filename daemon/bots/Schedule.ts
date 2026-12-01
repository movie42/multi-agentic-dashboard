import type { BotDefinition, BotSchedule } from "../../src/common/bots/types.ts";

/** The first check of the day is the morning briefing, the last one also writes the day's wrap-up. */
export type CheckKind = "briefing" | "check" | "wrapup";

export interface ScheduledRun {
  at: number;
  kind: CheckKind;
}

const MINUTE = 60 * 1000;
const SEARCH_DAYS = 8;
/** A wake-up the computer slept through by more than this is skipped rather than run late. */
export const LATE_LIMIT_MS = 10 * MINUTE;
/** The timer looks again at least this often, so changed settings take effect without a restart. */
export const RECHECK_MS = 5 * MINUTE;

/** The check times on one local day, each with its kind. */
export function slotsOn(schedule: BotSchedule, day: Date): ScheduledRun[] {
  if (!schedule.weekdays.includes(day.getDay())) return [];
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), schedule.startHour).getTime();
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), schedule.endHour).getTime();
  const times = Array.from({ length: Math.floor((end - start) / (schedule.intervalMinutes * MINUTE)) + 1 }, (_, index) => start + index * schedule.intervalMinutes * MINUTE);
  return times.map((at, index) => ({ at, kind: index === 0 ? "briefing" : index === times.length - 1 ? "wrapup" : "check" }));
}

/** The next check strictly after `now`; times the app was off for are never made up. */
export function nextRun(schedule: BotSchedule, now: number): ScheduledRun | null {
  const today = new Date(now);
  const days = Array.from({ length: SEARCH_DAYS }, (_, offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
  return days.flatMap((day) => slotsOn(schedule, day)).find((slot) => slot.at > now) ?? null;
}

export interface BotSchedulerDeps {
  list: () => Promise<BotDefinition[]>;
  run: (bot: BotDefinition, kind: CheckKind) => Promise<void>;
  now?: () => number;
  setTimer?: (work: () => void, ms: number) => { unref?: () => void };
}

/** Wakes each bot at its check times while the daemon runs. */
export class BotScheduler {
  #deps: Required<BotSchedulerDeps>;
  #due = new Map<string, ScheduledRun>();

  constructor(deps: BotSchedulerDeps) {
    this.#deps = { now: Date.now, setTimer: (work, ms) => setTimeout(work, ms), ...deps };
  }

  /** Looks at every bot, runs whatever came due, and sets the next look. */
  async tick(): Promise<void> {
    const now = this.#deps.now();
    const bots = await this.#deps.list().catch((error: unknown) => {
      console.error("[bots] could not read the bots for the schedule", error);
      return [];
    });
    for (const bot of bots) {
      const due = this.#due.get(bot.id);
      if (due && due.at <= now) {
        if (now - due.at <= LATE_LIMIT_MS) {
          console.log("[bots] scheduled check", bot.id, due.kind);
          await this.#deps.run(bot, due.kind).catch((error: unknown) => console.error("[bots] scheduled check failed", bot.id, error));
        } else {
          console.log("[bots] skipped a check the computer slept through", bot.id, new Date(due.at).toISOString());
        }
      }
      const next = nextRun(bot.schedule, now);
      if (next) this.#due.set(bot.id, next);
      else this.#due.delete(bot.id);
    }
    const soonest = Math.min(...[...this.#due.values()].map((run) => run.at - now), RECHECK_MS);
    this.#deps.setTimer(() => void this.tick(), Math.max(1000, soonest)).unref?.();
  }

  nextOf(botId: string): ScheduledRun | null {
    return this.#due.get(botId) ?? null;
  }
}
