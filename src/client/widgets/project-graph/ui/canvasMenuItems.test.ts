import { describe, expect, it, vi } from "vitest";
import { useRemoveWorktreeRequest } from "@/client/features/remove-worktree";
import { openWindow } from "@/client/shared/lib/openWindow";
import type { WorktreeSummary } from "@/common/board/types";
import type { TemplateRun } from "@/common/templates/types";
import { agentCard } from "../../../../../test/fixtures";
import { buildGraph, reservedId } from "../model/graph";
import type { MenuItem } from "./CanvasMenu";
import { menuFor, type MenuContext } from "./canvasMenuItems";
import type { MenuTarget } from "./CanvasStage";

vi.mock("@/client/shared/lib/openWindow", () => ({ openWindow: vi.fn() }));

function worktree(path: string, isMain = false): WorktreeSummary {
  return {
    worktreeId: path,
    repo: "shop",
    name: path.split("/").pop() ?? path,
    branch: null,
    path,
    projectPath: "/p/shop",
    isMain,
    parentWorktreeId: null,
    unread: false,
    lastActivityAt: null,
    flowTasks: [],
    otherFlowTasks: [],
    pullRequest: { kind: "none" },
    jira: { kind: "not-applicable" },
    featureId: null,
  };
}

const card = (key: string, title: string) => ({ key, title, prompt: `${title} 해줘`, kind: "work" as const, model: null, effort: null, continueFrom: false, pauseAfter: false, check: null });

const run: TemplateRun = {
  id: "r1",
  templateId: "t1",
  name: "기능 흐름",
  cwd: "/p/shop-a",
  intent: "",
  cards: [card("a", "구현"), card("b", "리뷰")],
  routes: [],
  state: "running",
  current: "a",
  sessions: { a: "s1" },
  choice: null,
  trips: {},
  hold: null,
  createdAt: 0,
};

const agents = [
  agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreePath: "/p/shop-a", title: "구현", terminalHandle: "t1", state: "done" }),
  agentCard({ id: "s2", worktreeId: "/p/shop-a", worktreePath: "/p/shop-a", title: "환불", terminalHandle: "t2", state: "done" }),
];
const graph = buildGraph(agents, [worktree("/p/shop", true), worktree("/p/shop-a")], [], [run]);

function context(overrides: Partial<MenuContext> = {}): MenuContext {
  return {
    graph,
    selected: [],
    select: vi.fn(),
    onAction: vi.fn(async () => {}),
    onOpenDoc: vi.fn(),
    onOpenWorktree: vi.fn(),
    onConnectFrom: vi.fn(),
    onEditLink: vi.fn(),
    onTidy: vi.fn(),
    onLaunchConductor: vi.fn(),
    onExpandTemplate: vi.fn(),
    onSaveAsTemplate: vi.fn(),
    onEditRun: vi.fn(),
    onEditColors: vi.fn(),
    rest: { restOf: () => null, setRest: vi.fn() },
    areas: { of: () => [], create: vi.fn(), moveTo: vi.fn(), rename: vi.fn(), toggle: vi.fn(), remove: vi.fn() },
    ...overrides,
  };
}

const labels = (items: MenuItem[]) => items.map((item) => item.label);

describe("menuFor", () => {
  it("offers a reserved template card its own menu", () => {
    const onEditRun = vi.fn();
    const menu = menuFor({ kind: "node", id: reservedId("r1", "b") }, context({ onEditRun }));
    expect(menu?.title).toBe("예약 카드 · 리뷰");
    const items = menu?.groups.flatMap((group) => group.items) ?? [];
    expect(labels(items)).toContain("흐름 고치기");
    items.find((item) => item.label === "흐름 고치기")?.run();
    expect(onEditRun).toHaveBeenCalledWith(run);
  });

  const targets: Array<[string, MenuTarget, string[]]> = [
    ["a session", { kind: "node", id: "s1" }, []],
    ["a worktree", { kind: "cluster", id: graph.clusters.find((cluster) => !cluster.worktree.isMain)?.id ?? "" }, []],
    ["the selection", { kind: "canvas", id: "" }, ["s1", "s2"]],
    ["a reserved card", { kind: "node", id: reservedId("r1", "b") }, []],
  ];

  it.each(targets)("keeps the destructive items of %s together in the last group", (_, target, selected) => {
    const groups = menuFor(target, context({ selected }))?.groups ?? [];
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.every((group) => group.items.length > 0)).toBe(true);
    expect(groups.findIndex((group) => group.items.some((item) => item.danger))).toBe(groups.length - 1);
    expect(groups.at(-1)).toMatchObject({ label: "닫기·지우기" });
    expect(groups.at(-1)?.items.every((item) => item.danger)).toBe(true);
  });

  it("groups a session menu into open, create, state, arrange and close, in that order", () => {
    const groups = menuFor({ kind: "node", id: "s1" }, context())?.groups ?? [];
    expect(groups.map((group) => [group.label, labels(group.items)])).toEqual([
      ["열기", ["패널에서 열기", "새 창에서 열기", "워크트리 열기", "셸 터미널"]],
      ["만들기", ["다른 세션과 잇기"]],
      ["상태 바꾸기", ["쉬는 중으로 바꾸기", "잠자는 중으로 바꾸기"]],
      ["정리", ["새 영역으로 묶기", "템플릿으로 저장"]],
      ["닫기·지우기", ["세션 닫기"]],
    ]);
  });

  it("opens a terminal from a session, named after it and linked to it", () => {
    const onAction = vi.fn(async () => {});
    const items = menuFor({ kind: "node", id: "s1" }, context({ onAction }))?.groups.flatMap((group) => group.items) ?? [];
    items.find((item) => item.label === "셸 터미널")?.run();
    expect(onAction).toHaveBeenCalledWith({ type: "open-terminal", worktreePath: "/p/shop-a", openedFrom: { sessionId: "s1", title: "구현" } });
  });

  it("opens a terminal from a worktree with no session to link", () => {
    const onAction = vi.fn(async () => {});
    const cluster = graph.clusters.find((entry) => entry.worktree.path === "/p/shop-a")!;
    const items = menuFor({ kind: "cluster", id: cluster.id }, context({ onAction }))?.groups.flatMap((group) => group.items) ?? [];
    items.find((item) => item.label === "셸 터미널")?.run();
    expect(onAction).toHaveBeenCalledWith({ type: "open-terminal", worktreePath: "/p/shop-a" });
  });

  it("opens '변경 읽기' of a worktree on the explorer window's 변경 side, whole branch", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    const cluster = graph.clusters.find((entry) => entry.worktree.path === "/p/shop-a")!;
    const items = menuFor({ kind: "cluster", id: cluster.id }, context())?.groups.flatMap((group) => group.items) ?? [];
    items.find((item) => item.label === "변경 읽기")?.run();
    vi.unstubAllGlobals();
    expect(open).toHaveBeenCalledWith("/files?path=%2Fp%2Fshop-a&view=changes&range=branch", "_blank", "noopener");
  });

  it("opens a session in its own window", () => {
    const items = menuFor({ kind: "node", id: "s1" }, context())?.groups.flatMap((group) => group.items) ?? [];
    items.find((item) => item.label === "새 창에서 열기")?.run();
    expect(vi.mocked(openWindow)).toHaveBeenCalledWith("/session?id=s1", expect.objectContaining({ width: expect.any(Number) }), expect.stringMatching(/^session-window:/), undefined);
  });

  it("opens a worktree's board in its own window", () => {
    const open = menuFor({ kind: "cluster", id: graph.clusters.find((entry) => entry.worktree.path === "/p/shop-a")!.id }, context())?.groups[0];
    expect(labels(open?.items ?? []).slice(0, 2)).toEqual(["워크트리 열기", "새 창에서 열기"]);
    open?.items[1]?.run();
    expect(vi.mocked(openWindow)).toHaveBeenCalledWith("/?repo=shop&worktree=%2Fp%2Fshop-a", expect.objectContaining({ width: expect.any(Number) }), "board:shop:/p/shop-a");
  });

  it("asks to remove a worktree in place, without switching to it", () => {
    useRemoveWorktreeRequest.setState({ request: null });
    const onOpenWorktree = vi.fn();
    const cluster = graph.clusters.find((entry) => entry.worktree.path === "/p/shop-a")!;
    const items = menuFor({ kind: "cluster", id: cluster.id }, context({ onOpenWorktree }))?.groups.flatMap((group) => group.items) ?? [];
    items.find((item) => item.label === "워크트리 삭제")?.run();
    expect(onOpenWorktree).not.toHaveBeenCalled();
    expect(useRemoveWorktreeRequest.getState().request).toEqual({ worktree: cluster.worktree, sessionCount: 2 });
  });

  // The swatch row on top of the menu paints; its '직접' button opens the full editor.
  const recolor = (target: MenuTarget, overrides: Partial<MenuContext> = {}) => {
    const onEditColors = vi.fn();
    const colors = menuFor(target, context({ onEditColors, ...overrides }))?.colors;
    colors?.custom();
    return { targets: colors?.targets, onEditColors };
  };

  it("paints only the right-clicked session card", () => {
    const { targets, onEditColors } = recolor({ kind: "node", id: "s1" });
    expect(targets).toEqual([{ scope: "card", id: "s1" }]);
    expect(onEditColors).toHaveBeenCalledWith([{ scope: "card", id: "s1" }], "구현");
  });

  it("paints every selected card when the click lands on the selection", () => {
    const { targets, onEditColors } = recolor({ kind: "node", id: "s1" }, { selected: ["s1", "s2"] });
    const both = [
      { scope: "card", id: "s1" },
      { scope: "card", id: "s2" },
    ];
    expect(targets).toEqual(both);
    expect(onEditColors).toHaveBeenCalledWith(both, "고른 세션 2개");
  });

  it("paints a worktree frame, not the sessions inside it", () => {
    const cluster = graph.clusters.find((entry) => entry.worktree.path === "/p/shop-a")!;
    const { targets, onEditColors } = recolor({ kind: "cluster", id: cluster.id });
    expect(targets).toEqual([{ scope: "worktree", id: "/p/shop-a" }]);
    expect(onEditColors).toHaveBeenCalledWith([{ scope: "worktree", id: "/p/shop-a" }], "워크트리 · shop-a");
  });

  it("gives a project frame on the all-projects canvas a menu that paints it", () => {
    expect(recolor({ kind: "project", id: "shop" }).targets).toEqual([{ scope: "project", id: "shop" }]);
  });

  it("keeps the canvas actions in a project frame's menu, since its empty inside is canvas too", () => {
    const items = menuFor({ kind: "project", id: "shop" }, context())?.groups.flatMap((group) => group.items) ?? [];
    expect(labels(items)).toEqual(["모든 세션 고르기", "자동 정리"]);
  });

  it("puts the project menu the sidebar had on a project frame: open, new window, focus, workflow, and removing after a confirm", () => {
    const project = { open: vi.fn(), openWindow: vi.fn(), isFocused: () => false, toggleFocus: vi.fn(), modeLabel: () => "회사", toggleMode: vi.fn(), remove: vi.fn() };
    const groups = menuFor({ kind: "project", id: "shop" }, context({ project }))?.groups ?? [];
    const byGroup = Object.fromEntries(groups.map((group) => [group.label, labels(group.items)]));
    expect(byGroup["열기"]).toEqual(["들어가기", "새 창에서 열기"]);
    expect(byGroup["정리"]).toEqual(["포커스에 넣기", "워크플로 바꾸기", "모든 세션 고르기", "자동 정리"]);
    const remove = groups.flatMap((group) => group.items).find((item) => item.label === "프로젝트 목록에서 빼기");
    expect(remove?.confirm).toBeTruthy();
    remove?.run();
    expect(project.remove).toHaveBeenCalledWith("shop");
    groups.flatMap((group) => group.items).find((item) => item.label === "들어가기")?.run();
    expect(project.open).toHaveBeenCalledWith("shop");
  });

  it("gives the frame outside every project no project menu", () => {
    const project = { open: vi.fn(), openWindow: vi.fn(), isFocused: () => false, toggleFocus: vi.fn(), modeLabel: () => "회사", toggleMode: vi.fn(), remove: vi.fn() };
    const items = menuFor({ kind: "project", id: "" }, context({ project }))?.groups.flatMap((group) => group.items) ?? [];
    expect(labels(items)).toEqual(["모든 세션 고르기", "자동 정리"]);
  });

  it("offers no colours for a line or the empty canvas", () => {
    expect(menuFor({ kind: "canvas", id: "" }, context())?.colors).toBeUndefined();
  });

  it("no longer hides recolouring in the arrange group", () => {
    const items = menuFor({ kind: "node", id: "s1" }, context())?.groups.flatMap((group) => group.items) ?? [];
    expect(items.some((item) => item.label.includes("색"))).toBe(false);
  });

  describe("areas", () => {
    const later = { id: "later", name: "나중에 볼 일", memberIds: ["s2"], collapsed: false };
    const areas = (overrides: Partial<MenuContext["areas"]> = {}): MenuContext["areas"] => ({
      of: (worktreeId) => (worktreeId === "/p/shop-a" ? [later] : []),
      create: vi.fn(),
      moveTo: vi.fn(),
      rename: vi.fn(),
      toggle: vi.fn(),
      remove: vi.fn(),
      ...overrides,
    });
    const items = (target: MenuTarget, ctx: Partial<MenuContext>) => menuFor(target, context(ctx))?.groups.flatMap((group) => group.items) ?? [];

    it("moves a session into one of its worktree's areas", () => {
      const moveTo = vi.fn();
      const move = items({ kind: "node", id: "s1" }, { areas: areas({ moveTo }) }).find((item) => item.label === "영역으로 옮기기");
      expect(labels(move?.children ?? [])).toEqual(["나중에 볼 일"]);
      move?.children?.[0]?.run();
      expect(moveTo).toHaveBeenCalledWith(["s1"], "later");
    });

    it("takes a session out of its area", () => {
      const moveTo = vi.fn();
      items({ kind: "node", id: "s2" }, { areas: areas({ moveTo }) })
        .find((item) => item.label === "'나중에 볼 일'에서 빼기")
        ?.run();
      expect(moveTo).toHaveBeenCalledWith(["s2"], null);
    });

    it("gives an area its own menu: rename, select, fold and remove", () => {
      const remove = vi.fn();
      const menu = menuFor({ kind: "area", id: "later" }, context({ areas: areas({ remove }) }));
      expect(menu?.rename?.value).toBe("나중에 볼 일");
      const all = menu?.groups.flatMap((group) => group.items) ?? [];
      expect(labels(all)).toEqual(["안의 세션 1개 고르기", "접기", "영역 지우기"]);
      all.at(-1)?.run();
      expect(remove).toHaveBeenCalledWith("later");
    });
  });
});
