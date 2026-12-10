import { readFile } from "node:fs/promises";
import { botOf, botsOf, defaultSia, SIA_BOT_ID, totalLimitOf, type BotDefinition } from "../../src/common/bots/types.ts";

export interface BotStoreDeps {
  file: string;
  write: (file: string, body: string) => Promise<void>;
  read?: (file: string) => Promise<string>;
  now?: () => number;
}

/** The name sia was first saved under; the screen now spells her name in Latin letters. */
const EARLIER_SIA_NAME = "시아";

const BACKUP_SUFFIX = ".before-multi.bak";

/** One top-level field of a saved file, or null when it is not JSON. */
function bodyField(raw: string, key: string): unknown {
  try {
    const body: unknown = JSON.parse(raw);
    return typeof body === "object" && body !== null ? (Object.fromEntries(Object.entries(body))[key] ?? null) : null;
  } catch {
    return null;
  }
}

function bodyBots(raw: string): unknown {
  return bodyField(raw, "bots");
}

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
    await this.#migrate();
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

  /** Adds another sia; a taken id is refused, and only the first sia is the default one. */
  async create(value: unknown): Promise<BotDefinition | null> {
    const bot = botOf(value);
    if (!bot || (await this.get(bot.id))) return null;
    const now = this.#deps.now();
    const made = { ...bot, isDefault: false, createdAt: now, updatedAt: now };
    await this.#update((list) => [...list, made]);
    return made;
  }

  /** Removes a sia; the default one stays, since unplaced work goes to her. */
  async remove(id: string): Promise<boolean> {
    const bot = await this.get(id);
    if (!bot || bot.isDefault) return false;
    await this.#update((list) => list.filter((item) => item.id !== id));
    return true;
  }

  /**
   * A file written before there were several sias lacks scopeProjects and isDefault. It is backed up once, then
   * rewritten: sia becomes the default, and each bot's scope comes from her watch list (botOf fills it).
   */
  async #migrate(): Promise<void> {
    const raw = await this.#deps.read(this.#deps.file).catch(() => null);
    if (raw === null) return;
    const list = bodyBots(raw);
    if (!Array.isArray(list) || list.every((item) => typeof item === "object" && item !== null && "scopeProjects" in item)) return;
    await this.#deps.write(`${this.#deps.file}${BACKUP_SUFFIX}`, raw);
    await this.#update((bots) => {
      const hasDefault = bots.some((bot) => bot.isDefault);
      return bots.map((bot) => (!hasDefault && bot.id === SIA_BOT_ID ? { ...bot, isDefault: true } : bot));
    });
  }

  /** The app-wide limit on sessions sias open; null while it is off. */
  async totalLimit(): Promise<number | null> {
    const raw = await this.#deps.read(this.#deps.file).catch(() => null);
    return raw === null ? null : totalLimitOf(bodyField(raw, "totalLimit"));
  }

  async setTotalLimit(value: number | null): Promise<void> {
    await this.list();
    await this.#update((list) => list, totalLimitOf(value));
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

  #update(change: (list: BotDefinition[]) => BotDefinition[], totalLimit?: number | null): Promise<void> {
    const next = this.#queue.then(async () => {
      const before = (await this.#saved()) ?? [];
      const limit = totalLimit === undefined ? await this.totalLimit() : totalLimit;
      await this.#deps.write(this.#deps.file, `${JSON.stringify({ bots: change(before), ...(limit !== null ? { totalLimit: limit } : {}) }, null, 2)}\n`);
    });
    this.#queue = next.catch(() => {});
    return next;
  }
}
