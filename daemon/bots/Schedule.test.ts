import { describe, expect, it } from "vitest";
import { defaultSia, DEFAULT_SCHEDULE, type BotDefinition } from "../../src/common/bots/types.ts";
import { BotScheduler, nextRun, slotsOn } from "./Schedule.ts";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const watcher: BotDefinition = { ...defaultSia(0), id: "slack", name: "Slack 감시", isDefault: false, trigger: { on: true, schedule: DEFAULT_SCHEDULE } };

describe("schedule", () => {
  it("starts off for a new sia, with weekdays 8 to 17 hourly ready to turn on", () => {
    expect(defaultSia(0).trigger).toEqual({ on: false, schedule: { weekdays: [1, 2, 3, 4, 5], startHour: 8, endHour: 17, intervalMinutes: 60 } });
    expect(slotsOn(DEFAULT_SCHEDULE, new Date(2026, 11, 1))).toHaveLength(10);
  });

  it("skips the weekend and the hours outside, and never makes up hours already past", () => {
    expect(nextRun(DEFAULT_SCHEDULE, at(1, 9, 30))).toBe(at(1, 10));
    expect(nextRun(DEFAULT_SCHEDULE, at(4, 17, 1))).toBe(at(7, 8));
    expect(slotsOn(DEFAULT_SCHEDULE, new Date(2026, 11, 5))).toEqual([]);
  });

  it("wakes a sia whose trigger is on when her time comes, leaves one whose trigger is off, and skips a time the computer slept through", async () => {
    const clock = { now: at(1, 7, 59) };
    const runs: string[] = [];
    const scheduler = new BotScheduler({ list: async () => [defaultSia(0), watcher], run: async (bot) => void runs.push(bot.id), now: () => clock.now, setTimer: () => ({}) });
    await scheduler.tick();
    clock.now = at(1, 8, 1);
    await scheduler.tick();
    expect(runs).toEqual(["slack"]);
    clock.now = at(1, 10, 30);
    await scheduler.tick();
    expect(runs).toEqual(["slack"]);
    expect(scheduler.nextOf("slack")).toBe(at(1, 11));
    expect(scheduler.nextOf("sia")).toBeNull();
  });
});
