import { expect, it } from "vitest";
import { fakeExecFile } from "@/server/shared/fakes";
import { recordingScenes, sceneTimes } from "./recordings";

it("takes a scene each second of a short recording, and spreads ten over a long one", () => {
  expect(sceneTimes(3.4)).toEqual([0, 1, 2, 3]);
  const long = sceneTimes(60);
  expect(long).toHaveLength(10);
  expect(long[0]).toBe(0);
  // The last moment itself has no picture left to take.
  expect(long.at(-1)).toBeGreaterThan(59);
  expect(long.at(-1)).toBeLessThan(60);
});

it("keeps the scenes beside the recording and leaves out one that cannot be read", async () => {
  const execFile = fakeExecFile(({ args }) => {
    if (args.includes("1")) throw new Error("no frame");
    return "{}";
  });
  expect(await recordingScenes(execFile, "/kept/a/movie.mp4", 2.5)).toEqual([
    { path: "/kept/a/scene-1.png", at: 0 },
    { path: "/kept/a/scene-3.png", at: 2 },
  ]);
});
