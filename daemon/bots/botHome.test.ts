import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultSia } from "../../src/common/bots/types.ts";
import { botRole, ensureBotHome, MEMORY_FILE, SOUL_FILE } from "./botHome.ts";

describe("bot home", () => {
  it("writes SOUL.md with the four tone lines and an empty MEMORY.md once", async () => {
    const home = path.join(await mkdtemp(path.join(tmpdir(), "bot-")), "sia");
    await ensureBotHome(home, defaultSia(0));
    expect(await readFile(path.join(home, SOUL_FILE), "utf8")).toContain("- 결론과 근거를 먼저\n- 재촉하지 않음\n- 정할 것이 있을 때만 부름\n- 감탄 없이 짧게");
    await writeFile(path.join(home, MEMORY_FILE), "# 시아의 기억\n\n- 리뷰는 오전에 몰아서 함\n");
    await ensureBotHome(home, defaultSia(0));
    expect(await readFile(path.join(home, MEMORY_FILE), "utf8")).toContain("오전에 몰아서");
  });

  it("puts the rules first and the files as they are on disk now into the role", async () => {
    const home = path.join(await mkdtemp(path.join(tmpdir(), "bot-")), "sia");
    await ensureBotHome(home, defaultSia(0));
    await writeFile(path.join(home, MEMORY_FILE), "- 금요일 오후엔 배포 안 함\n");
    const role = await botRole(defaultSia(0), home);
    expect(role.indexOf("resident bot")).toBeLessThan(role.indexOf("<SOUL.md>"));
    expect(role).toContain("<MEMORY.md>\n- 금요일 오후엔 배포 안 함\n</MEMORY.md>");
    expect(role).not.toMatch(/no git push|no PR merges/);
    expect(role).not.toContain("never write to outside services");
  });

  it("tells the bot when it moves into a fresh conversation and that the person still sees one chat", async () => {
    const home = path.join(await mkdtemp(path.join(tmpdir(), "bot-")), "sia");
    const role = await botRole(defaultSia(0), home);
    expect(role).not.toContain("Each wake starts a new conversation");
    expect(role).toContain("start_new_session");
    expect(role).toContain("one continuous chat");
  });

  it("tells the bot it may open a small session or a terminal itself, and that both count as hers", async () => {
    const home = path.join(await mkdtemp(path.join(tmpdir(), "bot-")), "sia");
    const role = await botRole(defaultSia(0), home);
    expect(role).not.toContain("You never open workers yourself");
    expect(role).toContain("start_session");
    expect(role).toContain("start_terminal");
  });

  it("makes directing sessions her main job: a worktree made at once, several sessions in it, terminals for long commands", async () => {
    const home = path.join(await mkdtemp(path.join(tmpdir(), "bot-")), "sia");
    const role = await botRole(defaultSia(0), home);
    expect(role).toContain("Your main job is to direct sessions");
    expect(role).toContain("request_worktree");
    expect(role).toContain("created at once");
    expect(role).toContain("several sessions");
    expect(role).toContain("You may do small things yourself");
    expect(role).not.toContain("start_conductor");
  });

  it("asks for a keyword per piece of work, never one project name over every turn", async () => {
    const home = path.join(await mkdtemp(path.join(tmpdir(), "bot-")), "sia");
    const role = await botRole(defaultSia(0), home);
    expect(role).toContain("A project name alone is never a keyword");
    expect(role).not.toContain("(U+, MIS, 토스, webp, 대시보드)");
  });

  it("builds the rules from this sia's role, scope and the other sias, without sitting above every conductor", async () => {
    const home = path.join(await mkdtemp(path.join(tmpdir(), "bot-")), "compose");
    const compose = { ...defaultSia(0), id: "compose", name: "컴포즈", isDefault: false, role: "컴포즈 구현 카드를 맡아요", scopeProjects: ["/code/compose"] };
    const dashboard = { ...defaultSia(0), id: "dash", name: "대시보드", isDefault: false, role: "대시보드 기능을 맡아요", scopeProjects: ["/code/dash"] };
    const role = await botRole(compose, home, [defaultSia(0), dashboard]);
    expect(role).not.toContain("You sit above every conductor");
    expect(role).toContain("컴포즈 구현 카드를 맡아요");
    expect(role).toContain("/code/compose");
    expect(role).toContain("대시보드 (id \"dash\"): 대시보드 기능을 맡아요");
    expect(role).toContain("hand_off");
    expect(role).not.toContain("You are the default sia");
    expect(await botRole(defaultSia(0), path.join(path.dirname(home), "sia"), [compose])).toContain("You are the default sia");
  });

  it("puts the shared USER.md in front of this sia's own MEMORY.md", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "bot-"));
    await writeFile(path.join(root, "USER.md"), "- 커밋 메시지는 한국어\n");
    const role = await botRole(defaultSia(0), path.join(root, "sia"), []);
    expect(role).toContain("<USER.md>\n- 커밋 메시지는 한국어\n</USER.md>");
    expect(role.indexOf("<USER.md>")).toBeLessThan(role.indexOf("<MEMORY.md>"));
  });
});
