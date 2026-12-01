import { displayStateOf, type RestOf } from "@/client/entities/agent";
import type { TodoSessionView } from "./sessions";

export type CardMotion = "mine" | "working" | "stale" | null;

export const STALE_MS = 30 * 60 * 1000;

export const MOTION_LABEL: Record<Exclude<CardMotion, null>, string> = {
  mine: "내 차례",
  working: "작업 중",
  stale: "오래 변화 없음",
};

export const MOTION_STRIPE: Record<Exclude<CardMotion, null>, string> = {
  mine: "bg-ask",
  working: "animate-pulse bg-now",
  stale: "bg-faint",
};

function lastChange(session: TodoSessionView): number | null {
  const times = [session.agent?.stateSince, session.agent?.updatedAt, session.summary?.updatedAt].filter(
    (time): time is number => typeof time === "number",
  );
  return times.length > 0 ? Math.max(...times) : null;
}

/**
 * What the card's attached sessions are doing, worked out on screen and never stored: one waiting on
 * me wins, then one working, then 30 minutes with no change across all of them.
 */
export function cardMotion(sessions: readonly TodoSessionView[], now: number, restOf?: RestOf): CardMotion {
  if (sessions.length === 0) return null;
  const states = sessions.flatMap((session) => (session.agent ? [displayStateOf(session.agent, restOf)] : []));
  if (states.some((state) => state === "blocked" || state === "waiting" || state === "done")) return "mine";
  if (states.includes("working")) return "working";
  const changes = sessions.map(lastChange).filter((time): time is number => time !== null);
  if (changes.length > 0 && now - Math.max(...changes) > STALE_MS) return "stale";
  return null;
}
