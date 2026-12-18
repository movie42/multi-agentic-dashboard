import type { HandoffEntry } from "./WorkerHandoff.ts";

export const HANDOFF_JOURNAL_FILE = "worker-handoffs.json";

function entryOf(value: unknown): HandoffEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const old = "old" in value ? value.old : null;
  const fresh = "fresh" in value ? value.fresh : null;
  const phase = "phase" in value ? value.phase : null;
  if (typeof old !== "string" || typeof fresh !== "string" || (phase !== "launched" && phase !== "moved")) return null;
  return { old, fresh, phase };
}

export function parseHandoffJournal(body: unknown): HandoffEntry[] {
  const entries = typeof body === "object" && body !== null && "entries" in body ? body.entries : null;
  return (Array.isArray(entries) ? entries : []).flatMap((item: unknown) => {
    const entry = entryOf(item);
    return entry ? [entry] : [];
  });
}
