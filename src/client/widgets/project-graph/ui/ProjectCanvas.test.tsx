import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { OrchestrationLink } from "@/common/orchestration/types";
import userEvent from "@testing-library/user-event";
import { agentCard } from "../../../../../test/fixtures";
import { requestDock, useSessionDockStore } from "@/client/entities/agent";
import { useDocViewerStore } from "@/client/features/view-doc";
import { useStoredListStore } from "@/client/shared/lib/storedListStore";
import { openWindow } from "@/client/shared/lib/openWindow";
import { removeBot } from "@/client/entities/runner";
import { useRemoveWorktreeRequest } from "@/client/features/remove-worktree";
import { requestAim, returnFromAim, useCanvasAimStore } from "../model/canvasAim";
import { ProjectCanvas, type CanvasPanel } from "./ProjectCanvas";

vi.mock("@/client/shared/lib/openWindow", () => ({ openWindow: vi.fn(() => true) }));
vi.mock("@/client/entities/runner", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/client/entities/runner")>()), removeBot: vi.fn(async () => {}) }));

const activeContent = (panel: CanvasPanel) => panel.tabs.find((tab) => tab.id === panel.activeId)?.content;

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

const link = (kind: OrchestrationLink["kind"], from: string, to: string): OrchestrationLink => ({
  id: `${kind}-${from}-${to}`,
  kind,
  from,
  to,
  prompt: null,
  trips: 0,
  paused: false,
  createdAt: 0,
});

const conductor = { scope: { kind: "project" as const, root: "/p/shop", paths: [], projects: ["/p/shop"] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null };

function renderCanvas(agents: AgentCard[], onAction = vi.fn(async (): Promise<boolean | void> => {}), elsewhere: { everyAgent?: AgentCard[]; onOpenElsewhere?: (repo: string, worktreeId: string) => void } = {}) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ProjectCanvas
        scope={{ kind: "project", repo: "shop" }}
        worktrees={[worktree("/p/shop", true), worktree("/p/shop-a")]}
        agents={agents}
        everyAgent={elsewhere.everyAgent ?? agents}
        onOpenElsewhere={elsewhere.onOpenElsewhere ?? (() => {})}
        modeOf={() => "personal"}
        now={0}
        header={<h1>shop</h1>}
        renderCard={(agent) => <div data-testid="card">{agent.title}</div>}
        onAction={onAction}
        onOpenWorktree={() => {}}
        renderPanel={(panel) => (
          <div>
            <button type="button" aria-label="오른쪽 패널 접기" onClick={panel.onCollapse} />
            <div role="tablist">
              {panel.tabs.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={tab.id === panel.activeId} onClick={() => panel.onActivate(tab.id)}>
                  {tab.label}
                </button>
              ))}
            </div>
            {panel.tabs.map(
              (tab) =>
                tab.onDetach && (
                  <span key={`detach:${tab.id}`}>
                    <button type="button" onClick={() => tab.onDetach?.({ left: 900, top: 40 })}>
                      {`${tab.label} 떼기`}
                    </button>
                    <button type="button" onClick={() => tab.onMoved?.()}>
                      {`${tab.label} 옮겨 감`}
                    </button>
                  </span>
                ),
            )}
            <button type="button" onClick={() => panel.onDropSession?.("t")}>
              터미널 받기
            </button>
            {activeContent(panel)}
          </div>
        )}
      />
    </QueryClientProvider>,
  );
  return onAction;
}

beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
});

describe("ProjectCanvas", () => {
  afterEach(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith("agent-control:panel-tabs:")) localStorage.removeItem(key);
  });

  describe("state chips", () => {
    afterEach(() => {
      localStorage.removeItem("agent-control:canvas:shop");
      localStorage.removeItem("agent-control:canvas-chips:shop");
    });

    it("narrows the canvas to the chip's sessions, hides frames left empty, and keeps the rest where they were", () => {
      renderCanvas([
        agentCard({ id: "idle", worktreeId: "/p/shop", worktreeName: "shop", title: "쉬는 세션", state: "idle" }),
        agentCard({ id: "busy", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "도는 세션", state: "working" }),
      ]);
      const spot = (id: string) => {
        const box = document.querySelector(`[data-node="${id}"]`);
        return box && { x: Number(box.getAttribute("x")), y: Number(box.getAttribute("y")) };
      };
      const before = spot("busy");
      fireEvent.click(screen.getByRole("button", { name: "작업 중 1" }));
      expect(spot("idle")).toBeNull();
      expect(document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop"]')).toBeNull();
      expect(spot("busy")).toEqual(before);
      expect(screen.getByRole("button", { name: "대기 1" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "모두 보기" }));
      expect(spot("idle")).not.toBeNull();
    });

    const chipsOn = (chips: string[]) => {
      localStorage.setItem("agent-control:canvas-chips:shop", JSON.stringify(chips));
      useStoredListStore.setState((state) => ({ lists: { ...state.lists, "agent-control:canvas-chips:shop": chips } }));
    };
    const saved = () => JSON.parse(localStorage.getItem("agent-control:canvas:shop") ?? "{\"positions\":{}}").positions;

    it("saves no spot for a box laid out while a chip hides its neighbours", () => {
      chipsOn(["working"]);
      renderCanvas([
        agentCard({ id: "idle", worktreeId: "/p/shop", worktreeName: "shop", title: "쉬는 세션", state: "idle" }),
        agentCard({ id: "busy", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "도는 세션", state: "working" }),
      ]);
      expect(saved().busy).toBeUndefined();
      fireEvent.click(screen.getByRole("button", { name: "모두 보기" }));
      expect(saved().busy).toBeDefined();
      expect(saved().idle).toBeDefined();
    });

    it("draws no far-off port for a terminal a chip hides", () => {
      const agents = [
        agentCard({ id: "s", worktreeId: "/p/shop", title: "연 세션", state: "working", orchestration: { conductor: null, parentId: null, links: [link("delegate", "s", "t")] } }),
        agentCard({ id: "t", worktreeId: "/p/shop", title: "빌드", agentType: "shell" }),
      ];
      chipsOn(["working"]);
      renderCanvas(agents);
      expect(document.querySelector('[data-node="s"]')).not.toBeNull();
      expect(document.querySelector('[data-node="t"]')).toBeNull();
      expect(document.querySelector("[data-port]")).toBeNull();
    });

    it("turns the chips off when a session they hide is opened from elsewhere", () => {
      chipsOn(["working"]);
      renderCanvas([
        agentCard({ id: "idle", worktreeId: "/p/shop", worktreeName: "shop", title: "쉬는 세션", state: "idle" }),
        agentCard({ id: "busy", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "도는 세션", state: "working" }),
      ]);
      expect(document.querySelector('[data-node="idle"]')).toBeNull();
      act(() => requestDock("idle"));
      expect(document.querySelector('[data-node="idle"]')).not.toBeNull();
      expect(screen.getByRole("button", { name: "작업 중 1" }).getAttribute("aria-pressed")).toBe("false");
    });
  });

  describe("going to what was asked for", () => {
    const KEY = "agent-control:canvas:shop";
    beforeEach(() => {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 800));
      useCanvasAimStore.setState({ pending: null, returnTo: null });
    });
    afterEach(() => {
      localStorage.removeItem(KEY);
      localStorage.removeItem("agent-control:canvas-chips:shop");
      useStoredListStore.setState({ lists: {} });
    });

    const finished = (id: string, at: number, more: Partial<AgentCard> = {}) =>
      agentCard({ id, worktreeId: "/p/shop-a", worktreeName: "shop-a", title: `${id} 일`, state: "done", stateSince: at, updatedAt: at, terminalHandle: id, ...more });
    const jump = () => screen.getByRole("button", { name: /^대답 대기 중 \d+$/ });
    const viewNow = () => {
      const [, x, y, zoom] = /translate\((\S+) (\S+)\) scale\((\S+)\)/.exec(document.querySelector("svg > g[transform]")?.getAttribute("transform") ?? "") ?? [];
      return { x: Number(x), y: Number(y), zoom: Number(zoom) };
    };
    const middleOf = (id: string) => {
      const box = document.querySelector(`[data-node="${id}"]`)!;
      const at = (name: string) => Number(box.getAttribute(name));
      const view = viewNow();
      return { x: (at("x") + at("width") / 2) * view.zoom + view.x, y: (at("y") + at("height") / 2) * view.zoom + view.y };
    };
    const front = () => screen.getAllByRole("tab").find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent;
    const spots = () => JSON.parse(localStorage.getItem(KEY) ?? "{}").positions;

    it("goes from the session that stopped last to the first, picking each one, then starts over", () => {
      renderCanvas([finished("a", 10), finished("b", 20), agentCard({ id: "busy", worktreeId: "/p/shop", title: "도는 일", state: "working" })]);
      expect(jump().textContent).toBe("대답 대기 중 2");
      const before = spots();
      const went = [1, 2, 3].map(() => {
        fireEvent.click(jump());
        return front();
      });
      expect(went).toEqual(["b 일", "a 일", "b 일"]);
      expect(middleOf("b").x).toBeCloseTo(500);
      expect(spots()).toEqual(before);
    });

    it("goes with the G key too, but not while typing", () => {
      renderCanvas([finished("a", 10)]);
      fireEvent.keyDown(window, { code: "KeyG", key: "g", metaKey: true });
      expect(front()).toBe("세션");
      fireEvent.keyDown(window, { code: "KeyG", key: "g" });
      expect(front()).toBe("a 일");
    });

    it("stays on the canvas but cannot be pressed when no session waits", () => {
      renderCanvas([agentCard({ id: "busy", worktreeId: "/p/shop", state: "working" })]);
      expect(jump()).toHaveProperty("disabled", true);
      expect(jump().textContent).toBe("대답 대기 중 0");
    });

    it("turns the chips off to go to a session they hide", () => {
      localStorage.setItem("agent-control:canvas-chips:shop", JSON.stringify(["working"]));
      renderCanvas([finished("a", 10), agentCard({ id: "busy", worktreeId: "/p/shop", title: "도는 일", state: "working" })]);
      expect(document.querySelector('[data-node="a"]')).toBeNull();
      fireEvent.click(jump());
      expect(document.querySelector('[data-node="a"]')).not.toBeNull();
      expect(front()).toBe("a 일");
      expect(middleOf("a").x).toBeCloseTo(500);
      expect(useStoredListStore.getState().lists["agent-control:canvas-chips:shop"]).toEqual([]);
    });

    it("keeps the chips for a 시아, who is drawn whatever they say", () => {
      localStorage.setItem("agent-control:canvas-chips:shop", JSON.stringify(["working"]));
      renderCanvas([finished("c", 10, { orchestration: { conductor, parentId: null, links: [] } }), agentCard({ id: "busy", worktreeId: "/p/shop", title: "도는 일", state: "working" })]);
      fireEvent.click(jump());
      expect(front()).toBe("c 일");
      expect(screen.getByRole("button", { name: "작업 중 1" }).getAttribute("aria-pressed")).toBe("true");
    });

    it("leaves G alone while a dialog is open", () => {
      renderCanvas([finished("a", 10)]);
      fireEvent.click(screen.getByRole("button", { name: "시아" }));
      fireEvent.keyDown(window, { code: "KeyG", key: "g" });
      expect(front()).toBe("세션");
    });

    it("goes to a session waiting on a permission, and leaves the 내 차례 chip a filter", () => {
      renderCanvas([finished("a", 10), finished("p", 20, { state: "blocked" })]);
      fireEvent.click(jump());
      expect(front()).toBe("p 일");
      expect(screen.getByRole("button", { name: "내 차례 2" }).getAttribute("aria-pressed")).toBe("false");
    });

    it("unfolds the side panel for the session", () => {
      renderCanvas([finished("a", 10)]);
      fireEvent.click(screen.getByRole("button", { name: "오른쪽 패널 접기" }));
      fireEvent.click(jump());
      expect(screen.queryByTitle("오른쪽 패널 펼치기")).toBeNull();
    });

    it("moves only the view for a project, comes back to where it was, and leaves an aim for another canvas alone", () => {
      const agents = [finished("a", 10), finished("w", 20, { repo: "web", worktreeId: "/p/web" })];
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ProjectCanvas
            scope={{ kind: "all" }}
            worktrees={[worktree("/p/shop-a"), { ...worktree("/p/web", true), repo: "web" }]}
            repos={["shop", "web"]}
            agents={agents}
            everyAgent={agents}
            onOpenElsewhere={() => {}}
            modeOf={() => "personal"}
            now={0}
            header={null}
            renderCard={() => null}
            onAction={vi.fn(async () => {})}
            onOpenWorktree={() => {}}
            renderPanel={activeContent}
          />
        </QueryClientProvider>,
      );
      const start = viewNow();
      const before = localStorage.getItem("agent-control:canvas::all");
      act(() => requestAim("shop", { kind: "projects", repos: ["web"] }));
      expect(viewNow()).toEqual(start);
      act(() => requestAim(":all", { kind: "projects", repos: ["web"] }, { comeBack: true }));
      expect(viewNow()).not.toEqual(start);
      expect(middleOf("w").x).toBeGreaterThan(300);
      expect(middleOf("w").x).toBeLessThan(700);
      act(() => returnFromAim(":all"));
      expect(viewNow()).toEqual(start);
      expect(localStorage.getItem("agent-control:canvas::all")).toBe(before);
      localStorage.removeItem("agent-control:canvas::all");
    });

    describe("the 포커스 button on a card", () => {
      const ALL = "agent-control:canvas::all";
      afterEach(() => localStorage.removeItem(ALL));
      const renderAll = () => {
        const agents = [finished("a", 10), finished("w", 20, { repo: "web", worktreeId: "/p/web", worktreeName: "web" })];
        render(
          <QueryClientProvider client={new QueryClient()}>
            <ProjectCanvas
              scope={{ kind: "all" }}
              worktrees={[worktree("/p/shop-a"), { ...worktree("/p/web", true), repo: "web" }]}
              repos={["shop", "web"]}
              agents={agents}
              everyAgent={agents}
              onOpenElsewhere={() => {}}
              modeOf={() => "personal"}
              now={0}
              header={null}
              renderCard={() => null}
              onAction={vi.fn(async () => {})}
              onOpenWorktree={() => {}}
              renderPanel={activeContent}
            />
          </QueryClientProvider>,
        );
      };
      const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
      const esc = (target: Element | Window = window) => fireEvent.keyDown(target, { key: "Escape" });
      const drawn = () => [...document.querySelectorAll("[data-node], [data-project], rect[data-cluster], [data-drag]")].map((box) => ["data-node", "data-project", "data-id"].map((name) => box.getAttribute(name)).join("|"));

      it.each(["web 프로젝트 포커스", "web 워크트리 포커스", "w 일 세션 포커스"])("%s moves only the view: every other frame stays, nothing joins the focus list, and Esc comes back", (name) => {
        renderAll();
        const start = viewNow();
        const boxes = drawn();
        const saved = localStorage.getItem(ALL);
        press(name);
        expect(viewNow()).not.toEqual(start);
        expect(middleOf("w").x).toBeGreaterThan(300);
        expect(middleOf("w").x).toBeLessThan(700);
        expect(drawn()).toEqual(boxes);
        expect(boxes.some((box) => box.includes("shop"))).toBe(true);
        expect(localStorage.getItem("agent-control:overview-focus")).toBeNull();
        expect(localStorage.getItem("agent-control:overview-focus-worktrees")).toBeNull();
        expect(localStorage.getItem(ALL)).toBe(saved);
        expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("true");
        esc();
        expect(viewNow()).toEqual(start);
        expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("false");
      });

      it("comes back when the same button is pressed again", () => {
        renderAll();
        const start = viewNow();
        press("web 프로젝트 포커스");
        press("web 프로젝트 포커스");
        expect(viewNow()).toEqual(start);
      });

      it("comes back to where the first of several jumps left from", () => {
        renderAll();
        const start = viewNow();
        fireEvent.click(jump());
        act(() => requestAim(":all", { kind: "projects", repos: ["web"] }, { comeBack: true }));
        press("shop 프로젝트 포커스");
        press("a 일 세션 포커스");
        esc();
        expect(viewNow()).toEqual(start);
      });

      it("takes the place a person moved the view to as the new start", () => {
        renderAll();
        press("web 프로젝트 포커스");
        fireEvent.click(screen.getByRole("button", { name: "축소" }));
        const mine = viewNow();
        esc();
        expect(viewNow()).toEqual(mine);
        press("shop 프로젝트 포커스");
        expect(viewNow()).not.toEqual(mine);
        esc();
        expect(viewNow()).toEqual(mine);
        press("web 프로젝트 포커스");
        fireEvent.wheel(document.querySelector('[data-project="web"]')!, { deltaX: 40, deltaY: 0 });
        const scrolled = viewNow();
        esc();
        expect(viewNow()).toEqual(scrolled);
      });

      it("has no way back after 자동 정리 moved the boxes", () => {
        renderAll();
        press("web 프로젝트 포커스");
        fireEvent.keyDown(window, { key: "l" });
        const tidied = viewNow();
        expect(useCanvasAimStore.getState().returnTo).toBeNull();
        esc();
        expect(viewNow()).toEqual(tidied);
      });

      describe("with 정리하기 from the right-click menu", () => {
        const item = (label: string) => screen.queryAllByRole("menuitem").find((entry) => entry.textContent?.includes(label));
        const tidy = (target: string, label: string) => {
          fireEvent.contextMenu(document.querySelector(target)!, { clientX: 500, clientY: 300 });
          if (!item(label)) fireEvent.click(item("정리")!);
          fireEvent.click(item(label)!);
        };
        const units: Array<[string, string]> = [["svg", "캔버스 정리하기"], ['[data-project="web"]', "프로젝트 정리하기"], ['[data-node="w"]', "워크트리 정리하기"]];

        it.each(units)("stays where %s · %s left the view on Esc, and the next 포커스 comes back there", (target, label) => {
          renderAll();
          press("축소");
          const start = viewNow();
          press("web 프로젝트 포커스");
          tidy(target, label);
          const tidied = viewNow();
          expect(tidied).not.toEqual(start);
          esc();
          expect(viewNow()).toEqual(tidied);
          press("shop 프로젝트 포커스");
          expect(viewNow()).not.toEqual(tidied);
          esc();
          expect(viewNow()).toEqual(tidied);
        });

        it.each(units)("keeps the project in focus where it was on screen when %s · %s is pressed right after", (target, label) => {
          renderAll();
          press("web 프로젝트 포커스");
          const there = middleOf("w");
          tidy(target, label);
          expect(middleOf("w").x).toBeCloseTo(there.x, 0);
          expect(middleOf("w").y).toBeCloseTo(there.y, 0);
        });
      });

      it("lets the first Esc only drop a picked memo", async () => {
        const memo = { kind: "note", id: "n1", x: 0, y: 0, w: 200, h: 160, color: "yellow", text: "할 일" };
        vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, items: [memo] }))));
        renderAll();
        const drawnMemo = await waitFor(() => {
          const found = document.querySelector('[data-sketch="n1"]');
          expect(found).not.toBeNull();
          return found!;
        });
        const start = viewNow();
        press("web 프로젝트 포커스");
        const there = viewNow();
        fireEvent.pointerDown(drawnMemo, { button: 0, clientX: 10, clientY: 10 });
        fireEvent.pointerUp(drawnMemo, { button: 0, clientX: 10, clientY: 10 });
        expect(document.querySelector("[data-sketch-picked]")).not.toBeNull();
        esc();
        expect(document.querySelector("[data-sketch-picked]")).toBeNull();
        expect(viewNow()).toEqual(there);
        esc();
        expect(viewNow()).toEqual(start);
        vi.unstubAllGlobals();
      });

      it("lets Esc close an open menu first, and leaves Esc typed in a field alone", () => {
        renderAll();
        const start = viewNow();
        press("web 프로젝트 포커스");
        const there = viewNow();
        fireEvent.contextMenu(document.querySelector('[data-node="w"]')!);
        expect(screen.getAllByRole("menu").length).toBeGreaterThan(0);
        esc();
        expect(screen.queryByRole("menu")).toBeNull();
        expect(viewNow()).toEqual(there);
        const field = document.body.appendChild(document.createElement("input"));
        esc(field);
        field.remove();
        expect(viewNow()).toEqual(there);
        fireEvent.click(screen.getByRole("button", { name: "시아" }));
        esc();
        expect(screen.getByRole("button", { name: "시아" }).getAttribute("aria-expanded")).toBe("false");
        expect(viewNow()).toEqual(there);
        esc();
        expect(viewNow()).toEqual(start);
      });

      it("keeps the project's button its full size on screen however far out the canvas is, and outside the measured header", () => {
        renderAll();
        const button = screen.getByRole("button", { name: "web 프로젝트 포커스" });
        const scaleOf = () => Number(/scale\((\S+)\)/.exec(button.closest("g[transform]")?.getAttribute("transform") ?? "")?.[1]);
        for (let step = 0; step < 12; step += 1) fireEvent.click(screen.getByRole("button", { name: "축소" }));
        expect(viewNow().zoom).toBe(0.25);
        expect(scaleOf() * viewNow().zoom).toBeCloseTo(1);
        expect(button.closest("[data-drag]")).toBeNull();
      });
    });

    it("asks for what hides a session outside this canvas's filter to be cleared", () => {
      const onShowHidden = vi.fn();
      const hidden = finished("w", 20, { repo: "web", worktreeId: "/p/web" });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ProjectCanvas
            scope={{ kind: "all" }}
            worktrees={[worktree("/p/shop-a")]}
            agents={[]}
            everyAgent={[hidden]}
            onShowHidden={onShowHidden}
            onOpenElsewhere={() => {}}
            modeOf={() => "personal"}
            now={0}
            header={null}
            renderCard={() => null}
            onAction={vi.fn(async () => {})}
            onOpenWorktree={() => {}}
            renderPanel={activeContent}
          />
        </QueryClientProvider>,
      );
      fireEvent.click(jump());
      expect(onShowHidden).toHaveBeenCalledWith(hidden);
    });
  });

  it("opens without a conductor and shows every worktree frame", () => {
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" })]);
    expect(screen.getByText("결제 API")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "워크트리 열기" })).toHaveLength(2);
    expect(screen.getByText("상자를 누르면 여기서 답할 수 있어요.")).toBeTruthy();
  });

  it("draws the conductor on top with its lines, and answers a clicked box in the side panel", () => {
    renderCanvas([
      agentCard({ id: "c", worktreeId: "/p/shop", title: "코디네이터", orchestration: { conductor, parentId: null, links: [link("delegate", "c", "w")] } }),
      agentCard({ id: "w", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "일꾼", orchestration: { conductor: null, parentId: "c", links: [link("report", "w", "c")] } }),
    ]);
    expect(screen.getByText(/시아 · 프로젝트/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "맡김" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "보고" })).toBeTruthy();

    const box = screen.getByText("일꾼");
    fireEvent.pointerDown(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    expect(screen.getByTestId("card").textContent).toBe("일꾼");
  });

  it("names the sessions a conductor conducts in its box, and leaves the box quiet when it conducts none", () => {
    renderCanvas([
      agentCard({ id: "c", worktreeId: "/p/shop", title: "코디네이터", orchestration: { conductor, parentId: null, links: [link("delegate", "c", "w")] } }),
      agentCard({ id: "idle", worktreeId: "/p/shop", title: "빈 코디", orchestration: { conductor, parentId: null, links: [] } }),
      agentCard({ id: "w", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "테스트 고치기", parentId: "c", orchestration: { conductor: null, parentId: "c", links: [link("report", "w", "c")] } }),
    ]);
    const lead = document.querySelector('[data-node="c"]')!;
    expect(lead.textContent).toContain("테스트 고치기");
    expect(lead.textContent).not.toContain("shop-a");
    expect(document.querySelector('[data-node="idle"]')!.textContent).not.toContain("맡긴 세션");
  });

  it("stacks each clicked session as its own panel tab and switches between them", () => {
    renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "에이전트" }),
      agentCard({ id: "t", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "터미널" }),
    ]);
    const click = (id: string) => {
      const box = document.querySelector(`[data-node="${id}"]`)!;
      fireEvent.pointerDown(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      fireEvent.pointerUp(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    };
    click("a");
    click("t");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["에이전트", "터미널"]);
    expect(screen.getByTestId("card").textContent).toBe("터미널");
    fireEvent.click(screen.getByRole("tab", { name: "에이전트" }));
    expect(screen.getByTestId("card").textContent).toBe("에이전트");
    expect(JSON.parse(localStorage.getItem("agent-control:panel-tabs:shop")!)).toEqual(["a", "t"]);
  });

  it("opens a session tab dragged out of the panel in its own window and drops the tab", () => {
    renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "에이전트" }),
      agentCard({ id: "t", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "터미널" }),
    ]);
    for (const id of ["a", "t"]) {
      const box = document.querySelector(`[data-node="${id}"]`)!;
      fireEvent.pointerDown(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      fireEvent.pointerUp(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    }
    fireEvent.click(screen.getByRole("button", { name: "터미널 떼기" }));
    expect(vi.mocked(openWindow)).toHaveBeenCalledWith("/session?id=t", expect.anything(), expect.stringMatching(/^session-window:/), { left: 900, top: 40 });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["에이전트"]);
  });

  it("takes a session tab dropped on the panel from another window", () => {
    renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "에이전트" }),
      agentCard({ id: "t", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "터미널" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "터미널 받기" }));
    expect(screen.getByRole("tab", { name: "터미널" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("card").textContent).toBe("터미널");
  });

  it("opens a session another window sent to the main window as a panel tab", () => {
    renderCanvas([agentCard({ id: "t", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "터미널" })]);
    act(() => requestDock("t"));
    expect(screen.getByRole("tab", { name: "터미널" }).getAttribute("aria-selected")).toBe("true");
    expect(useSessionDockStore.getState().pending).toBeNull();
  });

  it("drops a session tab that moved into another window", () => {
    renderCanvas([agentCard({ id: "t", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "터미널" })]);
    const box = document.querySelector('[data-node="t"]')!;
    fireEvent.pointerDown(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole("button", { name: "터미널 옮겨 감" }));
    expect(screen.queryByRole("tab", { name: "터미널" })).toBeNull();
  });

  it("marks a worktree frame as picked when its header or its empty inside is clicked, and nothing more", () => {
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" })]);
    const click = (target: Element) => {
      fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
      fireEvent.pointerUp(target, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    };
    const picked = () => [...document.querySelectorAll("[data-picked]")].map((mark) => mark.getAttribute("data-picked"));
    click(document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-a"]')!);
    expect(picked()).toEqual(["wt:/p/shop-a"]);
    click(document.querySelector('[data-node="s1"]')!);
    expect(picked()).toEqual([]);
    click(document.querySelector('[data-cluster="wt:/p/shop-a"]')!);
    expect(picked()).toEqual(["wt:/p/shop-a"]);
  });

  it("moves a worktree frame dropped on another to the nearest clear spot and saves it there", () => {
    renderCanvas([
      agentCard({ id: "s0", worktreeId: "/p/shop", worktreeName: "shop", title: "메인" }),
      agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" }),
    ]);
    const spot = (id: string) => {
      const box = document.querySelector(`[data-node="${id}"]`)!;
      return { x: Number(box.getAttribute("x")), y: Number(box.getAttribute("y")) };
    };
    const before = spot("s1");
    const header = document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-a"]')!;
    const dx = spot("s0").x + 40 - before.x;
    fireEvent.pointerDown(header, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(header, { button: 0, pointerId: 1, clientX: dx, clientY: 0 });
    fireEvent.pointerUp(header, { button: 0, pointerId: 1, clientX: dx, clientY: 0 });
    // One session each: a frame is its box plus the frame padding, so frames clear means boxes at least a padding apart.
    const frame = (id: string) => ({ ...spot(id), w: 264 + 40, h: 112 + 60 });
    const a = frame("s0");
    const b = frame("s1");
    expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    expect(spot("s1")).not.toEqual({ x: before.x + dx, y: before.y });
    expect(JSON.parse(localStorage.getItem("agent-control:canvas:shop")!).positions.s1).toEqual(spot("s1"));
    localStorage.removeItem("agent-control:canvas:shop");
  });

  it("carries a 시아 put down inside a worktree frame along when the frame is dragged", async () => {
    localStorage.setItem("agent-control:canvas:shop", JSON.stringify({ positions: { s1: { x: 1800, y: 1400 }, c: { x: 1850, y: 1380 } }, viewport: { x: 0, y: 0, zoom: 1 } }));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).startsWith("/api/sketches") ? new Response(JSON.stringify({ ok: true, items: [] })) : new Response(JSON.stringify({ ok: false, error: "none" }), { status: 500 }),
    );
    renderCanvas([
      agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" }),
      agentCard({ id: "c", worktreeId: "/p/shop", title: "코디네이터", orchestration: { conductor, parentId: null, links: [] } }),
    ]);
    const spot = (id: string) => {
      const box = document.querySelector(`[data-node="${id}"]`)!;
      return { x: Number(box.getAttribute("x")), y: Number(box.getAttribute("y")) };
    };
    const offset = () => ({ x: spot("c").x - spot("s1").x, y: spot("c").y - spot("s1").y });
    const before = offset();
    const header = document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-a"]')!;
    fireEvent.pointerDown(header, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(header, { button: 0, pointerId: 1, clientX: 600, clientY: 300 });
    fireEvent.pointerUp(header, { button: 0, pointerId: 1, clientX: 600, clientY: 300 });
    expect(spot("s1")).not.toEqual({ x: 1800, y: 1400 });
    expect(offset()).toEqual(before);
    await act(async () => {});
    fetchMock.mockRestore();
    localStorage.removeItem("agent-control:canvas:shop");
  });

  it("carries a shape drawn inside a worktree frame along when 캔버스 정리하기 moves the frame", async () => {
    localStorage.setItem("agent-control:canvas:shop", JSON.stringify({ positions: { s1: { x: 1800, y: 1400 } }, viewport: { x: 0, y: 0, zoom: 1 } }));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).startsWith("/api/sketches") ? new Response(JSON.stringify({ ok: true, items: [] })) : new Response(JSON.stringify({ ok: false, error: "none" }), { status: 500 }),
    );
    renderCanvas([
      agentCard({ id: "s0", worktreeId: "/p/shop", worktreeName: "shop", title: "메인" }),
      agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" }),
    ]);
    await act(async () => {});
    const spot = (id: string) => {
      const box = document.querySelector(`[data-node="${id}"]`)!;
      return { x: Number(box.getAttribute("x")), y: Number(box.getAttribute("y")) };
    };
    fireEvent.keyDown(window, { key: "b", code: "KeyB" });
    const surface = document.querySelector("[data-sketch-capture]")!;
    const at = { x: 1800 + 20, y: 1400 + 60 };
    fireEvent.pointerDown(surface, { button: 0, pointerId: 3, clientX: at.x, clientY: at.y });
    fireEvent.pointerMove(surface, { button: 0, pointerId: 3, clientX: at.x + 60, clientY: at.y + 40 });
    fireEvent.pointerUp(surface, { button: 0, pointerId: 3, clientX: at.x + 60, clientY: at.y + 40 });
    const shape = () => {
      const rect = document.querySelector("[data-sketch] rect")!;
      return { x: Number(rect.getAttribute("x")), y: Number(rect.getAttribute("y")) };
    };
    const offset = () => ({ x: shape().x - spot("s1").x, y: shape().y - spot("s1").y });
    const before = offset();
    fireEvent.keyDown(window, { key: "l" });
    expect(spot("s1")).not.toEqual({ x: 1800, y: 1400 });
    expect(offset()).toEqual(before);
    fetchMock.mockRestore();
    localStorage.removeItem("agent-control:canvas:shop");
  });

  describe("sections, one tree", () => {
    const sketchesFetch = () =>
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
        String(input).startsWith("/api/sketches") ? new Response(JSON.stringify({ ok: true, items: [] })) : new Response(JSON.stringify({ ok: false, error: "none" }), { status: 500 }),
      );
    const start = async () => {
      localStorage.setItem("agent-control:canvas:shop", JSON.stringify({ positions: { s1: { x: 1800, y: 1400 }, s0: { x: 1800, y: 2400 } }, viewport: { x: 0, y: 0, zoom: 1 } }));
      const fetchMock = sketchesFetch();
      renderCanvas([
        agentCard({ id: "s0", worktreeId: "/p/shop", worktreeName: "shop", title: "메인" }),
        agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" }),
      ]);
      await act(async () => {});
      return () => {
        fetchMock.mockRestore();
        localStorage.removeItem("agent-control:canvas:shop");
      };
    };
    /** Where a canvas point is on screen, through the canvas's pan and zoom. */
    const client = (point: { x: number; y: number }) => {
      const view = document.querySelector("g[transform^='translate']")!.getAttribute("transform")!;
      const [x, y, zoom] = (view.match(/-?[\d.]+/g) ?? []).map(Number);
      return { clientX: point.x * (zoom ?? 1) + (x ?? 0), clientY: point.y * (zoom ?? 1) + (y ?? 0) };
    };
    /** Draws with a sketch tool by its key, from one canvas point to another. */
    const draw = (key: string, code: string, from: { x: number; y: number }, to: { x: number; y: number }) => {
      fireEvent.keyDown(window, { key, code });
      const surface = document.querySelector("[data-sketch-capture]")!;
      fireEvent.pointerDown(surface, { button: 0, pointerId: 7, ...client(from) });
      fireEvent.pointerMove(surface, { button: 0, pointerId: 7, ...client(to) });
      fireEvent.pointerUp(surface, { button: 0, pointerId: 7, ...client(to) });
    };
    const rectOf = (selector: string) => {
      const box = document.querySelector(selector)!;
      return { x: Number(box.getAttribute("x")), y: Number(box.getAttribute("y")), w: Number(box.getAttribute("width")), h: Number(box.getAttribute("height")) };
    };
    const spot = (id: string) => rectOf(`[data-node="${id}"]`);
    const frameOf = () => rectOf('[data-cluster="wt:/p/shop-a"] > rect');
    const sectionRect = () => rectOf("[data-sketch-kind='section'] rect");
    const sectionGroup = () => document.querySelector("[data-sketch-kind='section']")!;
    const holds = (outer: { x: number; y: number; w: number; h: number }, inner: { x: number; y: number; w: number; h: number }) =>
      inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
    const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

    it("puts a section started inside a worktree in it, over its frame and under its sessions, and the worktree grows to hold it and shrinks back", async () => {
      const done = await start();
      draw("f", "KeyF", { x: 1900, y: 1460 }, { x: 2500, y: 2100 });
      expect(holds(frameOf(), sectionRect())).toBe(true);
      const frame = document.querySelector('[data-cluster="wt:/p/shop-a"]')!;
      expect(frame.compareDocumentPosition(sectionGroup()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(sectionGroup().compareDocumentPosition(document.querySelector('[data-node="s1"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const wide = frameOf();
      const section = sectionRect();
      const corner = document.querySelector('[aria-label="크기 조절"]')!;
      const end = { x: section.x + section.w, y: section.y + section.h };
      fireEvent.pointerDown(corner, { button: 0, pointerId: 6, ...client(end) });
      fireEvent.pointerMove(corner, { button: 0, pointerId: 6, ...client({ x: end.x - 500, y: end.y - 550 }) });
      fireEvent.pointerUp(corner, { button: 0, pointerId: 6, ...client({ x: end.x - 500, y: end.y - 550 }) });
      expect(sectionRect()).toMatchObject({ w: section.w - 500, h: section.h - 550 });
      expect(frameOf().w).toBeLessThan(wide.w);
      expect(frameOf().h).toBeLessThan(wide.h);
      done();
    });

    it("shows a section being drawn over the worktree it is drawn in, as it is drawn", async () => {
      const done = await start();
      fireEvent.keyDown(window, { key: "f", code: "KeyF" });
      const surface = document.querySelector("[data-sketch-capture]")!;
      fireEvent.pointerDown(surface, { button: 0, pointerId: 7, ...client({ x: 1900, y: 1460 }) });
      fireEvent.pointerMove(surface, { button: 0, pointerId: 7, ...client({ x: 2000, y: 1500 }) });
      const frame = document.querySelector('[data-cluster="wt:/p/shop-a"]')!;
      expect(frame.compareDocumentPosition(sectionGroup()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.pointerUp(surface, { button: 0, pointerId: 7, ...client({ x: 2000, y: 1500 }) });
      done();
    });

    it("lets a section started in a worktree grow out past its project without the canvas freezing, the worktree and the project wrapping it all the way", async () => {
      localStorage.setItem("agent-control:canvas::all", JSON.stringify({ positions: {}, viewport: { x: 0, y: 0, zoom: 1 } }));
      const fetchMock = sketchesFetch();
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" }), agentCard({ id: "w", repo: "web", worktreeId: "/p/web", title: "웹 일" })];
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ProjectCanvas scope={{ kind: "all" }} worktrees={[worktree("/p/shop", true), worktree("/p/shop-a"), { ...worktree("/p/web", true), repo: "web", projectPath: "/p/web" }]} agents={agents} everyAgent={agents} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
        </QueryClientProvider>,
      );
      await act(async () => {});
      const project = () => rectOf('[data-project="shop"]');
      const wt = rectOf('[data-cluster="wt:/p/shop-a"] > rect');
      draw("f", "KeyF", { x: wt.x + 30, y: wt.y + 60 }, { x: wt.x + 80, y: wt.y + 100 });
      const section = sectionRect();
      const corner = document.querySelector('[aria-label="크기 조절"]')!;
      const end = { x: section.x + section.w, y: section.y + section.h };
      const around = project();
      const target = { x: around.x + around.w + 200, y: around.y + around.h + 200 };
      fireEvent.pointerDown(corner, { button: 0, pointerId: 6, ...client(end) });
      for (let step = 1; step <= 8; step += 1)
        fireEvent.pointerMove(corner, { button: 0, pointerId: 6, ...client({ x: end.x + ((target.x - end.x) * step) / 8, y: end.y + ((target.y - end.y) * step) / 8 }) });
      fireEvent.pointerUp(corner, { button: 0, pointerId: 6, ...client(target) });
      await act(async () => {});
      expect(errors.mock.calls.filter((call) => String(call[0]).includes("Maximum update depth"))).toEqual([]);
      expect(holds(rectOf('[data-cluster="wt:/p/shop-a"] > rect'), sectionRect())).toBe(true);
      expect(holds(project(), rectOf('[data-cluster="wt:/p/shop-a"] > rect'))).toBe(true);
      errors.mockRestore();
      fetchMock.mockRestore();
      localStorage.removeItem("agent-control:canvas::all");
    });

    it("makes a section put down around a whole worktree hold it: drawn under it, carrying it and its sessions when dragged", async () => {
      const done = await start();
      draw("f", "KeyF", { x: 1680, y: 1230 }, { x: 2200, y: 1650 });
      expect(holds(sectionRect(), frameOf())).toBe(true);
      const frame = document.querySelector('[data-cluster="wt:/p/shop-a"]')!;
      expect(sectionGroup().compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const before = { s1: spot("s1"), s0: spot("s0"), section: sectionRect() };
      const grip = sectionGroup();
      const from = { x: before.section.x + 10, y: before.section.y + 10 };
      const to = { x: before.section.x - 990, y: before.section.y - 990 };
      fireEvent.pointerDown(grip, { button: 0, pointerId: 4, ...client(from) });
      fireEvent.pointerMove(grip, { button: 0, pointerId: 4, ...client(to) });
      fireEvent.pointerUp(grip, { button: 0, pointerId: 4, ...client(to) });
      expect(spot("s1")).toMatchObject({ x: before.s1.x - 1000, y: before.s1.y - 1000 });
      expect(sectionRect()).toMatchObject({ x: before.section.x - 1000, y: before.section.y - 1000 });
      expect(spot("s0")).toEqual(before.s0);
      done();
    });

    it("keeps a section holding a worktree, and what is drawn in it, together through 캔버스 정리하기, with other worktrees kept out", async () => {
      const done = await start();
      draw("f", "KeyF", { x: 1680, y: 1230 }, { x: 2200, y: 1650 });
      draw("b", "KeyB", { x: 1700, y: 1250 }, { x: 1740, y: 1280 });
      const shape = () => rectOf("[data-sketch-kind='rect'] rect");
      const offsets = () => {
        const s1 = spot("s1");
        return { section: { x: sectionRect().x - s1.x, y: sectionRect().y - s1.y }, shape: { x: shape().x - s1.x, y: shape().y - s1.y } };
      };
      const before = offsets();
      fireEvent.keyDown(window, { key: "l" });
      expect(offsets()).toEqual(before);
      expect(overlaps(sectionRect(), spot("s0"))).toBe(false);
      done();
    });

    it("lets a worktree dragged out of the section holding it go, the section staying where it was", async () => {
      const done = await start();
      draw("f", "KeyF", { x: 1680, y: 1230 }, { x: 2200, y: 1650 });
      const section = sectionRect();
      const header = document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-a"]')!;
      fireEvent.pointerDown(header, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(header, { button: 0, pointerId: 1, clientX: 900, clientY: 0 });
      expect(sectionRect()).toEqual(section);
      fireEvent.pointerUp(header, { button: 0, pointerId: 1, clientX: 900, clientY: 0 });
      expect(sectionRect()).toEqual(section);
      expect(holds(section, frameOf())).toBe(false);
      fireEvent.keyDown(window, { key: "l" });
      expect(sectionRect()).toEqual(section);
      done();
    });
  });

  it("draws a section behind the worktree frames and session boxes, as their background", async () => {
    const items = [{ kind: "section", id: "sec", x: -2000, y: -2000, w: 6000, h: 6000, color: "gray", title: "섹션" }];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).startsWith("/api/sketches") ? new Response(JSON.stringify({ ok: true, items })) : new Response(JSON.stringify({ ok: false, error: "none" }), { status: 500 }),
    );
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" })]);
    await waitFor(() => expect(document.querySelector('[data-sketch="sec"]')).not.toBeNull());
    const section = document.querySelector('[data-sketch="sec"]')!;
    for (const later of [document.querySelector('[data-cluster="wt:/p/shop-a"]')!, document.querySelector('[data-node="s1"]')!]) {
      expect(section.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    fetchMock.mockRestore();
  });

  it("keeps every box where it was drawn when a conductor opens, closes, or the canvas opens again", () => {
    const s0 = agentCard({ id: "s0", worktreeId: "/p/shop", worktreeName: "shop", title: "메인" });
    const s1 = agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" });
    const c = agentCard({ id: "c", worktreeId: "/p/shop", title: "코디네이터", orchestration: { conductor, parentId: null, links: [] } });
    const spot = (id: string) => {
      const box = document.querySelector(`[data-node="${id}"]`)!;
      return { x: Number(box.getAttribute("x")), y: Number(box.getAttribute("y")) };
    };
    renderCanvas([s0, s1]);
    const first = { s0: spot("s0"), s1: spot("s1") };
    expect(JSON.parse(localStorage.getItem("agent-control:canvas:shop")!).positions).toMatchObject(first);

    cleanup();
    renderCanvas([c, s0, s1]);
    expect({ s0: spot("s0"), s1: spot("s1") }).toEqual(first);
    const conductorBox = { ...spot("c"), w: 264, h: 112 };
    for (const id of ["s0", "s1"] as const) {
      const box = { ...first[id], w: 264, h: 112 };
      expect(conductorBox.x < box.x + box.w && box.x < conductorBox.x + conductorBox.w && conductorBox.y < box.y + box.h && box.y < conductorBox.y + conductorBox.h).toBe(false);
    }

    cleanup();
    renderCanvas([s0, s1]);
    expect({ s0: spot("s0"), s1: spot("s1") }).toEqual(first);
    localStorage.removeItem("agent-control:canvas:shop");
  });

  it("resizes a session box from its corner and keeps the size", () => {
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" })]);
    const corner = document.querySelector('[data-resize="s1"]')!;
    fireEvent.pointerDown(corner, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(corner, { button: 0, pointerId: 1, clientX: 120, clientY: 90 });
    fireEvent.pointerUp(corner, { button: 0, pointerId: 1, clientX: 120, clientY: 90 });
    const box = document.querySelector('[data-node="s1"]')!;
    expect(box.getAttribute("width")).toBe("384");
    expect(box.getAttribute("height")).toBe("202");
    expect(JSON.parse(localStorage.getItem("agent-control:canvas:shop")!).sizes.s1).toEqual({ w: 384, h: 202 });
    localStorage.removeItem("agent-control:canvas:shop");
  });

  it("draws every project as a frame on the all-projects canvas", () => {
    const onOpenProject = vi.fn();
    const client = new QueryClient();
    const agents = [
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" }),
      agentCard({ id: "b", repo: "web", worktreeId: "/p/web", title: "웹 일" }),
    ];
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas
          scope={{ kind: "all" }}
          worktrees={[worktree("/p/shop-a"), { ...worktree("/p/web", true), repo: "web" }]}
          agents={agents}
          everyAgent={agents}
          onOpenElsewhere={() => {}}
          onOpenProject={onOpenProject}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={vi.fn(async () => {})}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    expect(document.querySelectorAll('[data-drag="project"]')).toHaveLength(2);
    expect(screen.getByText("쇼핑 일")).toBeTruthy();
    expect(screen.getByText("웹 일")).toBeTruthy();
    fireEvent.click(screen.getAllByTitle(/프로젝트 캔버스 열기/)[1]!);
    expect(onOpenProject).toHaveBeenCalledWith("web");
  });

  it("resizes a project frame from its corner and keeps the size", () => {
    const client = new QueryClient();
    const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" })];
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "all" }} worktrees={[worktree("/p/shop-a")]} agents={agents} everyAgent={agents} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    const frame = document.querySelector('[data-project="shop"]')!;
    const before = { w: Number(frame.getAttribute("width")), h: Number(frame.getAttribute("height")) };
    const corner = document.querySelector('[data-resize="project:shop"]')!;
    fireEvent.pointerDown(corner, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(corner, { button: 0, pointerId: 1, clientX: 200, clientY: 150 });
    fireEvent.pointerUp(corner, { button: 0, pointerId: 1, clientX: 200, clientY: 150 });
    const after = document.querySelector('[data-project="shop"]')!;
    expect({ w: Number(after.getAttribute("width")), h: Number(after.getAttribute("height")) }).toEqual({ w: before.w + 200, h: before.h + 150 });
    expect(JSON.parse(localStorage.getItem("agent-control:canvas::all")!).sizes["project:shop"]).toEqual({ w: before.w + 200, h: before.h + 150 });
    localStorage.clear();
  });

  it("starts a default session from 새 세션 in the right-clicked worktree", () => {
    const onAction = vi.fn(async () => {});
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "project", repo: "shop" }} worktrees={[worktree("/p/shop", true), worktree("/p/shop-a")]} agents={[]} everyAgent={[]} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={onAction} onOpenWorktree={() => {}} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    fireEvent.contextMenu(screen.getAllByText("열린 세션이 없어요")[1]!, { clientX: 20, clientY: 20 });
    fireEvent.mouseEnter(screen.getByText("만들기").closest("div")!);
    fireEvent.click(screen.getByRole("menuitem", { name: /^새 세션/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "새 세션" })).getByRole("button", { name: /^기본 세션/ }));
    expect(onAction).toHaveBeenCalledWith({ type: "launch-agent", worktreePath: "/p/shop-a", prompt: "" });
    expect(screen.queryByRole("dialog", { name: "새 세션" })).toBeNull();
  });

  it("opens a sia for every project from 새 세션 on the empty canvas", () => {
    const client = new QueryClient();
    const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" }), agentCard({ id: "b", repo: "web", worktreeId: "/p/web", title: "웹 일" })];
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "all" }} worktrees={[worktree("/p/shop-a"), { ...worktree("/p/web", true), repo: "web" }]} agents={agents} everyAgent={agents} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    fireEvent.contextMenu(document.querySelector("svg")!, { clientX: 900, clientY: 900 });
    fireEvent.mouseEnter(screen.getByText("만들기").closest("div")!);
    fireEvent.click(screen.getByRole("menuitem", { name: /^새 세션/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "새 세션" })).getByRole("button", { name: /^시아/ }));
    expect(screen.getByRole("textbox", { name: "맡길 일" })).toBeTruthy();
    expect(screen.queryByText(/에서$/)).toBeNull();
    localStorage.clear();
  });

  describe("keeping frames where they are when something new appears", () => {
    const web = (path: string, isMain = false): WorktreeSummary => ({ ...worktree(path, isMain), repo: "web", projectPath: "/p/web" });
    const frameRects = () =>
      Object.fromEntries([
        ...[...document.querySelectorAll("[data-project]")].map((rect) => [`project:${rect.getAttribute("data-project")}`, ["x", "y", "width", "height"].map((key) => Number(rect.getAttribute(key)))]),
        ...[...document.querySelectorAll("[data-cluster]")].map((group) => [group.getAttribute("data-cluster"), ["x", "y", "width", "height"].map((key) => Number(group.querySelector("rect")!.getAttribute(key)))]),
      ]);
    const overlaps = (a: number[], b: number[]) => a[0]! < b[0]! + b[2]! && b[0]! < a[0]! + a[2]! && a[1]! < b[1]! + b[3]! && b[1]! < a[1]! + a[3]!;
    const draw = (worktrees: WorktreeSummary[], agents: AgentCard[]) => (
      <QueryClientProvider client={new QueryClient()}>
        <ProjectCanvas scope={{ kind: "all" }} worktrees={worktrees} agents={agents} everyAgent={agents} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
      </QueryClientProvider>
    );
    const first = [worktree("/p/shop", true), worktree("/p/shop-a"), web("/p/web", true)];
    const sessions = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" }), agentCard({ id: "w", repo: "web", worktreeId: "/p/web", title: "웹 일" })];

    it("keeps every frame's corner when a worktree or a session is added", () => {
      const view = render(draw(first, sessions));
      const before = frameRects();
      view.rerender(draw([...first, worktree("/p/shop-b")], sessions));
      view.rerender(draw([...first, worktree("/p/shop-b")], [...sessions, agentCard({ id: "a2", worktreeId: "/p/shop-a", title: "쇼핑 일 2" })]));
      const after = frameRects();
      for (const id of ["wt:/p/shop", "wt:/p/shop-a", "project:shop"]) expect([id, after[id]!.slice(0, 2)]).toEqual([id, before[id]!.slice(0, 2)]);
      // web moves only if the grown shop now covers where it was, and then off it.
      expect(overlaps(after["project:shop"]!, after["project:web"]!)).toBe(false);
      if (!overlaps(after["project:shop"]!, before["project:web"]!)) expect(after["project:web"]!.slice(0, 2)).toEqual(before["project:web"]!.slice(0, 2));
      // The new worktree goes under the project's worktrees, lined up with their left edge.
      const shop = ["wt:/p/shop", "wt:/p/shop-a"].map((id) => before[id]!);
      expect(after["wt:/p/shop-b"]![0]).toBe(Math.min(...shop.map((rect) => rect[0]!)));
      expect(after["wt:/p/shop-b"]![1]).toBeGreaterThan(Math.max(...shop.map((rect) => rect[1]! + rect[3]!)));
      localStorage.clear();
    });

    it("moves only the frames a grown frame now overlaps, and no frame overlaps another", () => {
      const view = render(draw(first, sessions));
      const before = frameRects();
      const many = Array.from({ length: 6 }, (_, index) => worktree(`/p/shop-${index + 2}`));
      view.rerender(draw([...first, ...many], sessions));
      const after = frameRects();
      const projects = Object.keys(after).filter((id) => id.startsWith("project:"));
      for (const a of projects) for (const b of projects) if (a < b) expect([a, b, overlaps(after[a]!, after[b]!)]).toEqual([a, b, false]);
      expect(after["project:shop"]!.slice(0, 2)).toEqual(before["project:shop"]!.slice(0, 2));
      localStorage.clear();
    });
  });

  it("picks a project frame from a click anywhere on its empty inside", () => {
    const client = new QueryClient();
    const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" })];
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "all" }} worktrees={[worktree("/p/shop-a")]} agents={agents} everyAgent={agents} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    const inside = document.querySelector('[data-project="shop"]')!;
    fireEvent.pointerDown(inside, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(inside, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
    expect([...document.querySelectorAll("[data-picked]")].map((mark) => mark.getAttribute("data-picked"))).toEqual(["project:shop"]);
    localStorage.clear();
  });

  it("opens the project's menu from its empty inside, with 새 세션 in the project's main worktree", () => {
    const client = new QueryClient();
    const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" })];
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "all" }} worktrees={[worktree("/p/shop", true), worktree("/p/shop-a")]} agents={agents} everyAgent={agents} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    fireEvent.contextMenu(document.querySelector('[data-project="shop"]')!, { clientX: 5, clientY: 5 });
    expect(screen.getByRole("menu", { name: "프로젝트 · shop 메뉴" })).toBeTruthy();
    fireEvent.mouseEnter(screen.getByText("만들기").closest("div")!);
    fireEvent.click(screen.getByRole("menuitem", { name: /^새 세션/ }));
    expect(screen.getByRole("dialog", { name: "새 세션" })).toBeTruthy();
    localStorage.clear();
  });

  it("keeps a worktree frame on the all-projects canvas after its last session and terminal are gone", () => {
    const client = new QueryClient();
    const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" })];
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas
          scope={{ kind: "all" }}
          worktrees={[worktree("/p/shop-a"), worktree("/p/shop-b")]}
          agents={agents}
          everyAgent={agents}
          onOpenElsewhere={() => {}}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={vi.fn(async () => {})}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    expect([...document.querySelectorAll('[data-drag="cluster"]')].map((frame) => frame.getAttribute("data-id"))).toEqual(["wt:/p/shop-a", "wt:/p/shop-b"]);
  });

  it("widens a project frame to its header so the button is not cut off, and keeps it clear of the next frame", () => {
    const observed = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly report: () => void) {}
        observe() {
          observed();
          this.report();
        }
        disconnect() {}
      },
    );
    const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    // Only webview's header reads as wide: its name and summary need 600px, its button 90px.
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.textContent?.startsWith("PROJECTwebview")) return 600;
        return this.textContent === "들어가기 →" ? 90 : 0;
      },
    });
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas
          scope={{ kind: "all" }}
          repos={["webview", "canceler"]}
          worktrees={[]}
          agents={[]}
          everyAgent={[]}
          onOpenElsewhere={() => {}}
          onOpenProject={() => {}}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={vi.fn(async () => {})}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    const frame = (repo: string) => {
      const rect = document.querySelector(`[data-project="${repo}"]`)!;
      return { x: Number(rect.getAttribute("x")), y: Number(rect.getAttribute("y")), w: Number(rect.getAttribute("width")), h: Number(rect.getAttribute("height")) };
    };
    expect(observed).toHaveBeenCalled();
    // Both halves plus the header's side padding (20 each) and the gap between them (10).
    expect(frame("webview").w).toBe(600 + 90 + 50);
    const webview = frame("webview");
    const canceler = frame("canceler");
    const apart = Math.max(canceler.x - (webview.x + webview.w), webview.x - (canceler.x + canceler.w), canceler.y - (webview.y + webview.h), webview.y - (canceler.y + canceler.h));
    expect(apart).toBeGreaterThanOrEqual(72);
    expect(JSON.parse(localStorage.getItem("agent-control:canvas::all")!).headWidths["project:webview"]).toBe(740);
    if (offsetWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", offsetWidth);
    vi.unstubAllGlobals();
    localStorage.removeItem("agent-control:canvas::all");
  });

  it("moves a placed project frame whose header is measured for the first time off its neighbour, and leaves the neighbour where a person put it", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly report: () => void) {}
        // A browser reports after layout, once the saved canvas is read.
        observe() {
          setTimeout(this.report, 0);
        }
        disconnect() {}
      },
    );
    const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.textContent?.startsWith("PROJECTwebview")) return 600;
        return this.textContent === "들어가기 →" ? 90 : 0;
      },
    });
    // Both frames placed side by side before webview's header was ever measured.
    localStorage.setItem("agent-control:canvas::all", JSON.stringify({ positions: { "project:webview": { x: 0, y: 0 }, "project:canceler": { x: 400, y: 0 } } }));
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas
          scope={{ kind: "all" }}
          repos={["webview", "canceler"]}
          worktrees={[]}
          agents={[]}
          everyAgent={[]}
          onOpenElsewhere={() => {}}
          onOpenProject={() => {}}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={vi.fn(async () => {})}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    const frame = (repo: string) => {
      const rect = document.querySelector(`[data-project="${repo}"]`)!;
      return { x: Number(rect.getAttribute("x")), y: Number(rect.getAttribute("y")), w: Number(rect.getAttribute("width")), h: Number(rect.getAttribute("height")) };
    };
    await waitFor(() => expect(frame("webview").w).toBe(740));
    const webview = frame("webview");
    const canceler = frame("canceler");
    expect(canceler).toMatchObject({ x: 400, y: 0 });
    const apart = Math.max(canceler.x - (webview.x + webview.w), webview.x - (canceler.x + canceler.w), canceler.y - (webview.y + webview.h), webview.y - (canceler.y + canceler.h));
    expect(apart).toBeGreaterThanOrEqual(72);
    if (offsetWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", offsetWidth);
    vi.unstubAllGlobals();
    localStorage.removeItem("agent-control:canvas::all");
  });

  it("moves a sia into the project frame she is dropped in, and out of every project when dropped outside, pushing no frame", () => {
    const appScope = { ...conductor, bot: "bx", scope: { kind: "app" as const, root: "/c", paths: [], projects: [] } };
    const agents = [
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" }),
      agentCard({ id: "b", repo: "web", worktreeId: "/p/web", title: "웹 일" }),
      agentCard({ id: "x", repo: "", worktreeId: "/c", title: "시아 엑스", orchestration: { conductor: appScope, parentId: null, links: [] } }),
    ];
    const onMoveSia = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProjectCanvas
          scope={{ kind: "all" }}
          worktrees={[worktree("/p/shop-a"), { ...worktree("/p/web", true), repo: "web" }]}
          agents={agents}
          everyAgent={agents}
          onOpenElsewhere={() => {}}
          onMoveSia={onMoveSia}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={vi.fn(async () => {})}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    const rectOf = (selector: string) => {
      const element = document.querySelector(selector)!;
      return { x: Number(element.getAttribute("x")), y: Number(element.getAttribute("y")), w: Number(element.getAttribute("width")), h: Number(element.getAttribute("height")) };
    };
    const shopBefore = rectOf('[data-project="shop"]');
    const drag = (to: { x: number; y: number }) => {
      const from = rectOf('[data-node="x"]');
      const box = screen.getByText("시아 엑스");
      fireEvent.pointerDown(box, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(box, { button: 0, pointerId: 1, clientX: to.x - from.x, clientY: to.y - from.y });
      fireEvent.pointerUp(box, { button: 0, pointerId: 1, clientX: to.x - from.x, clientY: to.y - from.y });
    };
    const web = rectOf('[data-project="web"]');
    drag({ x: web.x + 20, y: web.y + 60 });
    expect(onMoveSia).toHaveBeenLastCalledWith("bx", "web");
    expect(rectOf('[data-project="shop"]')).toEqual(shopBefore);
    drag({ x: web.x + web.w + 2000, y: web.y + 2000 });
    expect(onMoveSia).toHaveBeenCalledTimes(1);
    localStorage.removeItem("agent-control:canvas::all");
  });

  it("keeps a sia in her project when the worktree frame she sits in is dragged far within the canvas", () => {
    const shopScope = { ...conductor, bot: "bs", scope: { kind: "app" as const, root: "/c", paths: [], projects: [] } };
    const agents = [
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" }),
      agentCard({ id: "b", repo: "web", worktreeId: "/p/web", title: "웹 일" }),
      agentCard({ id: "x", repo: "shop", worktreeId: "/c", title: "시아 쇼핑", orchestration: { conductor: shopScope, parentId: null, links: [] } }),
    ];
    const onMoveSia = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProjectCanvas
          scope={{ kind: "all" }}
          worktrees={[worktree("/p/shop-a"), { ...worktree("/p/web", true), repo: "web" }]}
          agents={agents}
          everyAgent={agents}
          onOpenElsewhere={() => {}}
          onMoveSia={onMoveSia}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={vi.fn(async () => {})}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    const header = document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-a"]')!;
    // Put her down inside her own project first: nothing to change yet.
    const rect = (selector: string) => ["x", "y", "width", "height"].map((key) => Number(document.querySelector(selector)!.getAttribute(key)));
    const [sx, sy] = rect('[data-node="x"]');
    const [px, py, pw, ph] = rect('[data-cluster="wt:/p/shop-a"] > rect');
    const box = screen.getByText("시아 쇼핑");
    const into = { clientX: px! + pw! / 2 - 130 - sx!, clientY: py! + ph! / 2 - 56 - sy! };
    fireEvent.pointerDown(box, { button: 0, pointerId: 2, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(box, { button: 0, pointerId: 2, ...into });
    fireEvent.pointerUp(box, { button: 0, pointerId: 2, ...into });
    fireEvent.pointerDown(header, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(header, { button: 0, pointerId: 1, clientX: 3000, clientY: 3000 });
    fireEvent.pointerUp(header, { button: 0, pointerId: 1, clientX: 3000, clientY: 3000 });
    expect(onMoveSia).not.toHaveBeenCalled();
    localStorage.removeItem("agent-control:canvas::all");
  });

  describe("Delete and Backspace", () => {
    const click = (target: Element) => {
      fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
      fireEvent.pointerUp(target, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
    };

    it("closes the picked session only after the modal is confirmed", () => {
      const onAction = renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API", terminalHandle: "t1" })]);
      click(document.querySelector('[data-node="s1"]')!);
      fireEvent.keyDown(window, { key: "Delete" });
      const dialog = screen.getByRole("dialog", { name: "세션 닫기" });
      expect(onAction).not.toHaveBeenCalledWith(expect.objectContaining({ type: "close-terminals" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));
      expect(onAction).toHaveBeenCalledWith({ type: "close-terminals", terminalHandles: ["t1"] });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("puts the focus on 취소, so a stray Enter deletes nothing, and opens no modal for a key held down or pressed with ⌘ or Ctrl", () => {
      renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API", terminalHandle: "t1" })]);
      click(document.querySelector('[data-node="s1"]')!);
      fireEvent.keyDown(window, { key: "Backspace", metaKey: true });
      fireEvent.keyDown(window, { key: "Backspace", ctrlKey: true });
      fireEvent.keyDown(window, { key: "Delete", repeat: true });
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.keyDown(window, { key: "Delete" });
      expect(document.activeElement).toBe(within(screen.getByRole("dialog", { name: "세션 닫기" })).getByRole("button", { name: "취소" }));
    });

    it("leaves everything as it was when the modal is cancelled", () => {
      const onAction = renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API", terminalHandle: "t1" })]);
      click(document.querySelector('[data-node="s1"]')!);
      fireEvent.keyDown(window, { key: "Backspace" });
      fireEvent.click(within(screen.getByRole("dialog", { name: "세션 닫기" })).getByRole("button", { name: "취소" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(onAction).not.toHaveBeenCalledWith(expect.objectContaining({ type: "close-terminals" }));
    });

    it("removes a picked sia after the modal is confirmed", async () => {
      const onAction = renderCanvas([agentCard({ id: "c", worktreeId: "/p/shop", title: "배포 시아", terminalHandle: "tc", orchestration: { conductor: { ...conductor, bot: "bx" }, parentId: null, links: [] } })]);
      click(document.querySelector('[data-node="c"]')!);
      fireEvent.keyDown(window, { key: "Delete" });
      fireEvent.click(within(screen.getByRole("dialog", { name: "시아 지우기" })).getByRole("button", { name: "지우기" }));
      await waitFor(() => expect(removeBot).toHaveBeenCalledWith("bx"));
      expect(onAction).not.toHaveBeenCalledWith(expect.objectContaining({ type: "close-terminals" }));
    });

    it("opens the worktree delete modal for a picked worktree, which deletes it from disk", () => {
      renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" })]);
      click(document.querySelector('[data-drag="cluster"][data-id="wt:/p/shop-a"]')!);
      fireEvent.keyDown(window, { key: "Delete" });
      expect(useRemoveWorktreeRequest.getState().request?.worktree.path).toBe("/p/shop-a");
      useRemoveWorktreeRequest.setState({ request: null });
    });

    it("takes a picked project off the list after the modal is confirmed, leaving its folder", () => {
      const remove = vi.fn();
      const agents = [agentCard({ id: "a", worktreeId: "/p/shop-a", title: "쇼핑 일" })];
      const projectMenu = { open: vi.fn(), openWindow: vi.fn(), isFocused: () => false, toggleFocus: vi.fn(), isWorktreeFocused: () => false, toggleWorktreeFocus: vi.fn(), modeLabel: () => "개인", toggleMode: vi.fn(), remove };
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ProjectCanvas scope={{ kind: "all" }} worktrees={[worktree("/p/shop-a")]} agents={agents} everyAgent={agents} onOpenElsewhere={() => {}} projectMenu={projectMenu} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
        </QueryClientProvider>,
      );
      click(document.querySelector('[data-project="shop"]')!);
      fireEvent.keyDown(window, { key: "Delete" });
      const dialog = screen.getByRole("dialog", { name: "프로젝트 목록에서 빼기" });
      expect(within(dialog).getByText("shop 프로젝트를 목록에서 뺄까요? 폴더와 워크트리, 세션은 그대로 남아요.")).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "빼기" }));
      expect(remove).toHaveBeenCalledWith("shop");
      localStorage.clear();
    });
  });

  it("opens a folded side panel when a box is double-clicked", () => {
    localStorage.setItem("agent-control:canvas-panel", JSON.stringify(["collapsed"]));
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" })]);
    expect(screen.queryByTestId("card")).toBeNull();
    const box = screen.getByText("결제 API");
    for (let i = 0; i < 2; i += 1) {
      fireEvent.pointerDown(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      fireEvent.pointerUp(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    }
    expect(screen.getByTestId("card").textContent).toBe("결제 API");
    localStorage.removeItem("agent-control:canvas-panel");
  });

  it("opens a sia from 새 세션 on a worktree without leaving the canvas", () => {
    const onOpenWorktree = vi.fn();
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "project", repo: "shop" }} worktrees={[worktree("/p/shop", true), worktree("/p/shop-a")]} agents={[]} everyAgent={[]} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={onOpenWorktree} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    fireEvent.contextMenu(document.querySelectorAll("[data-cluster]")[1]!, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole("menuitem", { name: /^만들기/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^새 세션/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "새 세션" })).getByRole("button", { name: /^시아/ }));
    expect(screen.getByText(/shop-a에서/)).toBeTruthy();
    expect(onOpenWorktree).not.toHaveBeenCalled();
  });

  it("draws a conductor from outside the project on top, and routes to other projects' worktrees both ways", () => {
    const appConductor = { ...conductor, scope: { kind: "app" as const, root: "/data/conductor", paths: [], projects: ["/p/shop", "/p/web"] } };
    const onOpenElsewhere = vi.fn();
    const here = [
      agentCard({ id: "w", worktreeId: "/p/shop-a", title: "일꾼", orchestration: { conductor: null, parentId: "app", links: [link("report", "w", "app")] } }),
      agentCard({ id: "c", worktreeId: "/p/shop", title: "코디네이터", orchestration: { conductor, parentId: null, links: [link("delegate", "c", "x")] } }),
    ];
    const everyAgent = [
      ...here,
      agentCard({ id: "app", repo: "", worktreeId: "/data/conductor", title: "앱 코디", orchestration: { conductor: appConductor, parentId: null, links: [link("delegate", "app", "w")] } }),
      agentCard({ id: "x", repo: "web", worktreeId: "/p/web", title: "웹 일꾼" }),
    ];
    renderCanvas(here, undefined, { everyAgent, onOpenElsewhere });
    expect(screen.getByText("시아 ·")).toBeTruthy();
    expect(screen.getByText("앱 코디")).toBeTruthy();
    expect(screen.queryByText("웹 일꾼")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "일꾼 1" }));
    expect(onOpenElsewhere).toHaveBeenCalledWith("web", "/p/web");
  });

  it("draws sias outside every project with no frame of their own, marked only 시아", () => {
    const siaScope = { ...conductor, scope: { kind: "app" as const, root: "/bots/compose", paths: [], projects: [] }, bot: "compose" };
    const sia = agentCard({ id: "s", repo: "", worktreeId: "/bots/compose", title: "모바일오더", orchestration: { conductor: siaScope, parentId: null, links: [] } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProjectCanvas
          scope={{ kind: "all" }}
          repos={["shop"]}
          worktrees={[]}
          agents={[sia]}
          everyAgent={[sia]}
          onOpenElsewhere={() => {}}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={vi.fn(async () => {})}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText("모바일오더")).toBeTruthy();
    expect(screen.getByText("시아 ·")).toBeTruthy();
    expect(screen.queryByText("프로젝트 밖")).toBeNull();
    expect(document.querySelector('[data-project=""]')).toBeNull();
  });

  it("counts terminals apart from workers on the route to another project's worktree", () => {
    const here = [
      agentCard({ id: "s", worktreeId: "/p/shop", title: "연 세션", orchestration: { conductor: null, parentId: null, links: [link("delegate", "s", "x"), link("delegate", "s", "t")] } }),
    ];
    const elsewhere = [agentCard({ id: "x", repo: "web", worktreeId: "/p/web" }), agentCard({ id: "t", repo: "web", worktreeId: "/p/web", agentType: "shell" })];
    renderCanvas(here, undefined, { everyAgent: [...here, ...elsewhere] });
    expect(screen.getByRole("button", { name: "일꾼 1 · 터미널 1" })).toBeTruthy();
  });

  it("draws a port back to the worktree an outside project conductor runs in", () => {
    const onOpenElsewhere = vi.fn();
    const home = { ...conductor, scope: { ...conductor.scope, root: "/p/back", projects: ["/p/back", "/p/shop"] } };
    const here = [agentCard({ id: "w", worktreeId: "/p/shop-a", title: "일꾼", orchestration: { conductor: null, parentId: "bc", links: [link("report", "w", "bc")] } })];
    const everyAgent = [
      ...here,
      agentCard({ id: "bc", repo: "back", worktreeId: "/p/back", worktreeName: "main", title: "백오피스 코디", orchestration: { conductor: home, parentId: null, links: [link("delegate", "bc", "w")] } }),
    ];
    renderCanvas(here, undefined, { everyAgent, onOpenElsewhere });
    fireEvent.click(document.querySelector("[data-port] button")!);
    expect(onOpenElsewhere).toHaveBeenCalledWith("back", "/p/back");
  });

  it("unlinks a line from the side panel", () => {
    const onAction = renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "앞", orchestration: { conductor: null, parentId: null, links: [link("next", "a", "b")] } }),
      agentCard({ id: "b", worktreeId: "/p/shop-a", title: "뒤" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "끝나면" }));
    fireEvent.click(screen.getByRole("button", { name: "끊기" }));
    expect(onAction).toHaveBeenCalledWith({ type: "unlink-sessions", linkId: "next-a-b" });
  });

  it("lists a worktree's flow pages and session documents and opens the picked one in the panel", () => {
    const doc = "/p/shop-a/docs/shop/pay/03-tasks.html";
    const flowPage = "/p/shop-a/docs/shop/pay/index.html";
    const client = new QueryClient();
    const shopA = { ...worktree("/p/shop-a"), flowTasks: [{ taskId: "pay", title: "결제", domain: "shop", pageIndex: flowPage } as WorktreeSummary["flowTasks"][number]] };
    const onAction = vi.fn(async () => {});
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas
          scope={{ kind: "project", repo: "shop" }}
          worktrees={[worktree("/p/shop", true), shopA]}
          agents={[
            agentCard({ id: "s1", worktreeId: "/p/shop-a", title: "결제 API", artifacts: [{ target: doc, label: "pay · 03-tasks", kind: "html" }] }),
            agentCard({ id: "s2", worktreeId: "/p/shop-a", title: "환불", artifacts: [{ target: doc, label: "pay · 03-tasks", kind: "html" }, { target: "https://x/pr/1", label: "#1", kind: "pr" }] }),
          ]}
          everyAgent={[]}
          onOpenElsewhere={() => {}}
          modeOf={() => "personal"}
          now={0}
          header={null}
          renderCard={() => null}
          onAction={onAction}
          onOpenWorktree={() => {}}
          renderPanel={activeContent}
        />
      </QueryClientProvider>,
    );
    fireEvent.contextMenu(document.querySelectorAll("[data-cluster]")[1]!, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole("menuitem", { name: /^열기/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "문서 열기 (2)" }));
    expect(screen.getByRole("menuitem", { name: /결제\s*flow · pay/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /pay · 03-tasks/ }));
    expect(useDocViewerStore.getState().active).toBe(doc);
    expect(onAction).not.toHaveBeenCalled();
    useDocViewerStore.getState().closeAll();
  });

  it.each([
    ["a worktree's empty inside", () => document.querySelector('[data-cluster="wt:/p/shop-a"]')!],
    ["a session box", () => screen.getByText("결제 API")],
  ])("keeps the menu a Ctrl+click opens on %s open when the button comes up", (_, target) => {
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", title: "결제 API" })]);
    // macOS sends Ctrl+click (and some trackpad clicks) as a left press around the context menu.
    fireEvent.pointerDown(target(), { button: 0, ctrlKey: true, pointerId: 1, clientX: 20, clientY: 20 });
    fireEvent.contextMenu(target(), { button: 0, ctrlKey: true, clientX: 20, clientY: 20 });
    fireEvent.pointerUp(target(), { button: 0, ctrlKey: true, pointerId: 1, clientX: 20, clientY: 20 });
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("lets go of the picked sessions when something else is right-clicked, and shows that thing's menu", () => {
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", title: "결제 API", terminalHandle: "t1" })]);
    const box = document.querySelector('[data-node="s1"]')!;
    fireEvent.pointerDown(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(box, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    expect(box.querySelector(".ring-2")).toBeTruthy();
    fireEvent.contextMenu(document.querySelector('[data-cluster="wt:/p/shop-a"]')!, { clientX: 20, clientY: 20 });
    expect(screen.getByRole("menu", { name: "워크트리 · shop-a 메뉴" })).toBeTruthy();
    expect(box.querySelector(".ring-2")).toBeNull();
  });

  it("opens the worktree's menu from anywhere inside an empty worktree, and marks the worktree as picked", () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "project", repo: "shop" }} worktrees={[worktree("/p/shop", true), worktree("/p/shop-a")]} agents={[]} everyAgent={[]} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={() => {}} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    fireEvent.contextMenu(screen.getAllByText("열린 세션이 없어요")[1]!, { clientX: 20, clientY: 20 });
    expect(screen.getByRole("menu", { name: "워크트리 · shop-a 메뉴" })).toBeTruthy();
    expect([...document.querySelectorAll("[data-picked]")].map((mark) => mark.getAttribute("data-picked"))).toEqual(["wt:/p/shop-a"]);
  });

  it("closes a session from the right-click menu only after a second press", () => {
    const onAction = renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", title: "결제 API", terminalHandle: "t1" })]);
    fireEvent.contextMenu(screen.getByText("결제 API"));
    fireEvent.click(screen.getByRole("menuitem", { name: "세션 닫기" }));
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "한 번 더 누르면 닫아요" }));
    expect(onAction).toHaveBeenCalledWith({ type: "close-terminals", terminalHandles: ["t1"] });
  });

  it("folds the side panel away and back", () => {
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", title: "결제 API" })]);
    fireEvent.click(screen.getByRole("button", { name: "오른쪽 패널 접기" }));
    expect(screen.queryByText("상자를 누르면 여기서 답할 수 있어요.")).toBeNull();
    fireEvent.click(screen.getByTitle("오른쪽 패널 펼치기"));
    expect(screen.getByText("상자를 누르면 여기서 답할 수 있어요.")).toBeTruthy();
  });

  it("closes every selected session at once from the right-click menu", () => {
    const onAction = renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "첫째", terminalHandle: "ta" }),
      agentCard({ id: "b", worktreeId: "/p/shop-a", title: "둘째", terminalHandle: "tb" }),
      agentCard({ id: "c", worktreeId: "/p/shop-a", title: "셋째", terminalHandle: "tc" }),
    ]);
    const click = (text: string, shiftKey: boolean) => {
      const box = screen.getByText(text);
      fireEvent.pointerDown(box, { button: 0, pointerId: 1, shiftKey });
      fireEvent.pointerUp(box, { button: 0, pointerId: 1, shiftKey });
    };
    click("첫째", false);
    click("둘째", true);
    fireEvent.contextMenu(screen.getByText("둘째"));
    expect(screen.getByText("고른 세션 2개")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "세션 2개 닫기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "한 번 더 누르면 2개를 닫아요" }));
    expect(onAction).toHaveBeenCalledWith({ type: "close-terminals", terminalHandles: ["ta", "tb"] });
  });

  it("puts every selected session to sleep at once from the right-click menu", () => {
    window.localStorage.removeItem("agent-control:dismissed");
    useStoredListStore.setState((state) => ({ lists: { ...state.lists, "agent-control:dismissed": [] } }));
    renderCanvas([
      agentCard({ id: "ra", worktreeId: "/p/shop-a", title: "첫째", state: "done", stateSince: 1 }),
      agentCard({ id: "rb", worktreeId: "/p/shop-a", title: "둘째", state: "blocked", stateSince: 2 }),
    ]);
    const click = (text: string, shiftKey: boolean) => {
      const box = screen.getByText(text);
      fireEvent.pointerDown(box, { button: 0, pointerId: 1, shiftKey });
      fireEvent.pointerUp(box, { button: 0, pointerId: 1, shiftKey });
    };
    click("첫째", false);
    click("둘째", true);
    const sleeping = () => screen.queryAllByText("잠자는 중").length;
    const before = sleeping();
    fireEvent.contextMenu(screen.getByText("둘째"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^상태 바꾸기/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "잠자는 중으로 바꾸기 (2개)" }));
    expect(sleeping()).toBe(before + 2);
    fireEvent.contextMenu(screen.getByText("둘째"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^상태 바꾸기/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "원래 상태로 되돌리기 (2개)" }));
    expect(sleeping()).toBe(before);
  });

  it("names a shell terminal from its right-click menu", () => {
    const onAction = renderCanvas([agentCard({ id: "sh", worktreeId: "/p/shop-a", title: null, agentType: "shell", terminalHandle: "t-sh" })]);
    fireEvent.contextMenu(screen.getByText("터미널"));
    fireEvent.click(screen.getByRole("menuitem", { name: "별칭 지정" }));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "dev 서버" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onAction).toHaveBeenCalledWith({ type: "rename-terminal", terminalHandle: "t-sh", title: "dev 서버" });
  });

  it("acts on a box outside the selection by itself", () => {
    renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "첫째", terminalHandle: "ta" }),
      agentCard({ id: "b", worktreeId: "/p/shop-a", title: "둘째", terminalHandle: "tb" }),
    ]);
    const box = screen.getByText("첫째");
    fireEvent.pointerDown(box, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(box, { button: 0, pointerId: 1 });
    fireEvent.contextMenu(screen.getByText("둘째"));
    expect(screen.getByRole("menuitem", { name: "세션 닫기" })).toBeTruthy();
  });
  describe("renaming a box from its right-click menu", () => {
    const typeName = async (from: string, name: string) => {
      fireEvent.contextMenu(screen.getByText(from));
      await userEvent.click(screen.getByRole("menuitem", { name: "이름 바꾸기" }));
      const input = screen.getByRole("textbox");
      await userEvent.clear(input);
      await userEvent.type(input, `${name}{Enter}`);
    };

    it("renames a session typed key by key", async () => {
      const onAction = renderCanvas([agentCard({ id: "a", worktreeId: "/p/shop-a", title: null, terminalHandle: "ta", session: { id: "s-a", title: "원래 이름", titleSource: "ai", bookmark: null } })]);
      await typeName("원래 이름", "결제 리뷰");
      expect(onAction).toHaveBeenCalledWith({ type: "rename-session", sessionId: "s-a", title: "결제 리뷰" });
    });

    it("renames a sia", async () => {
      const onAction = renderCanvas([
        agentCard({ id: "c", worktreeId: "/p/shop", title: null, terminalHandle: "tc", orchestration: { conductor, parentId: null, links: [] }, session: { id: "s-c", title: "시아 하나", titleSource: "ai", bookmark: null } }),
      ]);
      await typeName("시아 하나", "배포 시아");
      expect(onAction).toHaveBeenCalledWith({ type: "rename-session", sessionId: "s-c", title: "배포 시아" });
    });

    it("names a session that has not written its first message yet", async () => {
      const onAction = renderCanvas([agentCard({ id: "n", worktreeId: "/p/shop-a", title: null, prompt: null, terminalHandle: "tn", session: null })]);
      await typeName("제목 없음", "새 작업");
      expect(onAction).toHaveBeenCalledWith({ type: "rename-terminal", terminalHandle: "tn", title: "새 작업" });
    });
  });

  it("shows a renamed session's title on its box", () => {
    renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: null, prompt: "원래 요청", session: { id: "s-a", title: "새 이름", titleSource: "custom", bookmark: null } }),
    ]);
    expect(screen.getByText("새 이름")).toBeTruthy();
    expect(screen.queryByText("원래 요청")).toBeNull();
  });

  it("switches between the edit and hand tools with V and H", () => {
    renderCanvas([agentCard({ id: "a", worktreeId: "/p/shop-a", title: "첫째" })]);
    expect(screen.getByRole("radio", { name: "편집" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(window, { code: "KeyH", key: "h" });
    expect(screen.getByRole("radio", { name: "이동" }).getAttribute("aria-checked")).toBe("true");
    const box = screen.getByText("첫째");
    fireEvent.pointerDown(box, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(box, { button: 0, pointerId: 1 });
    expect(screen.getByTestId("card")).toBeTruthy();
    fireEvent.keyDown(window, { code: "KeyV", key: "v" });
    expect(screen.getByRole("radio", { name: "편집" }).getAttribute("aria-checked")).toBe("true");
  });
  it("moves a selected line's end onto another box", async () => {
    const onAction = renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "앞", orchestration: { conductor: null, parentId: null, links: [link("next", "a", "b")] } }),
      agentCard({ id: "b", worktreeId: "/p/shop-a", title: "뒤" }),
      agentCard({ id: "c", worktreeId: "/p/shop-a", title: "다른" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "끝나면" }));
    const handle = document.querySelector("[data-end='to']");
    expect(handle).toBeTruthy();
    const target = screen.getByText("다른");
    document.elementFromPoint = () => target;
    fireEvent.pointerDown(handle!, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle!, { button: 0, pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerUp(handle!, { button: 0, pointerId: 1, clientX: 40, clientY: 40 });
    await vi.waitFor(() => expect(onAction).toHaveBeenCalledWith({ type: "unlink-sessions", linkId: "next-a-b" }));
    expect(onAction).toHaveBeenCalledWith({ type: "connect-sessions", from: "a", to: "c", kind: "next", prompt: null });
  });
  it("opens the picker again with the kind and the words when joining two boxes fails", async () => {
    const onAction = vi.fn(async (): Promise<boolean> => true).mockResolvedValueOnce(false);
    renderCanvas(
      [
        agentCard({ id: "a", worktreeId: "/p/shop-a", title: "앞", terminalHandle: "t1" }),
        agentCard({ id: "b", worktreeId: "/p/shop-a", title: "뒤", terminalHandle: "t2" }),
      ],
      onAction,
    );
    const from = document.querySelector('[data-node="a"]')!;
    const to = document.querySelector('[data-node="b"]')!;
    fireEvent.contextMenu(from, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole("menuitem", { name: /^만들기/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "다른 세션과 잇기" }));
    document.elementFromPoint = () => to;
    fireEvent.pointerDown(from, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(from, { button: 0, pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerUp(from, { button: 0, pointerId: 1, clientX: 40, clientY: 40 });
    const spoken = "길게 말한 내용 ".repeat(2_000).trim();
    fireEvent.click(screen.getByRole("button", { name: "끝나면 다음" }));
    fireEvent.change(screen.getByPlaceholderText(/뒤 세션에 보낼 말/), { target: { value: spoken } });
    fireEvent.click(screen.getByRole("button", { name: "잇기" }));
    const sent = { type: "connect-sessions", from: "a", to: "b", kind: "next", prompt: spoken };
    expect(onAction).toHaveBeenCalledExactlyOnceWith(sent);
    expect(screen.queryByPlaceholderText(/뒤 세션에 보낼 말/)).toBeNull();

    const back = await screen.findByPlaceholderText<HTMLTextAreaElement>(/뒤 세션에 보낼 말/);
    expect(back.value === spoken).toBe(true);
    expect(screen.getByRole("button", { name: "끝나면 다음" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "잇기" }));
    await act(async () => {});
    expect(onAction).toHaveBeenCalledTimes(2);
    expect(onAction).toHaveBeenLastCalledWith(sent);
    expect(screen.queryByPlaceholderText(/뒤 세션에 보낼 말/)).toBeNull();
  });

  it("keeps the old line when the new one cannot be drawn", async () => {
    const onAction = vi.fn(async (): Promise<boolean> => false);
    renderCanvas(
      [
        agentCard({ id: "a", worktreeId: "/p/shop-a", title: "앞", orchestration: { conductor: null, parentId: null, links: [link("next", "a", "b")] } }),
        agentCard({ id: "b", worktreeId: "/p/shop-a", title: "뒤" }),
        agentCard({ id: "c", worktreeId: "/p/shop-a", title: "다른" }),
      ],
      onAction,
    );
    fireEvent.click(screen.getByRole("button", { name: "끝나면" }));
    const handle = document.querySelector("[data-end='to']")!;
    const target = screen.getByText("다른");
    document.elementFromPoint = () => target;
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { button: 0, pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerUp(handle, { button: 0, pointerId: 1, clientX: 40, clientY: 40 });
    await act(async () => {});
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: "connect-sessions", from: "a", to: "c", kind: "next", prompt: null });
    expect(document.querySelector("[data-end='to']")).toBeTruthy();
  });

  it("shows running subagents on the box", () => {
    renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "리뷰", subagents: [{ id: "x", description: "Review the diff", agentType: "fork", activity: "Bash · git diff", updatedAt: 0 }] }),
    ]);
    expect(screen.getByText("서브 에이전트 1")).toBeTruthy();
    expect(screen.getByText("Bash · git diff")).toBeTruthy();
  });
});
