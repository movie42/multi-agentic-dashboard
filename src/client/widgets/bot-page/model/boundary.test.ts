import { describe, expect, it } from "vitest";
import { boundaryBetween, segmentRange } from "./boundary";

const at = (month: number, day: number, hour: number, minute = 0, year = 2026) => new Date(year, month - 1, day, hour, minute).getTime();
const now = at(12, 1, 18);

describe("boundaryBetween", () => {
  it("opens the thread with the day it starts on", () => {
    expect(boundaryBetween(null, at(12, 1, 9), now)).toEqual({ kind: "date", label: "12월 1일 화요일" });
  });

  it("marks a new day with its date, and a later conversation on the same day with its time only", () => {
    expect(boundaryBetween(at(11, 30, 17), at(12, 1, 9), now)).toEqual({ kind: "date", label: "12월 1일 화요일" });
    expect(boundaryBetween(at(12, 1, 10), at(12, 1, 14), now)).toEqual({ kind: "time", label: "오후 2:00" });
  });

  it("names the year for a day in another year", () => {
    expect(boundaryBetween(null, at(12, 31, 9, 0, 2025), now)).toEqual({ kind: "date", label: "2025년 12월 31일 수요일" });
  });
});

describe("segmentRange", () => {
  it("names the day and the start and end times, and the end day when it ran past midnight", () => {
    expect(segmentRange({ startedAt: at(12, 1, 9), endedAt: at(12, 1, 9, 40) }, now)).toBe("12월 1일 화요일 오전 9:00–오전 9:40");
    expect(segmentRange({ startedAt: at(11, 30, 23), endedAt: at(12, 1, 1) }, now)).toBe("11월 30일 월요일 오후 11:00 – 12월 1일 화요일 오전 1:00");
  });

  it("shows only the start when the conversation ended within the same minute", () => {
    expect(segmentRange({ startedAt: at(12, 1, 11, 30), endedAt: at(12, 1, 11, 30) + 40_000 }, now)).toBe("12월 1일 화요일 오전 11:30");
  });
});
