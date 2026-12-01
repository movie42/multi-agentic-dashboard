import { ASSIGNMENT_MODES, DEFAULT_ASSIGNMENTS, type AssignmentTable, type KindAssignment } from "./assignment.ts";

export const BOTS_FILE = "bots.json";
export const BOT_HOME_FOLDER = "bots";
export const SIA_BOT_ID = "sia";

export interface BotSchedule {
  /** 0 is Sunday, as `Date.getDay()` counts. */
  weekdays: number[];
  startHour: number;
  endHour: number;
  intervalMinutes: number;
}

export const WATCH_SOURCES = ["slackChannels", "jiraProjects", "notionPages", "figmaFiles"] as const;

export type WatchSource = (typeof WATCH_SOURCES)[number];

/** What the bot reads for one project: Slack channel names or links, Jira project keys, Notion page and Figma file links. */
export type BotWatch = { project: string } & Record<WatchSource, string[]>;

export interface BotDefinition {
  id: string;
  name: string;
  schedule: BotSchedule;
  /** How many workers it keeps open at once. */
  workerLimit: number;
  /** The Obsidian folder the daily notes live in; `~` stands for the home folder. Null leaves the diary alone. */
  diaryFolder: string | null;
  watch: BotWatch[];
  assignments: AssignmentTable;
  createdAt: number;
  updatedAt: number;
}

export type BotsResponse = { ok: true; bots: BotDefinition[] } | { ok: false; error: string };

export type BotResponse = { ok: true; bot: BotDefinition } | { ok: false; error: string };

export const DEFAULT_DIARY_FOLDER = "~/Library/Mobile Documents/iCloud~md~obsidian/Documents/second-brain/50 Journal";

export function defaultSia(now: number): BotDefinition {
  return {
    id: SIA_BOT_ID,
    name: "sia",
    schedule: { weekdays: [1, 2, 3, 4, 5], startHour: 8, endHour: 17, intervalMinutes: 60 },
    workerLimit: 3,
    diaryFolder: DEFAULT_DIARY_FOLDER,
    watch: [],
    assignments: DEFAULT_ASSIGNMENTS,
    createdAt: now,
    updatedAt: now,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

const wholeIn = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function scheduleOf(value: unknown): BotSchedule | null {
  const raw = record(value);
  if (!raw || !Array.isArray(raw.weekdays)) return null;
  const weekdays = [...new Set(raw.weekdays.filter((day): day is number => wholeIn(day, 0, 6)))].sort((a, b) => a - b);
  const { startHour, endHour, intervalMinutes } = raw;
  if (!wholeIn(startHour, 0, 23) || !wholeIn(endHour, 0, 23) || startHour > endHour) return null;
  if (!wholeIn(intervalMinutes, 15, 24 * 60)) return null;
  return { weekdays, startHour, endHour, intervalMinutes };
}

const WATCH_ENTRY_LIMIT = 50;

function entries(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter((item) => item && item.length <= 500))].slice(0, WATCH_ENTRY_LIMIT);
}

function watchOf(value: unknown): BotWatch[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): BotWatch[] => {
    const raw = record(item);
    if (!raw || typeof raw.project !== "string" || !raw.project.startsWith("/")) return [];
    return [{ project: raw.project, slackChannels: entries(raw.slackChannels), jiraProjects: entries(raw.jiraProjects), notionPages: entries(raw.notionPages), figmaFiles: entries(raw.figmaFiles) }];
  });
}

function assignmentsOf(value: unknown): AssignmentTable {
  const raw = record(value);
  const entry = (kind: keyof AssignmentTable): KindAssignment => {
    const item = record(raw?.[kind]);
    const mode = ASSIGNMENT_MODES.find((each) => each === item?.mode);
    if (!item || !mode) return DEFAULT_ASSIGNMENTS[kind];
    const templateId = typeof item.templateId === "string" && item.templateId ? item.templateId : null;
    if (mode === "template" && !templateId) return DEFAULT_ASSIGNMENTS[kind];
    return { mode, templateId: mode === "template" ? templateId : null, autoStart: mode !== "none" && item.autoStart === true };
  };
  return { implement: entry("implement"), bug: entry("bug"), review: entry("review"), research: entry("research"), docs: entry("docs"), human: entry("human") };
}

/** A bot read from disk or sent by the dashboard; anything malformed is refused whole. */
export function botOf(value: unknown): BotDefinition | null {
  const raw = record(value);
  if (!raw) return null;
  const { id, name, workerLimit, diaryFolder, createdAt, updatedAt } = raw;
  const schedule = scheduleOf(raw.schedule);
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(id)) return null;
  if (typeof name !== "string" || !name.trim() || name.length > 20) return null;
  if (!schedule || !wholeIn(workerLimit, 1, 10)) return null;
  if (diaryFolder !== null && (typeof diaryFolder !== "string" || !/^(~\/|\/)/.test(diaryFolder))) return null;
  return {
    id,
    name: name.trim(),
    schedule,
    workerLimit,
    diaryFolder,
    watch: watchOf(raw.watch),
    assignments: assignmentsOf(raw.assignments),
    createdAt: typeof createdAt === "number" ? createdAt : 0,
    updatedAt: typeof updatedAt === "number" ? updatedAt : 0,
  };
}

export function botsOf(value: unknown): BotDefinition[] {
  const list = record(value)?.bots;
  return Array.isArray(list) ? list.flatMap((item) => botOf(item) ?? []) : [];
}

export interface BriefingEntry {
  markdown: string;
  at: number;
}

export interface ProjectDigest extends BriefingEntry {
  project: string;
}

/** One day of what a bot wrote: the morning briefing, a digest per project, the wrap-up. */
export interface BriefingDay {
  date: string;
  briefing: BriefingEntry | null;
  digests: ProjectDigest[];
  wrapup: BriefingEntry | null;
}

export type BriefingResponse = { ok: true; day: BriefingDay; nextCheck: { at: number; kind: string } | null } | { ok: false; error: string };

export function emptyDay(date: string): BriefingDay {
  return { date, briefing: null, digests: [], wrapup: null };
}

function entryOf(value: unknown): BriefingEntry | null {
  const raw = record(value);
  return raw && typeof raw.markdown === "string" && typeof raw.at === "number" ? { markdown: raw.markdown, at: raw.at } : null;
}

export function briefingDayOf(value: unknown, date: string): BriefingDay {
  const raw = record(value);
  if (!raw) return emptyDay(date);
  const digests = Array.isArray(raw.digests)
    ? raw.digests.flatMap((item): ProjectDigest[] => {
        const entry = entryOf(item);
        const project = record(item)?.project;
        return entry && typeof project === "string" ? [{ ...entry, project }] : [];
      })
    : [];
  return { date, briefing: entryOf(raw.briefing), digests, wrapup: entryOf(raw.wrapup) };
}

/** `YYYY-MM-DD` in local time, the day a briefing belongs to and the diary file's date. */
export function localDate(at: number): string {
  const day = new Date(at);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}
