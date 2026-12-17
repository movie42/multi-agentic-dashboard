import { describe, expect, it } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { canvasAgentsOf } from "./canvasAgents";

const scope = { kind: "app" as const, root: "/bots/compose", paths: [], projects: [] };
const asConductor = (bot: string | null) => ({ conductor: { scope, knownProjects: [], worktreeRequest: null, projectRequest: null, bot }, parentId: null, links: [] });

describe("canvasAgentsOf", () => {
  it("puts every sia's own session on the canvas under her name, beside the sessions in view", () => {
    const worker = agentCard({ id: "w", repo: "shop" });
    const sia = agentCard({ id: "s", repo: "", orchestration: asConductor("compose") });
    const unnamed = agentCard({ id: "u", repo: "", title: "남은 세션", orchestration: asConductor("ghost") });
    const result = canvasAgentsOf([worker], [worker, sia, unnamed], [{ id: "compose", name: "모바일오더", originProject: null }], []);
    expect(result.map((agent) => agent.id)).toEqual(["w", "s", "u"]);
    expect(result[1]?.title).toBe("모바일오더");
    expect(result[2]?.title).toBe("남은 세션");
  });

  it("names a sia's box after her even when her session has a title of its own", () => {
    const sia = agentCard({ id: "s", repo: "", session: { id: "s-1", title: "할일 정리", titleSource: "custom", bookmark: null }, orchestration: asConductor("compose") });
    const [box] = canvasAgentsOf([], [sia], [{ id: "compose", name: "모바일오더", originProject: null }], []);
    expect(box?.session?.title).toBe("모바일오더");
  });

  it("puts a sia made from a worktree into that worktree's project", () => {
    const sia = agentCard({ id: "s", repo: "", orchestration: asConductor("compose") });
    const [box] = canvasAgentsOf([], [sia], [{ id: "compose", name: "모바일오더", originProject: "/code/shop" }], [{ projectPath: "/code/shop", repo: "shop" }]);
    expect(box?.repo).toBe("shop");
  });

  it("leaves a sia with no project of her own outside every project, wherever her sessions work", () => {
    const sia = agentCard({ id: "s", repo: "shop", orchestration: asConductor("compose") });
    const worker = (id: string, repo: string) => agentCard({ id, repo, orchestration: { conductor: null, parentId: "s", links: [] } });
    const result = canvasAgentsOf([sia], [sia, worker("w1", "shop"), worker("w2", "shop")], [{ id: "compose", name: "모바일오더", originProject: null }], []);
    expect(result.find((agent) => agent.id === "s")?.repo).toBe("");
  });

  it("keeps sias off the canvas until the list of sias is read, so none is drawn under her id or in the wrong project", () => {
    const worker = agentCard({ id: "w", repo: "shop" });
    const sia = agentCard({ id: "s", repo: "", orchestration: asConductor("compose") });
    expect(canvasAgentsOf([worker], [worker, sia], undefined, []).map((agent) => agent.id)).toEqual(["w"]);
  });

  it("leaves out sessions with a project that the view hides", () => {
    const hidden = agentCard({ id: "h", repo: "web" });
    expect(canvasAgentsOf([], [hidden], [], [])).toEqual([]);
  });
});
