import type { TodoActor, TodoAssignee, TodoStatusColor } from "@/common/todos/types";

/** "나" for the person; a sia by her name when known, else her id. */
export function assigneeLabel(assignee: TodoAssignee, bots: readonly { id: string; name: string }[] = []): string {
  if (assignee === "me") return "나";
  return bots.find((bot) => bot.id === assignee)?.name ?? (assignee === "sia" ? "시아" : assignee);
}

/** Lines the app writes on its own carry no name. */
export const ACTOR_LABEL: Record<TodoActor, string | null> = { user: "나", agent: "할일 에이전트", sia: "시아", system: null };

interface StatusColorClasses {
  label: string;
  dot: string;
  chip: string;
  card: string;
}

/** Each class is spelled out so Tailwind sees it; background and text mix the swatch with `--bg` / `--fg` for both themes. */
export const STATUS_COLOR: Record<TodoStatusColor, StatusColorClasses> = {
  red: {
    label: "빨강",
    dot: "bg-swatch-red",
    chip: "text-[color-mix(in_oklab,var(--swatch-red)_75%,var(--fg))] shadow-[inset_0_0_0_1.5px_var(--swatch-red)]",
    card: "bg-[color-mix(in_oklab,var(--swatch-red)_9%,var(--bg))]",
  },
  orange: {
    label: "주황",
    dot: "bg-swatch-orange",
    chip: "text-[color-mix(in_oklab,var(--swatch-orange)_75%,var(--fg))] shadow-[inset_0_0_0_1.5px_var(--swatch-orange)]",
    card: "bg-[color-mix(in_oklab,var(--swatch-orange)_9%,var(--bg))]",
  },
  yellow: {
    label: "노랑",
    dot: "bg-swatch-yellow",
    chip: "text-[color-mix(in_oklab,var(--swatch-yellow)_60%,var(--fg))] shadow-[inset_0_0_0_1.5px_var(--swatch-yellow)]",
    card: "bg-[color-mix(in_oklab,var(--swatch-yellow)_10%,var(--bg))]",
  },
  green: {
    label: "초록",
    dot: "bg-swatch-green",
    chip: "text-[color-mix(in_oklab,var(--swatch-green)_75%,var(--fg))] shadow-[inset_0_0_0_1.5px_var(--swatch-green)]",
    card: "bg-[color-mix(in_oklab,var(--swatch-green)_9%,var(--bg))]",
  },
  teal: {
    label: "청록",
    dot: "bg-swatch-teal",
    chip: "text-[color-mix(in_oklab,var(--swatch-teal)_75%,var(--fg))] shadow-[inset_0_0_0_1.5px_var(--swatch-teal)]",
    card: "bg-[color-mix(in_oklab,var(--swatch-teal)_9%,var(--bg))]",
  },
  blue: {
    label: "파랑",
    dot: "bg-swatch-blue",
    chip: "text-[color-mix(in_oklab,var(--swatch-blue)_75%,var(--fg))] shadow-[inset_0_0_0_1.5px_var(--swatch-blue)]",
    card: "bg-[color-mix(in_oklab,var(--swatch-blue)_9%,var(--bg))]",
  },
  violet: {
    label: "보라",
    dot: "bg-swatch-violet",
    chip: "text-[color-mix(in_oklab,var(--swatch-violet)_75%,var(--fg))] shadow-[inset_0_0_0_1.5px_var(--swatch-violet)]",
    card: "bg-[color-mix(in_oklab,var(--swatch-violet)_9%,var(--bg))]",
  },
  gray: {
    label: "회색",
    dot: "bg-swatch-gray",
    chip: "text-muted shadow-[inset_0_0_0_1px_var(--hair)]",
    card: "bg-bg",
  },
};

export const CARD_DRAG_TYPE = "application/x-todo-card";

/** How long a card keeps its 에이전트가 옮김 mark after an agent moved it. */
export const AGENT_MARK_MS = 10 * 60 * 1000;

export const NO_PROJECT = "@none";
