import { readFile } from "node:fs/promises";
import { botOf, botsOf, defaultSia, SIA_BOT_ID, type BotDefinition } from "../../src/common/bots/types.ts";

export interface BotStoreDeps {
  file: string;
  write: (file: string, body: string) => Promise<void>;
  read?: (file: string) => Promise<string>;
  now?: () => number;
}

/** The name sia was first saved under; the screen now spells her name in Latin letters. */
const EARLIER_SIA_NAME = "시아";

/**
 * Bots saved in one JSON file in the data folder. sia is written there the first time the list is read;
 * an unreadable file is left alone and sia runs on her defaults until the settings are saved again.
 */
export class BotStore {
  #deps: Required<BotStoreDeps>;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(deps: BotStoreDeps) {
    this.#deps = { read: (file) => readFile(file, "utf8"), now: Date.now, ...deps };
  }

  async list(): Promise<BotDefinition[]> {
    const saved = await this.#saved();
    if (saved && saved.length > 0) return saved;
    const sia = defaultSia(this.#deps.now());
    if (saved === null) await this.#update(() => [sia]);
    return [sia];
  }

  async get(id: string): Promise<BotDefinition | null> {
    return (await this.list()).find((bot) => bot.id === id) ?? null;
  }

  /** Replaces a bot's settings; its id and creation time stay as they were. */
  async save(value: unknown): Promise<BotDefinition | null> {
    const bot = botOf(value);
    const current = bot ? await this.get(bot.id) : null;
    if (!bot || !current) return null;
    const saved = { ...bot, createdAt: current.createdAt, updatedAt: this.#deps.now() };
    await this.#update((list) => [...list.filter((item) => item.id !== saved.id), saved]);
    return saved;
  }

  /** Null when the file does not exist yet, an empty list when it cannot be read. */
  async #saved(): Promise<BotDefinition[] | null> {
    try {
      const bots = botsOf(JSON.parse(await this.#deps.read(this.#deps.file)));
      return bots.map((bot) => (bot.id === SIA_BOT_ID && bot.name === EARLIER_SIA_NAME ? { ...bot, name: defaultSia(0).name } : bot));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
      console.error("[bots] unreadable", this.#deps.file, error);
      return [];
    }
  }

  #update(change: (list: BotDefinition[]) => BotDefinition[]): Promise<void> {
    const next = this.#queue.then(async () => {
      const before = (await this.#saved()) ?? [];
      await this.#deps.write(this.#deps.file, `${JSON.stringify({ bots: change(before) }, null, 2)}\n`);
    });
    this.#queue = next.catch(() => {});
    return next;
  }
}
