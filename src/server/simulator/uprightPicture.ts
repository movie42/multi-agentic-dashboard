import { readFile, rm } from "node:fs/promises";
import type { ExecFileFn } from "@/server/shared/ports";

/** Letters still read at this size, and an agent looks many times. */
const LONG_SIDE = 1100;

/** Turns the picture in the file by that many degrees clockwise, and tells a small copy in base64. */
export async function uprightPicture(execFile: ExecFileFn, file: string, rotation: number): Promise<string> {
  if (rotation !== 0) await execFile("sips", ["-r", String(rotation), file], { timeout: 10_000 });
  const small = `${file}.small.jpg`;
  await execFile("sips", ["-Z", String(LONG_SIDE), "-s", "formatOptions", "70", file, "--out", small], { timeout: 10_000 });
  const data = await readFile(small, "base64");
  await rm(small, { force: true });
  return data;
}
