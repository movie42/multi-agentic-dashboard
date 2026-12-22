import { NOTICE_PREFIX } from "../bots/thread";

/**
 * A worker session hands off to a fresh one once its context reaches this share of the window Claude Code
 * compacts at (the dashboard's 100%), so the handoff runs before auto-compact.
 */
export const WORKER_HANDOFF_PERCENT = 85;
/** How long after a turn the session must still be idle before /handoff is sent. */
export const HANDOFF_DELAY_MS = 5_000;
/** A session made by a handoff is not handed off again automatically for this long. */
export const HANDOFF_COOLDOWN_MS = 10 * 60 * 1000;
/** Automatic attempts per session: the first one and one retry after a failure. */
export const HANDOFF_ATTEMPTS = 2;

/** The handoff skill (dotfiles `claude/skills/handoff`) runs only when invoked by name, so the daemon types it. */
export const HANDOFF_COMMAND = "/handoff 지금 하던 작업을 이어서 진행";
const PATH_LINE = /^HANDOFF:\s*(\/\S.*?)\s*$/;

export const HANDOFF_FAILURES = ["turn-failed", "no-path-line", "missing-file", "empty-file", "launch-failed"] as const;

export type HandoffFailure = (typeof HANDOFF_FAILURES)[number];

export type WorkerHandoffState = { phase: "handing-off" } | { phase: "failed"; reason: HandoffFailure };

const FAILURE_LABEL: Record<HandoffFailure, string> = {
  "turn-failed": "handoff 턴 실패",
  "no-path-line": "경로 줄 없음",
  "missing-file": "파일 없음",
  "empty-file": "빈 파일",
  "launch-failed": "새 세션 시작 실패",
};

/** The handoff skill ends its answer with `HANDOFF: <absolute path>`; any other last line means no document. */
export function handoffPathOf(answer: string | null): string | null {
  const last = answer?.trimEnd().split("\n").at(-1)?.trim() ?? "";
  return PATH_LINE.exec(last)?.[1] ?? null;
}

export function continueText(path: string): string {
  return `${NOTICE_PREFIX} 지난 세션이 길어져 이어서 진행합니다. ${path}를 읽고 이어서 진행하세요.`;
}

/** `SIA_WORKER_HANDOFF_PERCENT` lowers the threshold to try a handoff in the real app without a long conversation. */
export function handoffPercentOf(value: string | undefined): number {
  const percent = Number(value);
  return Number.isFinite(percent) && percent > 0 ? percent : WORKER_HANDOFF_PERCENT;
}

export function handoffStateLabel(state: WorkerHandoffState): string {
  return state.phase === "handing-off" ? "넘기는 중 · handoff 문서 작성" : `넘기기 실패 · ${FAILURE_LABEL[state.reason]} · 이 세션을 계속 씁니다`;
}
