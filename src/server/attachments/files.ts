import { randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appEnv } from "@/common/app/env";

const ATTACHMENT_DIR = path.join(os.tmpdir(), "agent-control", "attachments");
/** Files the canvas points at later, out of the temp folder the OS clears. The daemon lets sessions read it: daemon/main.ts. */
const keptDir = () => path.join(appEnv("DATA_DIR") ?? path.join(os.homedir(), ".local", "share", "agent-control"), "attachments");

/** Where to write a new attachment, in a folder of its own. */
export async function newAttachment(name: string, { keep }: { keep: boolean }): Promise<string> {
  const directory = path.join(keep ? keptDir() : ATTACHMENT_DIR, randomUUID());
  await mkdir(directory, { recursive: true });
  return path.join(directory, name);
}

/** The real file behind `requested` when it lies inside an attachment folder; null otherwise or when it is gone. */
export async function attachedFile(requested: string): Promise<string | null> {
  const file = await realpath(requested).catch(() => null);
  const roots = await Promise.all([ATTACHMENT_DIR, keptDir()].map((dir) => realpath(dir).catch(() => null)));
  return file && roots.some((root) => root && file.startsWith(root + path.sep)) ? file : null;
}
