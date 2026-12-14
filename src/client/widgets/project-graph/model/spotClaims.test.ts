import { describe, expect, it } from "vitest";
import type { WorktreeSummary } from "@/common/board/types";
import { agentCard } from "../../../../../test/fixtures";
import { buildGraph } from "./graph";
import { claimedSpots, type SpotClaim } from "./spotClaims";

function worktree(path: string): WorktreeSummary {
  return {
    worktreeId: path, repo: "shop", name: path, branch: null, path, projectPath: "/p/shop", isMain: false, parentWorktreeId: null, unread: false,
    lastActivityAt: null, flowTasks: [], otherFlowTasks: [], pullRequest: { kind: "none" }, jira: { kind: "not-applicable" }, featureId: null,
  };
}

const sia = (id: string, bot: string) =>
  agentCard({
    id,
    worktreeId: "/p/shop-a",
    repo: "shop",
    orchestration: {
      conductor: { scope: { kind: "project", root: "/p/shop-a", paths: [], projects: ["/p/shop-a"] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot },
      parentId: null,
      links: [],
    },
  });
const session = (id: string) => agentCard({ id, worktreeId: "/p/shop-a", repo: "shop" });
const terminal = (id: string) => agentCard({ id, worktreeId: "/p/shop-a", repo: "shop", agentType: "shell" });
const graphOf = (...agents: ReturnType<typeof agentCard>[]) => buildGraph(agents, [worktree("/p/shop-a")], []);
const NOW = 1_000_000;

describe("claimedSpots", () => {
  it("gives a 시아 started from a right-click the clicked spot, by the bot she runs", () => {
    const claims: SpotClaim[] = [{ id: "c1", at: { x: 10, y: 20 }, madeAt: NOW, match: { kind: "sia", botId: "bot-1" } }];
    const spots = claimedSpots(claims, graphOf(session("a1"), sia("s9", "bot-1")), {});
    expect(spots).toEqual([{ claimId: "c1", nodeId: "s9", at: { x: 10, y: 20 } }]);
  });

  it("gives the first new session or terminal of the worktree the spot, not one that was there before", () => {
    const claims: SpotClaim[] = [
      { id: "c1", at: { x: 1, y: 1 }, madeAt: NOW, match: { kind: "box", worktreeId: "/p/shop-a", shell: false, known: ["a1"] } },
      { id: "c2", at: { x: 2, y: 2 }, madeAt: NOW, match: { kind: "box", worktreeId: "/p/shop-a", shell: true, known: [] } },
    ];
    const spots = claimedSpots(claims, graphOf(session("a1"), session("a2"), terminal("t1")), {});
    expect(spots).toEqual([
      { claimId: "c1", nodeId: "a2", at: { x: 1, y: 1 } },
      { claimId: "c2", nodeId: "t1", at: { x: 2, y: 2 } },
    ]);
  });

  it("is done once its box is saved: it never grabs the next new box of the worktree", () => {
    const claim: SpotClaim = { id: "c1", at: { x: 1, y: 1 }, madeAt: NOW, match: { kind: "box", worktreeId: "/p/shop-a", shell: false, known: ["a1"] } };
    expect(claimedSpots([claim], graphOf(session("a1"), session("a2"), session("a3")), { a2: { x: 0, y: 0 } })).toEqual([]);
  });
});
