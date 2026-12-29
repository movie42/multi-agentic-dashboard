import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { SKETCH_CAPTURE_LIMIT, sketchItemSchema } from "@/common/sketch/schema";
import type { SketchItem } from "@/common/sketch/types";
import { isMissing, parseJson, type Report } from "../shared/fallback";

interface SketchFile {
  boards: Record<string, SketchItem[]>;
  /** By canvas: items this version cannot read, such as a kind a newer build added. They are saved back as they were. */
  unread: Record<string, unknown[]>;
}

const storedFileSchema = z.object({ boards: z.record(z.string(), z.array(z.unknown())) });

/** How long a lock may sit before it counts as left behind by a process that died holding it. */
const STALE_LOCK_MS = 10_000;
const LOCK_RETRY_MS = 20;
/** A canvas reads the file every 4 seconds, so an older capture that a board lacks was removed by the person. */
const FRESH_CAPTURE_MS = 6000;

const isTaken = (error: unknown) => error instanceof Error && "code" in error && error.code === "EEXIST";

/** Every canvas's memos and drawings in one file on this machine, so the Dock app and browsers share them. */
/**
 * A board saved from the client wins, except over an answer the daemon wrote after that board was read:
 * a note whose stored answer is newer than the saved one keeps the stored text, and an agent the
 * daemon started keeps its session. A simulator a session just put here, and its arrow, stay until a canvas has
 * given it a spot: a board without it was read before it came. An agent's capture stays while a canvas may not have
 * read it yet.
 */
function keepAnswers(stored: SketchItem[], incoming: SketchItem[], now: number): SketchItem[] {
  const answers = new Map(stored.flatMap((item) => (item.kind === "note" && item.answeredAt !== undefined ? [[item.id, item] as const] : [])));
  const sessions = new Map(stored.flatMap((item) => (item.kind === "agent" && item.sessionId !== null ? [[item.id, item.sessionId] as const] : [])));
  const shots = new Map(stored.flatMap((item) => (item.kind === "simulator" ? [[item.id, item.captures?.filter(({ byAgent }) => byAgent) ?? []] as const] : [])));
  const known = new Set(incoming.map((item) => item.id));
  const waiting = new Set(stored.flatMap((item) => (item.kind === "simulator" && item.beside !== undefined && !known.has(item.id) ? [item.id] : [])));
  const added = stored.filter((item) => waiting.has(item.id) || (item.kind === "arrow" && item.from !== undefined && waiting.has(item.from) && !known.has(item.id)));
  const kept = incoming.map((item) => {
    if (item.kind === "agent") {
      // The daemon starts an agent when its turn comes; a board saved before that has no session yet.
      const started = sessions.get(item.id);
      return item.sessionId === null && started !== undefined ? { ...item, sessionId: started } : item;
    }
    if (item.kind === "simulator") {
      const had = shots.get(item.id)?.filter((shot) => now - shot.at < FRESH_CAPTURE_MS && !item.captures?.some(({ id }) => id === shot.id)) ?? [];
      return had.length > 0 ? { ...item, captures: [...(item.captures ?? []), ...had].slice(-SKETCH_CAPTURE_LIMIT) } : item;
    }
    const answer = item.kind === "note" ? answers.get(item.id) : undefined;
    return item.kind === "note" && answer?.answeredAt !== undefined && answer.answeredAt > (item.answeredAt ?? 0) ? { ...item, text: answer.text, answeredAt: answer.answeredAt } : item;
  });
  return [...kept, ...added];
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
    return this.locked(async () => {
      const { boards, unread } = await this.load();
      const rest = Object.fromEntries(Object.entries(boards).filter(([name]) => name !== key));
      const kept = keepAnswers(boards[key] ?? [], items, this.now());
      await this.save({ boards: kept.length > 0 ? { ...rest, [key]: kept } : rest, unread });
    });
  }

  /** Edits every canvas at once; `edit` returns null when nothing changes, and the file is left alone. */
  update(edit: (boards: Record<string, SketchItem[]>) => Record<string, SketchItem[]> | null): Promise<void> {
    return this.locked(async () => {
      const { boards, unread } = await this.load();
      const next = edit(boards);
      if (next) await this.save({ boards: next, unread });
    });
  }

  /**
   * The app server and the daemon each keep a store on this file. A change reads the file, edits it and
   * writes it back, so it holds a lock file for that whole time; the queue only orders one process.
   */
  private locked(work: () => Promise<void>): Promise<void> {
    return this.serialized(async () => {
      const lock = `${this.file}.lock`;
      await mkdir(path.dirname(this.file), { recursive: true });
      await this.acquire(lock);
      try {
        await work();
      } finally {
        await rm(lock, { force: true });
      }
    });
  }

  private async acquire(lock: string): Promise<void> {
    const handle = await open(lock, "wx").catch((error: unknown) => {
      if (isTaken(error)) return null;
      throw error;
    });
    if (handle) {
      await handle.writeFile(String(process.pid));
      await handle.close();
      return;
    }
    const age = await stat(lock).then(
      (info) => Date.now() - info.mtimeMs,
      () => 0,
    );
    if (age > STALE_LOCK_MS) {
      this.warn("sketches", new Error("took over a lock left behind"), { lock });
      await rm(lock, { force: true });
    } else await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    await this.acquire(lock);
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
    if (text === null) return { boards: {}, unread: {} };
    const parsed = storedFileSchema.safeParse(parseJson(text));
    if (parsed.success) {
      const file: SketchFile = { boards: {}, unread: {} };
      for (const [key, stored] of Object.entries(parsed.data.boards)) {
        const items = stored.map((raw) => ({ raw, read: sketchItemSchema.safeParse(raw) }));
        file.boards[key] = items.flatMap(({ read }) => (read.success ? [read.data] : []));
        const unread = items.flatMap(({ raw, read }) => (read.success ? [] : [raw]));
        if (unread.length > 0) file.unread[key] = unread;
      }
      return file;
    }
    const backup = `${this.file}.${this.now()}.bak`;
    await rename(this.file, backup);
    this.warn("sketches", new Error("sketch file was unreadable; moved aside"), { backup });
    return { boards: {}, unread: {} };
  }

  private async save({ boards, unread }: SketchFile): Promise<void> {
    const keys = [...new Set([...Object.keys(boards), ...Object.keys(unread)])];
    const all = keys.map((key) => [key, [...(boards[key] ?? []), ...(unread[key] ?? [])]] as const);
    const data = { boards: Object.fromEntries(all.filter(([, items]) => items.length > 0)) };
    await mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(data)}\n`);
    await rename(tmp, this.file);
  }
}
