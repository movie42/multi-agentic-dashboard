/** Written by the daemon in its data folder each time a session hands off; the app server reads it for the past sessions list. */
export const SESSION_LINEAGE_FILE = "session-lineage.json";

/** The conversation `from` continues in `to` (Claude Code session ids). */
export interface LineageLink {
  from: string;
  to: string;
  at: number;
}

export interface SessionLineage {
  previous: string | null;
  next: string | null;
}

function linkOf(value: unknown): LineageLink | null {
  if (typeof value !== "object" || value === null) return null;
  const from = "from" in value ? value.from : null;
  const to = "to" in value ? value.to : null;
  const at = "at" in value ? value.at : null;
  return typeof from === "string" && typeof to === "string" && typeof at === "number" ? { from, to, at } : null;
}

export function parseLineage(body: unknown): LineageLink[] {
  const links = typeof body === "object" && body !== null && "links" in body ? body.links : null;
  return (Array.isArray(links) ? links : []).flatMap((item: unknown) => {
    const link = linkOf(item);
    return link ? [link] : [];
  });
}

export function lineageOf(links: readonly LineageLink[], id: string): SessionLineage {
  return {
    previous: links.findLast((link) => link.to === id)?.from ?? null,
    next: links.findLast((link) => link.from === id)?.to ?? null,
  };
}
