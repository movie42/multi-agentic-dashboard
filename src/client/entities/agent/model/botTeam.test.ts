import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { botTeam, siaStatus } from "./botTeam";

const scope = { kind: "app" as const, root: "/bots/sia", paths: [], projects: [] };
const asConductor = (bot: string | null) => ({
  conductor: { scope, knownProjects: [], worktreeRequest: null, projectRequest: null, bot },
  parentId: null,
  links: [],
});

describe("botTeam", () => {
  it("finds the bot's session and every session under it through its conductors", () => {
    const sia = agentCard({ id: "sia", orchestration: asConductor("sia") });
    const conductor = agentCard({ id: "c", parentId: "sia", orchestration: asConductor(null) });
    const worker = agentCard({ id: "w", parentId: "c" });
    const person = agentCard({ id: "p", orchestration: asConductor(null) });
    const theirs = agentCard({ id: "pw", parentId: "p" });
    const team = botTeam([person, worker, sia, theirs, conductor], "sia");
    expect(team.bot?.id).toBe("sia");
    expect(team.members.map((agent) => agent.id)).toEqual(["w", "sia", "c"]);
  });

  it("has no bot and no members while the bot is asleep", () => {
    expect(botTeam([agentCard({ id: "a" })], "sia")).toEqual({ bot: null, members: [] });
  });

  it("says what a sia is on: the session waiting on me first, and how many she handed work to", () => {
    const sia = agentCard({ id: "sia", state: "idle", orchestration: asConductor("sia") });
    const busy = agentCard({ id: "w1", parentId: "sia", state: "working", title: "토큰 버그" });
    const asking = agentCard({ id: "w2", parentId: "sia", state: "waiting", title: "결제 화면" });
    const team = botTeam([sia, busy, asking], "sia");
    expect(siaStatus(team, () => null)).toEqual({ state: "needs-me", waiting: 1, doing: "결제 화면", delegated: 2 });
  });

  it("is idle with nothing to say when she handed nothing out", () => {
    const sia = agentCard({ id: "sia", state: "idle", orchestration: asConductor("sia") });
    expect(siaStatus(botTeam([sia], "sia"), () => null)).toEqual({ state: "idle", waiting: 0, doing: null, delegated: 0 });
  });
});
