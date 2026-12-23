import { describe, expect, it } from "vitest";
import type { RunnerLaunchRequest, RunnerSession } from "../../src/common/runner/types.ts";
import { callSessionTool, handleSessionMessage, sessionInstructions, type SessionToolDeps } from "./sessionTools.ts";

const ROOT = "/code/shop";
const OTHER = "/code/shop-COMP-1";
const SKILLS = "/code/skills";
const SKILLS_WORKTREE = "/code/skills-docs";

function session(id: string, cwd: string, kind: "claude" | "shell" = "claude"): RunnerSession {
  return { id, cwd, kind, status: "idle", permission: null } as unknown as RunnerSession;
}

function setup() {
  const sessions = new Map<string, RunnerSession>([["me", session("me", ROOT)]]);
  const launched: RunnerLaunchRequest[] = [];
  const links: Array<{ from: string; to: string; kind: string }> = [];
  const writes: Array<{ id: string; data: string }> = [];
  let next = 0;
  const deps: SessionToolDeps = {
    get: (id) => sessions.get(id) ?? null,
    launch: (request) => {
      launched.push(request);
      const opened = session(`new${(next += 1)}`, request.cwd, request.kind === "shell" ? "shell" : "claude");
      sessions.set(opened.id, opened);
      return opened;
    },
    connect: (from, to, kind) => void links.push({ from, to, kind }),
    parentOf: (id) => links.find((link) => link.to === id && link.kind === "delegate")?.from ?? null,
    lastAnswer: () => "done",
    terminals: {
      open: (owner, { cwd, command, title }) => {
        const { id } = deps.launch({ cwd, kind: "shell", title });
        deps.connect(owner, id, "delegate");
        writes.push({ id, data: `${command}\r` });
        return { id, reused: false };
      },
      close: () => true,
    },
    log: async () => "line 1\nline 2",
    worktreesOf: async (folder) => (folder === SKILLS ? [SKILLS, SKILLS_WORKTREE] : [ROOT, OTHER]),
    projects: async () => [ROOT, SKILLS],
    isDirectory: async () => true,
  };
  return { deps, launched, links, writes };
}

describe("tools for a session a person opened", () => {
  it("opens a new session in one of its project's worktrees and records that this session opened it", async () => {
    const { deps, launched, links } = setup();
    const result = await callSessionTool("me", "start_session", { cwd: OTHER, prompt: "fix the login" }, deps);
    expect(result.isError).toBeUndefined();
    expect(launched).toEqual([{ cwd: OTHER, prompt: "fix the login" }]);
    expect(links).toEqual([{ from: "me", to: "new1", kind: "delegate" }]);
  });

  it("opens a dashboard shell terminal that runs the command, named after it", async () => {
    const { deps, launched, links, writes } = setup();
    const result = await callSessionTool("me", "start_terminal", { cwd: ROOT, command: "bun run dev -p 3130" }, deps);
    expect(result.isError).toBeUndefined();
    expect(launched).toEqual([{ cwd: ROOT, kind: "shell", title: "bun run dev -p 3130" }]);
    expect(links).toEqual([{ from: "me", to: "new1", kind: "delegate" }]);
    expect(writes).toEqual([{ id: "new1", data: "bun run dev -p 3130\r" }]);
  });

  it("opens a new session in a worktree of another project registered on the dashboard", async () => {
    const { deps, launched } = setup();
    const result = await callSessionTool("me", "start_session", { cwd: SKILLS_WORKTREE, prompt: "update the flow skill" }, deps);
    expect(result.isError).toBeUndefined();
    expect(launched).toEqual([{ cwd: SKILLS_WORKTREE, prompt: "update the flow skill" }]);
  });

  it("refuses a folder outside every dashboard project and lists the folders it allows", async () => {
    const { deps, launched } = setup();
    const result = await callSessionTool("me", "start_terminal", { cwd: "/etc" }, deps);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("is not a worktree of a project on the dashboard");
    expect(result.content[0]?.text).toContain(OTHER);
    expect(result.content[0]?.text).toContain(SKILLS_WORKTREE);
    expect(launched).toEqual([]);
  });

  it("reads the recent lines of a terminal it opened, but not of a session it did not open", async () => {
    const { deps } = setup();
    await callSessionTool("me", "start_terminal", { cwd: ROOT, command: "bun run build" }, deps);
    const own = await callSessionTool("me", "read_result", { session_id: "new1" }, deps);
    expect(own.content[0]?.text).toContain("line 2");
    const foreign = await callSessionTool("me", "read_result", { session_id: "me" }, deps);
    expect(foreign.isError).toBe(true);
  });

  it("lists its tools next to render_ui and tells the session to use them", async () => {
    const { deps } = setup();
    const reply = await handleSessionMessage("me", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, deps);
    const names = ((reply?.result as { tools: Array<{ name: string }> }).tools ?? []).map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["start_session", "start_terminal", "read_result", "render_ui"]));
    expect(sessionInstructions()).toContain("start_terminal");
    expect(sessionInstructions()).toContain("close_terminal");
    expect(sessionInstructions()).toContain("ac-worktree");
    expect(sessionInstructions()).toContain("any project on the dashboard");
  });
});

describe("canvas tools for a session started from the canvas", () => {
  const canvas = (branches: string[]) => {
    const chosen: string[] = [];
    return {
      chosen,
      access: {
        branchesOf: async () => branches,
        choose: async (_id: string, label: string) => (branches.includes(label) ? (chosen.push(label), true) : false),
        read: async (id: string) => (id === "me" ? "맡은 일: 테스트" : null),
      },
    };
  };

  it("picks a judge branch by name and refuses a name no arrow carries", async () => {
    const { deps } = setup();
    const { access, chosen } = canvas(["통과", "실패"]);
    expect((await callSessionTool("me", "choose_branch", { branch: "실패", reason: "2개 실패" }, { ...deps, canvas: access })).isError).toBeUndefined();
    expect(chosen).toEqual(["실패"]);
    expect((await callSessionTool("me", "choose_branch", { branch: "보류", reason: "" }, { ...deps, canvas: access })).isError).toBe(true);
  });

  it("reads what the canvas links to this session", async () => {
    const { deps } = setup();
    const result = await callSessionTool("me", "read_canvas", {}, { ...deps, canvas: canvas([]).access });
    expect(result.content[0]?.text).toBe("맡은 일: 테스트");
  });

  it("lists choose_branch only for a session with branches to pick", async () => {
    const { deps } = setup();
    const names = async (branches: string[]) => {
      const reply = await handleSessionMessage("me", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { ...deps, canvas: canvas(branches).access });
      const tools: unknown = (reply?.result as { tools: { name: string }[] }).tools;
      return Array.isArray(tools) ? tools.map((tool: { name: string }) => tool.name) : [];
    };
    expect(await names(["통과"])).toContain("choose_branch");
    expect(await names([])).not.toContain("choose_branch");
    expect(await names([])).toContain("read_canvas");
  });
});
