import { ASSIGNMENT_MODES, DEFAULT_ASSIGNMENTS, type AssignmentTable, type KindAssignment } from "./assignment.ts";

export const BOTS_FILE = "bots.json";
export const BOT_HOME_FOLDER = "bots";
/** The id of the old central sia, which is removed from bots.json once; no sia is special any more. */
export const CENTRAL_SIA_ID = "sia";

/** A sia's id: lowercase letters, digits and hyphens, starting with a letter. */
export const BOT_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

export interface BotSchedule {
  /** 0 is Sunday, as `Date.getDay()` counts. */
  weekdays: number[];
  startHour: number;
  endHour: number;
  intervalMinutes: number;
}

/** Weekdays 8 to 17, hourly: what a sia's timetable starts at before the person changes it. */
export const DEFAULT_SCHEDULE: BotSchedule = { weekdays: [1, 2, 3, 4, 5], startHour: 8, endHour: 17, intervalMinutes: 60 };

/** When a sia wakes by herself to read her watch list. Off unless the person (or the Slack-watch preset) turns it on. */
export interface BotTrigger {
  on: boolean;
  schedule: BotSchedule;
}

export const WATCH_SOURCES = ["slackChannels", "jiraProjects", "notionPages", "figmaFiles"] as const;

export type WatchSource = (typeof WATCH_SOURCES)[number];

/** What the bot reads for one project: Slack channel names or links, Jira project keys, Notion page and Figma file links. */
export type BotWatch = { project: string } & Record<WatchSource, string[]>;

export const BOT_PRESET_IDS = ["compose-front", "dashboard-dev", "slack-watch"] as const;

export type BotPresetId = (typeof BOT_PRESET_IDS)[number];

export interface BotDefinition {
  id: string;
  name: string;
  /** What this sia takes on, in the person's words; written into her rules. */
  role: string;
  /** Project folders this sia opens sessions in, kept on her so it does not depend on where she is woken. */
  scopeProjects: string[];
  /** The template she was made from, if any. */
  presetId: BotPresetId | null;
  /** The project folder of the worktree she was made from; the canvas draws her there. Null for none. */
  originProject: string | null;
  /** How many sessions she keeps open at once; null while the person has not turned a limit on. */
  workerLimit: number | null;
  watch: BotWatch[];
  /** Test switch: 'check now' also reads the person's own Slack DMs. */
  readDms: boolean;
  trigger: BotTrigger;
  assignments: AssignmentTable;
  createdAt: number;
  updatedAt: number;
}

export type BotsResponse = { ok: true; bots: BotDefinition[] } | { ok: false; error: string };

export type BotResponse = { ok: true; bot: BotDefinition } | { ok: false; error: string };

export function siaTemplate(now: number): BotDefinition {
  return {
    id: CENTRAL_SIA_ID,
    name: "sia",
    role: "",
    scopeProjects: [],
    presetId: null,
    originProject: null,
    workerLimit: null,
    watch: [],
    readDms: false,
    trigger: { on: false, schedule: DEFAULT_SCHEDULE },
    assignments: DEFAULT_ASSIGNMENTS,
    createdAt: now,
    updatedAt: now,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

const wholeIn = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

const WATCH_ENTRY_LIMIT = 50;

function scheduleOf(value: unknown): BotSchedule | null {
  const raw = record(value);
  if (!raw || !Array.isArray(raw.weekdays)) return null;
  const weekdays = [...new Set(raw.weekdays.filter((day): day is number => wholeIn(day, 0, 6)))].sort((a, b) => a - b);
  const { startHour, endHour, intervalMinutes } = raw;
  if (!wholeIn(startHour, 0, 23) || !wholeIn(endHour, 0, 23) || startHour > endHour) return null;
  if (!wholeIn(intervalMinutes, 15, 24 * 60)) return null;
  return { weekdays, startHour, endHour, intervalMinutes };
}

/** A saved trigger, or the default one (off) when it is missing or broken. */
function triggerOf(value: unknown): BotTrigger {
  const raw = record(value);
  return { on: raw?.on === true, schedule: scheduleOf(raw?.schedule) ?? DEFAULT_SCHEDULE };
}

/** The highest session limit a person can set, for one sia or the whole app. */
export const BOT_LIMIT_MAX = 50;

/** The app-wide limit on sessions sias open, or null while it is off. */
export function totalLimitOf(value: unknown): number | null {
  return wholeIn(value, 1, BOT_LIMIT_MAX) ? value : null;
}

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
  const { id, name, workerLimit, createdAt, updatedAt } = raw;
  if (typeof id !== "string" || !BOT_ID_PATTERN.test(id)) return null;
  if (typeof name !== "string" || !name.trim() || name.length > 20) return null;
  if (workerLimit !== undefined && workerLimit !== null && !wholeIn(workerLimit, 1, BOT_LIMIT_MAX)) return null;
  const watch = watchOf(raw.watch);
  const scope = Array.isArray(raw.scopeProjects) ? entries(raw.scopeProjects).filter((folder) => folder.startsWith("/")) : [...new Set(watch.map((each) => each.project))];
  return {
    id,
    name: name.trim(),
    role: typeof raw.role === "string" ? raw.role.trim().slice(0, 2000) : "",
    scopeProjects: scope,
    presetId: BOT_PRESET_IDS.find((preset) => preset === raw.presetId) ?? null,
    originProject: typeof raw.originProject === "string" && raw.originProject ? raw.originProject : null,
    workerLimit: wholeIn(workerLimit, 1, BOT_LIMIT_MAX) ? workerLimit : null,
    watch,
    readDms: raw.readDms === true,
    trigger: triggerOf(raw.trigger),
    assignments: assignmentsOf(raw.assignments),
    createdAt: typeof createdAt === "number" ? createdAt : 0,
    updatedAt: typeof updatedAt === "number" ? updatedAt : 0,
  };
}

export function botsOf(value: unknown): BotDefinition[] {
  const list = record(value)?.bots;
  return Array.isArray(list) ? list.flatMap((item) => botOf(item) ?? []) : [];
}
