import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { briefingDayOf, emptyDay, localDate, type BotDefinition, type BriefingDay } from "../../src/common/bots/types.ts";
import type { TodoBoard, TodoCard } from "../../src/common/todos/types.ts";
import { botHomeOf } from "./botHome.ts";
import { BRIEFING_HEADING, WRAPUP_HEADING, writeDiarySection } from "./diary.ts";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A bot's briefings, one JSON file per day in its home folder. */
export class BriefingStore {
  #folder: string;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(home: string) {
    this.#folder = path.join(home, "briefings");
  }

  async read(date: string): Promise<BriefingDay> {
    if (!DATE.test(date)) return emptyDay(date);
    try {
      return briefingDayOf(JSON.parse(await readFile(path.join(this.#folder, `${date}.json`), "utf8")), date);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) console.error("[bots] briefing unreadable", date, error);
      return emptyDay(date);
    }
  }

  update(at: number, change: (day: BriefingDay) => BriefingDay): Promise<BriefingDay> {
    const date = localDate(at);
    const next = this.#queue.then(async () => {
      const day = change(await this.read(date));
      await mkdir(this.#folder, { recursive: true });
      const file = path.join(this.#folder, `${date}.json`);
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, `${JSON.stringify(day, null, 2)}\n`);
      await rename(temporary, file);
      return day;
    });
    this.#queue = next.catch(() => {});
    return next;
  }
}

/** A digest gathers through the day: each check adds its lines under what that project already had. */
export function addDigest(day: BriefingDay, project: string, markdown: string, at: number): BriefingDay {
  const current = day.digests.find((digest) => digest.project === project);
  const merged = current ? { project, markdown: `${current.markdown.trimEnd()}\n${markdown.trim()}`, at } : { project, markdown: markdown.trim(), at };
  return { ...day, digests: [...day.digests.filter((digest) => digest.project !== project), merged] };
}

function sameDay(at: number | null, now: number): boolean {
  return at !== null && localDate(at) === localDate(now);
}

function bullet(card: TodoCard, extra: string | null = null): string {
  return `- ${card.title}${extra ? ` — ${extra}` : ""}`;
}

/**
 * The day's wrap-up, read from the cards' activity: what finished today, what is under way, and my
 * turns carried to tomorrow. A card with no session and no line from an agent, 시아 or the app is
 * work I did by hand and stays out.
 */
export function wrapupMarkdown(board: TodoBoard, now: number, waitingOnMe: (card: TodoCard) => boolean): string {
  const first = board.statuses[0]?.id;
  const last = board.statuses.at(-1)?.id;
  const agentic = (card: TodoCard) => card.sessionIds.length > 0 || card.activity.some((line) => line.actor !== "user");
  const live = board.cards.filter((card) => card.archivedAt === null || sameDay(card.doneAt, now)).filter(agentic);
  const done = live.filter((card) => card.statusId === last && sameDay(card.doneAt, now));
  const going = live.filter((card) => card.statusId !== last && card.statusId !== first && card.activity.some((line) => sameDay(line.at, now)));
  const mine = live.filter((card) => card.statusId !== last && (card.doneSuggestedAt !== null || waitingOnMe(card)));
  const section = (title: string, cards: TodoCard[], extra: (card: TodoCard) => string | null = () => null) =>
    [`### ${title}`, ...(cards.length > 0 ? cards.map((card) => bullet(card, extra(card))) : ["- 없음"])].join("\n");
  return [
    section("오늘 끝난 것", done),
    section("진행 중", going, (card) => card.nowLine?.text ?? null),
    section("내일로 넘어간 내 차례", mine, (card) => (card.doneSuggestedAt !== null ? "끝으로 옮기기" : null)),
  ].join("\n\n");
}

export interface BotBriefingsDeps {
  bot: (id: string) => Promise<BotDefinition | null>;
  botsFolder: string;
  writeDiary?: typeof writeDiarySection;
}

/** Saves what a bot writes for the day and copies the briefing and wrap-up into the diary note. */
export class BotBriefings {
  #deps: Required<BotBriefingsDeps>;
  #stores = new Map<string, BriefingStore>();

  constructor(deps: BotBriefingsDeps) {
    this.#deps = { writeDiary: writeDiarySection, ...deps };
  }

  #store(botId: string): BriefingStore {
    const existing = this.#stores.get(botId);
    if (existing) return existing;
    const store = new BriefingStore(botHomeOf(this.#deps.botsFolder, botId));
    this.#stores.set(botId, store);
    return store;
  }

  day(botId: string, date: string): Promise<BriefingDay> {
    return this.#store(botId).read(date);
  }

  async saveBriefing(botId: string, markdown: string, diaryMarkdown: string | null, now: number): Promise<string> {
    await this.#store(botId).update(now, (day) => ({ ...day, briefing: { markdown, at: now } }));
    return this.#diary(botId, BRIEFING_HEADING, diaryMarkdown ?? markdown, now);
  }

  /** A briefing rebuilt on request replaces the day's briefing; the diary keeps the morning one. */
  async saveSyncedBriefing(botId: string, markdown: string, now: number): Promise<BriefingDay> {
    return this.#store(botId).update(now, (day) => ({ ...day, briefing: { markdown, at: now } }));
  }

  async saveDigest(botId: string, project: string, markdown: string, now: number): Promise<void> {
    await this.#store(botId).update(now, (day) => addDigest(day, project, markdown, now));
  }

  async saveWrapup(botId: string, markdown: string, now: number): Promise<string> {
    await this.#store(botId).update(now, (day) => ({ ...day, wrapup: { markdown, at: now } }));
    return this.#diary(botId, WRAPUP_HEADING, markdown, now);
  }

  async #diary(botId: string, heading: string, body: string, now: number): Promise<string> {
    const folder = (await this.#deps.bot(botId))?.diaryFolder ?? null;
    if (!folder) return "Saved; no diary folder is set.";
    try {
      const wrote = await this.#deps.writeDiary(folder, localDate(now), heading, body);
      return wrote ? "Saved and written to today's diary note." : "Saved; today's diary note does not exist yet, so it was left alone.";
    } catch (error) {
      console.error("[bots] diary write failed", error);
      return `Saved; the diary note could not be written: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
}
