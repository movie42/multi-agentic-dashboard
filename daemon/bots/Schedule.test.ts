import { describe, expect, it } from "vitest";
import { defaultSia } from "../../src/common/bots/types.ts";
import { BotScheduler, nextRun, slotsOn } from "./Schedule.ts";

const schedule = defaultSia(0).schedule;
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

describe("schedule", () => {
  it("checks hourly from 8 to 17 on a weekday, briefing first and wrap-up last", () => {
    const slots = slotsOn(schedule, new Date(2026, 11, 1));
    expect(slots).toHaveLength(10);
    expect(slots[0]).toEqual({ at: at(1, 8), kind: "briefing" });
    expect(slots[1]?.kind).toBe("check");
    expect(slots.at(-1)).toEqual({ at: at(1, 17), kind: "wrapup" });
  });

  it("skips the weekend and never makes up hours already past", () => {
    expect(nextRun(schedule, at(1, 9, 30))).toEqual({ at: at(1, 10), kind: "check" });
    expect(nextRun(schedule, at(4, 17, 1))).toEqual({ at: at(7, 8), kind: "briefing" });
    expect(slotsOn(schedule, new Date(2026, 11, 5))).toEqual([]);
  });

  it("runs a due check, skips one the computer slept through, and sets the next", async () => {
    const clock = { now: at(1, 7, 59) };
    const runs: string[] = [];
    const scheduler = new BotScheduler({ list: async () => [defaultSia(0)], run: async (_, kind) => void runs.push(kind), now: () => clock.now, setTimer: () => ({}) });
    await scheduler.tick();
    clock.now = at(1, 8, 1);
    await scheduler.tick();
    expect(runs).toEqual(["briefing"]);
    clock.now = at(1, 10, 30);
    await scheduler.tick();
    expect(runs).toEqual(["briefing"]);
    expect(scheduler.nextOf("sia")).toEqual({ at: at(1, 11), kind: "check" });
  });
});
