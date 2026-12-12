import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { sketchFileSchema } from "@/common/sketch/schema";
import type { SketchItem } from "@/common/sketch/types";
import { isMissing, parseJson, type Report } from "../shared/fallback";

type SketchFile = { boards: Record<string, SketchItem[]> };

/** Every canvas's memos and drawings in one file on this machine, so the Dock app and browsers share them. */
/**
 * A board saved from the client wins, except over an answer the daemon wrote after that board was read:
 * a note whose stored answer is newer than the saved one keeps the stored text, and an agent the
 * daemon started keeps its session.
 */
function keepAnswers(stored: SketchItem[], incoming: SketchItem[]): SketchItem[] {
  const answers = new Map(stored.flatMap((item) => (item.kind === "note" && item.answeredAt !== undefined ? [[item.id, item] as const] : [])));
  const sessions = new Map(stored.flatMap((item) => (item.kind === "agent" && item.sessionId !== null ? [[item.id, item.sessionId] as const] : [])));
  return incoming.map((item) => {
    if (item.kind === "agent") {
      // The daemon starts an agent when its turn comes; a board saved before that has no session yet.
      const started = sessions.get(item.id);
      return item.sessionId === null && started !== undefined ? { ...item, sessionId: started } : item;
    }
    const answer = item.kind === "note" ? answers.get(item.id) : undefined;
    return item.kind === "note" && answer?.answeredAt !== undefined && answer.answeredAt > (item.answeredAt ?? 0) ? { ...item, text: answer.text, answeredAt: answer.answeredAt } : item;
  });
}

export class SketchStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly warn: Report,
    private readonly now: () => number = Date.now,
  ) {}

  read(key: string): Promise<SketchItem[]> {
    return this.serialized(async () => (await this.load()).boards[key] ?? []);
  }

  all(): Promise<Record<string, SketchItem[]>> {
    return this.serialized(async () => (await this.load()).boards);
  }

  write(key: string, items: SketchItem[]): Promise<void> {
    return this.serialized(async () => {
      const { boards } = await this.load();
      const rest = Object.fromEntries(Object.entries(boards).filter(([name]) => name !== key));
      const kept = keepAnswers(boards[key] ?? [], items);
      await this.save({ boards: kept.length > 0 ? { ...rest, [key]: kept } : rest });
    });
  }

  /** Edits every canvas at once; `edit` returns null when nothing changes, and the file is left alone. */
  update(edit: (boards: Record<string, SketchItem[]>) => Record<string, SketchItem[]> | null): Promise<void> {
    return this.serialized(async () => {
      const next = edit((await this.load()).boards);
      if (next) await this.save({ boards: next });
    });
  }

  private serialized<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async load(): Promise<SketchFile> {
    const text = await readFile(this.file, "utf8").catch((error: unknown) => {
      if (isMissing(error)) return null;
      throw error;
    });
    if (text === null) return { boards: {} };
    const parsed = sketchFileSchema.safeParse(parseJson(text));
    if (parsed.success) return parsed.data;
    const backup = `${this.file}.${this.now()}.bak`;
    await rename(this.file, backup);
    this.warn("sketches", new Error("sketch file was unreadable; moved aside"), { backup });
    return { boards: {} };
  }

  private async save(data: SketchFile): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(data)}\n`);
    await rename(tmp, this.file);
  }
}
