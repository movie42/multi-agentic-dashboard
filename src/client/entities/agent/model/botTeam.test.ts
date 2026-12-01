import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { botTeam } from "./botTeam";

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
});
