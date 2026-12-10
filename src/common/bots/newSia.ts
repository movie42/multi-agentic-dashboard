import type { BotPreset } from "./presets";
import { DEFAULT_SCHEDULE, siaTemplate, type BotDefinition } from "./types";

/** Longest name taken from a task before it is cut with an ellipsis. */
const NAME_FROM_TASK = 14;
const FALLBACK_NAME = "시아";
const PLAIN_ID = "sia";

interface NewSiaInput {
  preset: BotPreset | null;
  /** What the person typed as her name; empty to name her from the preset or the task. */
  name: string;
  /** The work she is opened for. */
  task: string;
  /** Project folders on the board, for a preset's scope. */
  projects: readonly string[];
  takenIds: readonly string[];
  now: number;
  /** The project folder of the worktree she was opened from. */
  originProject?: string | null;
}

function nameFromTask(task: string): string | null {
  const line = task.trim().split("\n")[0]?.trim() ?? "";
  if (!line) return null;
  return line.length <= NAME_FROM_TASK ? line : `${line.slice(0, NAME_FROM_TASK).trimEnd()}…`;
}

function freeId(base: string | null, taken: ReadonlySet<string>): string {
  if (base !== null && !taken.has(base)) return base;
  const stem = base ?? PLAIN_ID;
  const first = base === null ? 1 : 2;
  const n = Array.from({ length: taken.size + 1 }, (_, index) => index + first).find((each) => !taken.has(`${stem}-${each}`));
  return `${stem}-${n ?? first}`;
}

/** A new sia for '시아 열기': named by the person, else by her preset, else from her task; her id never collides. */
export function newSiaOf({ preset, name, task, projects, takenIds, now, originProject = null }: NewSiaInput): BotDefinition {
  const prefix = preset?.projectPrefix ?? null;
  return {
    ...siaTemplate(now),
    id: freeId(preset?.botId ?? null, new Set(takenIds)),
    name: name.trim() || preset?.name || nameFromTask(task) || FALLBACK_NAME,
    role: preset?.role ?? "",
    scopeProjects: prefix ? projects.filter((project) => (project.split("/").pop() ?? "").startsWith(prefix)) : [],
    presetId: preset?.id ?? null,
    originProject,
    trigger: { on: preset?.triggerOn ?? false, schedule: DEFAULT_SCHEDULE },
    ...(preset ? { assignments: preset.assignments } : {}),
  };
}
