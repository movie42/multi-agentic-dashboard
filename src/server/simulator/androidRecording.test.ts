import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { ScrcpyPacket } from "@/common/simulator/scrcpyStream";
import type { ExecFileFn } from "@/server/shared/ports";
import { startAndroidRecording } from "./androidRecording";
import { panelsOf } from "./launchScrcpy";

const session = (width: number, height: number): ScrcpyPacket => ({ kind: "session", width, height, bytes: new Uint8Array() });
const packet = (kind: "config" | "key" | "delta", time: number, ...data: number[]): ScrcpyPacket => ({ kind, time, data: Uint8Array.from(data), bytes: new Uint8Array() });

function encoder() {
  const seen = { args: [] as string[], raw: Buffer.alloc(0) };
  const execFile = vi.fn<ExecFileFn>(async (_file, args) => {
    seen.args = args;
    seen.raw = await readFile(args[args.indexOf("-i") + 1] ?? "");
    return { stdout: "", stderr: "" };
  });
  return { seen, execFile };
}

/** The pictures of an IVF file: their time and their bytes. */
function pictures(raw: Buffer, at = 32): [number, ...number[]][] {
  if (at >= raw.length) return [];
  const size = raw.readUInt32LE(at);
  return [[Number(raw.readBigUInt64LE(at + 4)), ...raw.subarray(at + 12, at + 12 + size)], ...pictures(raw, at + 12 + size)];
}

describe("a recording of an Android screen", () => {
  it("begins at the first whole picture and keeps the time between pictures", async () => {
    const { seen, execFile } = encoder();
    const recorder = await startAndroidRecording(execFile);
    [packet("delta", 500, 9), session(100, 200), packet("config", 0, 1), packet("key", 1000, 2), packet("delta", 2_501_000, 3)].forEach(recorder.push);
    expect(await recorder.finish("/kept/recording.mp4")).toBe(2.5);
    expect(pictures(seen.raw)).toEqual([[0, 1, 2], [2_500_000, 3]]);
    expect(seen.args.at(-1)).toBe("/kept/recording.mp4");
    expect(existsSync(seen.args[seen.args.indexOf("-i") + 1] ?? "")).toBe(false);
  });

  it("goes on in one movie of the first size after a fold", async () => {
    const { seen, execFile } = encoder();
    const recorder = await startAndroidRecording(execFile);
    [session(2448, 1848), packet("config", 0, 1), packet("key", 0, 2), session(1248, 1972), packet("config", 0, 7), packet("key", 1_000_000, 8)].forEach(recorder.push);
    expect(await recorder.finish("/kept/recording.mp4")).toBe(1);
    expect(pictures(seen.raw)).toEqual([[0, 1, 2], [1_000_000, 7, 8]]);
    expect(seen.args.join(" ")).toContain("scale=2448:1848");
  });

  it("says what is missing when there is no ffmpeg", async () => {
    const recorder = await startAndroidRecording(async () => Promise.reject(Object.assign(new Error("spawn ffmpeg ENOENT"), { code: "ENOENT" })));
    [session(100, 200), packet("config", 0, 1), packet("key", 0, 2)].forEach(recorder.push);
    await expect(recorder.finish("/kept/recording.mp4")).rejects.toThrow("ffmpeg");
  });
});

it("tells a folding device's panels apart by their size", () => {
  const line = (size: string) => `    DisplayDeviceInfo{"Built-in Screen": uniqueId="local:46", ${size}, modeId 1, density 420}`;
  expect(panelsOf([line("1248 x 1972"), line("2448 x 1848")].join("\n"))).toEqual({ inner: { width: 2448, height: 1848 }, cover: { width: 1248, height: 1972 } });
  expect(panelsOf(line("1080 x 2400"))).toBeNull();
});
