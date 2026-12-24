import path from "node:path";
import type { ExecFileFn } from "@/server/shared/ports";
import { cliFile, scriptEnv } from "./serveSim";

const SCENE_LIMIT = 10;
/** The last picture lies a little before the end. */
const TAIL_SECONDS = 0.2;
const SCENE_TIMEOUT_MS = 20_000;

/** The moments to show of a recording, in seconds. */
export function sceneTimes(seconds: number): number[] {
  if (seconds < SCENE_LIMIT) return Array.from({ length: Math.floor(seconds) + 1 }, (_, index) => index);
  return Array.from({ length: SCENE_LIMIT }, (_, index) => Math.round(((seconds - TAIL_SECONDS) * index * 100) / (SCENE_LIMIT - 1)) / 100);
}

/** Pictures out of a recording, kept beside it: a session can look at a picture but not at a movie. */
export async function recordingScenes(execFile: ExecFileFn, file: string, seconds: number): Promise<{ path: string; at: number }[]> {
  const scenes = await Promise.all(
    sceneTimes(seconds).map(async (at, index) => {
      const picture = path.join(path.dirname(file), `scene-${index + 1}.png`);
      try {
        await execFile(process.execPath, [cliFile(), "record", "frame", file, "-t", String(at), "-o", picture], { timeout: SCENE_TIMEOUT_MS, env: scriptEnv() });
        return [{ path: picture, at }];
      } catch (error) {
        console.warn("[simulator] scene not taken", file, at, error instanceof Error ? error.message : error);
        return [];
      }
    }),
  );
  return scenes.flat();
}
