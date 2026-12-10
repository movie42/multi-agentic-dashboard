import type { BotDefinition, BotSchedule } from "../../src/common/bots/types.ts";

const MINUTE = 60 * 1000;
const SEARCH_DAYS = 8;
/** A wake-up the computer slept through by more than this is skipped rather than run late. */
export const LATE_LIMIT_MS = 10 * MINUTE;
/** The timer looks again at least this often, so changed settings take effect without a restart. */
export const RECHECK_MS = 5 * MINUTE;

/** The wake-up times on one local day. */
export function slotsOn(schedule: BotSchedule, day: Date): number[] {
  if (!schedule.weekdays.includes(day.getDay())) return [];
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), schedule.startHour).getTime();
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), schedule.endHour).getTime();
  return Array.from({ length: Math.floor((end - start) / (schedule.intervalMinutes * MINUTE)) + 1 }, (_, index) => start + index * schedule.intervalMinutes * MINUTE);
}

/** The next wake-up strictly after `now`; times the app was off for are never made up. */
export function nextRun(schedule: BotSchedule, now: number): number | null {
  const today = new Date(now);
  const days = Array.from({ length: SEARCH_DAYS }, (_, offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
  return days.flatMap((day) => slotsOn(schedule, day)).find((slot) => slot > now) ?? null;
}

export interface BotSchedulerDeps {
  list: () => Promise<BotDefinition[]>;
  /** Wakes the sia to read her watch list, or gives the request to her open session. */
  run: (bot: BotDefinition) => Promise<void>;
  now?: () => number;
  setTimer?: (work: () => void, ms: number) => { unref?: () => void };
}

/** Wakes each sia whose trigger is on at her times while the daemon runs. */
export class BotScheduler {
  #deps: Required<BotSchedulerDeps>;
  #due = new Map<string, number>();

  constructor(deps: BotSchedulerDeps) {
    this.#deps = { now: Date.now, setTimer: (work, ms) => setTimeout(work, ms), ...deps };
  }

  /** Looks at every sia, runs whatever came due, and sets the next look. */
  async tick(): Promise<void> {
    const now = this.#deps.now();
    const bots = await this.#deps.list().catch((error: unknown) => {
      console.error("[bots] could not read the sias for the schedule", error);
      return [];
    });
    for (const bot of bots) {
      const due = this.#due.get(bot.id);
      if (bot.trigger.on && due !== undefined && due <= now) {
        if (now - due <= LATE_LIMIT_MS) {
          console.log("[bots] scheduled check", bot.id);
          await this.#deps.run(bot).catch((error: unknown) => console.error("[bots] scheduled check failed", bot.id, error));
        } else {
          console.log("[bots] skipped a check the computer slept through", bot.id, new Date(due).toISOString());
        }
      }
      const next = bot.trigger.on ? nextRun(bot.trigger.schedule, now) : null;
      if (next !== null) this.#due.set(bot.id, next);
      else this.#due.delete(bot.id);
    }
    const soonest = Math.min(...[...this.#due.values()].map((at) => at - now), RECHECK_MS);
    this.#deps.setTimer(() => void this.tick(), Math.max(1000, soonest)).unref?.();
  }

  nextOf(botId: string): number | null {
    return this.#due.get(botId) ?? null;
  }
}
