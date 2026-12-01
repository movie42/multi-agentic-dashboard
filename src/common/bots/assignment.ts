import type { TodoCardKind } from "../todos/types";

/** How a kind of card is started once approved: a workflow template, one worker, one worker that does not edit code, or not at all. */
export type AssignmentMode = "template" | "worker" | "readonly" | "none";

export const ASSIGNMENT_MODES: readonly AssignmentMode[] = ["template", "worker", "readonly", "none"];

export interface KindAssignment {
  mode: AssignmentMode;
  /** For `template`: which workflow template runs. */
  templateId: string | null;
  /** Starts without the person's approval on the card. Every kind starts with it off. */
  autoStart: boolean;
}

export type AssignmentTable = Record<TodoCardKind, KindAssignment>;

/** The built-in flow template (계획 → 구현 → 검증 → 리뷰 → PR 초안), `builtin:` plus `flow`. */
export const FLOW_TEMPLATE_ID = "builtin:flow";

export const DEFAULT_ASSIGNMENTS: AssignmentTable = {
  implement: { mode: "template", templateId: FLOW_TEMPLATE_ID, autoStart: false },
  bug: { mode: "template", templateId: FLOW_TEMPLATE_ID, autoStart: false },
  review: { mode: "worker", templateId: null, autoStart: false },
  research: { mode: "readonly", templateId: null, autoStart: false },
  docs: { mode: "readonly", templateId: null, autoStart: false },
  human: { mode: "none", templateId: null, autoStart: false },
};

export const ASSIGNMENT_LABEL: Record<AssignmentMode, string> = {
  template: "워크플로 템플릿",
  worker: "일꾼 하나, 계획 없이 바로",
  readonly: "코드를 고치지 않는 일꾼 하나",
  none: "맡기지 않음",
};
