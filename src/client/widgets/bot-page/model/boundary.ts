/** What sits between two conversations of a bot's chat: a date line when the day changes, else a faint time line. */
export type Boundary = { kind: "date" | "time"; label: string };

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** `previousAt` is the last moment of the conversation before, null when nothing comes before it. */
export function boundaryBetween(previousAt: number | null, nextAt: number, now: number): Boundary {
  const next = new Date(nextAt);
  if (previousAt !== null && sameDay(new Date(previousAt), next)) {
    return { kind: "time", label: next.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" }) };
  }
  const otherYear = next.getFullYear() !== new Date(now).getFullYear();
  return { kind: "date", label: next.toLocaleDateString("ko-KR", { ...(otherYear ? { year: "numeric" } : {}), month: "long", day: "numeric", weekday: "long" }) };
}

const clock = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });

/** When a conversation ran, for the list of past ones: its day, then its start and end times. */
export function segmentRange(segment: { startedAt: number; endedAt: number }, now: number): string {
  const day = boundaryBetween(null, segment.startedAt, now).label;
  const end = boundaryBetween(segment.startedAt, segment.endedAt, now);
  if (end.kind === "time" && end.label === clock(segment.startedAt)) return `${day} ${clock(segment.startedAt)}`;
  return end.kind === "time" ? `${day} ${clock(segment.startedAt)}–${end.label}` : `${day} ${clock(segment.startedAt)} – ${end.label} ${clock(segment.endedAt)}`;
}
