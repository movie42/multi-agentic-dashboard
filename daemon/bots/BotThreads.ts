import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { BotSegment, ThreadSearchHit } from "../../src/common/bots/thread.ts";
import type { BotDb } from "./BotDb.ts";
import { botHomeOf } from "./botHome.ts";
import { messagesIn, readNewLines, segmentFacts, titleIn } from "./threadLines.ts";
import { projectDirOf } from "./transcripts.ts";

const HEAD_BYTES = 256 * 1024;

export interface BotThreadsDeps {
  /** Runs on first use, so a daemon that never shows a bot's thread leaves the file alone. */
  openDb: () => BotDb;
  botsFolder: string;
  projectsDir?: string;
}

/**
 * A bot's conversations kept in the database: copied from the transcripts Claude Code writes for the bot's
 * folder, each file read only from where the last pass stopped. The database keeps them after Claude Code
 * cleans old transcripts away and makes them searchable. The daemon is its only reader and writer.
 */
export class BotThreads {
  #deps: BotThreadsDeps;
  #db: BotDb | null = null;
  #running = new Map<string, Promise<void>>();

  constructor(deps: BotThreadsDeps) {
    this.#deps = deps;
  }

  /** The bot data database, opened on first use; side questions and workers are kept in it too. */
  get db(): BotDb {
    this.#db ??= this.#deps.openDb();
    return this.#db;
  }

  /** Copies what the bot's transcripts gained; a copy already under way for the bot is shared, not repeated. */
  index(botId: string): Promise<void> {
    const running = this.#running.get(botId);
    if (running) return running;
    const work = this.#indexAll(botId).finally(() => this.#running.delete(botId));
    this.#running.set(botId, work);
    return work;
  }

  async segments(botId: string): Promise<BotSegment[]> {
    await this.index(botId);
    return this.db.segments(botId).map(({ id, startedAt, endedAt, cause, firstPrompt, title }) => ({ id, startedAt, endedAt, cause, firstPrompt, title }));
  }

  async search(botId: string, query: string): Promise<ThreadSearchHit[]> {
    await this.index(botId);
    return this.db.search(botId, query);
  }

  async #indexAll(botId: string): Promise<void> {
    const dir = projectDirOf(botHomeOf(this.#deps.botsFolder, botId), this.#deps.projectsDir);
    const names = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".jsonl"));
    for (const name of names) await this.#indexFile(botId, path.join(dir, name));
  }

  async #indexFile(botId: string, file: string): Promise<void> {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) return;
    const known = this.db.segmentOfFile(file);
    if (known && known.readBytes === info.size && known.fileMtime === info.mtimeMs) return;
    const facts = known ?? segmentFacts((await readNewLines(file, 0, HEAD_BYTES)).lines);
    if (!facts) return;
    const id = path.basename(file, ".jsonl");
    const { lines, resumeAt } = await readNewLines(file, known?.readBytes ?? 0);
    this.db.saveSegment({
      id,
      botId,
      file,
      startedAt: facts.startedAt,
      endedAt: info.mtimeMs,
      cause: facts.cause,
      firstPrompt: facts.firstPrompt,
      title: titleIn(lines) ?? known?.title ?? null,
      handoff: facts.handoff,
      readBytes: resumeAt,
      fileMtime: info.mtimeMs,
    });
    this.db.addMessages(messagesIn(lines, id, botId));
  }
}
