import type { GraphRef } from "@/common/gitGraph/types";

export type DoubleClickAction = { kind: "sync"; remoteBranch: string } | { kind: "switch"; branch: string };

interface DoubleClickContext {
  checkedOut: Record<string, string>;
}

/** What a double click on a ref chip does, after GitKraken: a remote or a checked-out branch syncs, an idle branch is checked out. */
export function doubleClickAction(decoration: GraphRef, context: DoubleClickContext): DoubleClickAction | null {
  if (decoration.kind === "remote") return decoration.name.endsWith("/HEAD") ? null : { kind: "sync", remoteBranch: decoration.name };
  if (decoration.kind !== "branch") return null;
  if (decoration.current || context.checkedOut[decoration.name] !== undefined) return { kind: "sync", remoteBranch: `origin/${decoration.name}` };
  return { kind: "switch", branch: decoration.name };
}

/** A double click on the row itself acts on its most useful ref: a remote first, then a local branch. */
export function rowDoubleClickAction(refs: readonly GraphRef[], context: DoubleClickContext): DoubleClickAction | null {
  const ordered = [...refs.filter((decoration) => decoration.kind === "remote"), ...refs.filter((decoration) => decoration.kind === "branch")];
  for (const decoration of ordered) {
    const action = doubleClickAction(decoration, context);
    if (action) return action;
  }
  return null;
}
