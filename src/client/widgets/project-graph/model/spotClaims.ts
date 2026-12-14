import type { ProjectGraph } from "./graph";
import type { Point } from "./layout";

/** How long a right-click waits for the box it started to show up. */
export const CLAIM_TTL = 120_000;

/** A right-click that started something: the spot it was made at, waiting for the box it starts. */
export interface SpotClaim {
  id: string;
  at: Point;
  madeAt: number;
  match: { kind: "sia"; botId: string } | { kind: "box"; worktreeId: string; shell: boolean; known: readonly string[] };
}

export interface ClaimedSpot {
  claimId: string;
  nodeId: string;
  at: Point;
}

/**
 * Each claim's box while it has no saved spot: for a 시아 the session that runs her bot, otherwise the
 * first session or terminal of the worktree that was not there at the click. A box answers one claim,
 * oldest claim first; once the box is saved the claim is done and answers nothing more.
 */
export function claimedSpots(claims: ReadonlyArray<SpotClaim>, graph: ProjectGraph, saved: Readonly<Record<string, Point>>): ClaimedSpot[] {
  const nodes = [...graph.nodes.values()];
  const taken = new Set<string>();
  return [...claims]
    .sort((a, b) => a.madeAt - b.madeAt)
    .flatMap((claim) => {
      const { match } = claim;
      const node = nodes.find((candidate) => {
        if (taken.has(candidate.id)) return false;
        if (match.kind === "sia") return candidate.kind === "conductor" && candidate.agent.orchestration?.conductor?.bot === match.botId;
        return candidate.kind === (match.shell ? "shell" : "session") && candidate.agent.worktreeId === match.worktreeId && !match.known.includes(candidate.id);
      });
      if (!node) return [];
      taken.add(node.id);
      return saved[node.id] === undefined ? [{ claimId: claim.id, nodeId: node.id, at: claim.at }] : [];
    });
}
