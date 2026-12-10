import { readFile } from "node:fs/promises";
import { botOf, botsOf, CENTRAL_SIA_ID, totalLimitOf, type BotDefinition } from "../../src/common/bots/types.ts";

export interface BotStoreDeps {
  file: string;
  write: (file: string, body: string) => Promise<void>;
  read?: (file: string) => Promise<string>;
  now?: () => number;
}

/** The name sia was first saved under; the screen now spells her name in Latin letters. */

const BACKUP_SUFFIX = ".before-no-central.bak";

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
 * Sias saved in one JSON file in the data folder. Every sia is made by the person ('시아 열기' or the 시아
 * screen); none is made by reading the list, and an unreadable file is left alone and lists none.
 */
export class BotStore {
  #deps: Required<BotStoreDeps>;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(deps: BotStoreDeps) {
    this.#deps = { read: (file) => readFile(file, "utf8"), now: Date.now, ...deps };
  }

  async list(): Promise<BotDefinition[]> {
    await this.#migrate();
    return (await this.#saved()) ?? [];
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

  /** Adds a sia; a taken id is refused. */
  async create(value: unknown): Promise<BotDefinition | null> {
    const bot = botOf(value);
    if (!bot || (await this.get(bot.id))) return null;
    const now = this.#deps.now();
    const made = { ...bot, createdAt: now, updatedAt: now };
    await this.#update((list) => [...list, made]);
    return made;
  }

  async remove(id: string): Promise<boolean> {
    if (!(await this.get(id))) return false;
    await this.#update((list) => list.filter((item) => item.id !== id));
    return true;
  }

  /**
   * The old central sia — the one marked default, or the only sia of a file written before there were several —
   * is removed once. The file is backed up first; her folder with SOUL.md and MEMORY.md stays on disk as it was.
   */
  async #migrate(): Promise<void> {
    const raw = await this.#deps.read(this.#deps.file).catch(() => null);
    if (raw === null) return;
    const list = bodyBots(raw);
    const central = (item: unknown) =>
      typeof item === "object" && item !== null && "id" in item && item.id === CENTRAL_SIA_ID && (("isDefault" in item && item.isDefault === true) || !("scopeProjects" in item));
    if (!Array.isArray(list) || !list.some(central)) return;
    await this.#deps.write(`${this.#deps.file}${BACKUP_SUFFIX}`, raw);
    await this.#update((bots) => bots.filter((bot) => bot.id !== CENTRAL_SIA_ID));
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
      return botsOf(JSON.parse(await this.#deps.read(this.#deps.file)));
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
