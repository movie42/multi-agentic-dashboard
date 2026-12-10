import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { OrchestrationLink } from "@/common/orchestration/types";
import { agentCard } from "../../../../../test/fixtures";
import { requestDock, useSessionDockStore } from "@/client/entities/agent";
import { useDocViewerStore } from "@/client/features/view-doc";
import { useStoredListStore } from "@/client/shared/lib/storedListStore";
import { openWindow } from "@/client/shared/lib/openWindow";
import { ProjectCanvas, type CanvasPanel } from "./ProjectCanvas";

vi.mock("@/client/shared/lib/openWindow", () => ({ openWindow: vi.fn(() => true) }));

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

function renderCanvas(agents: AgentCard[], onAction = vi.fn(async () => {}), elsewhere: { everyAgent?: AgentCard[]; onOpenElsewhere?: (repo: string, worktreeId: string) => void } = {}) {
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

  it("opens without a conductor and shows every worktree frame", () => {
    renderCanvas([agentCard({ id: "s1", worktreeId: "/p/shop-a", worktreeName: "shop-a", title: "결제 API" })]);
    expect(screen.getByText("결제 API")).toBeTruthy();
    expect(screen.getAllByText("워크트리 열기")).toHaveLength(2);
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

  it("opens a sia from a worktree on the canvas without leaving it", () => {
    const onOpenWorktree = vi.fn();
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ProjectCanvas scope={{ kind: "project", repo: "shop" }} worktrees={[worktree("/p/shop", true), worktree("/p/shop-a")]} agents={[]} everyAgent={[]} onOpenElsewhere={() => {}} modeOf={() => "personal"} now={0} header={null} renderCard={() => null} onAction={vi.fn(async () => {})} onOpenWorktree={onOpenWorktree} renderPanel={activeContent} />
      </QueryClientProvider>,
    );
    fireEvent.contextMenu(document.querySelectorAll("[data-cluster]")[1]!, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole("menuitem", { name: /^만들기/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "시아" }));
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
  it("shows running subagents on the box", () => {
    renderCanvas([
      agentCard({ id: "a", worktreeId: "/p/shop-a", title: "리뷰", subagents: [{ id: "x", description: "Review the diff", agentType: "fork", activity: "Bash · git diff", updatedAt: 0 }] }),
    ]);
    expect(screen.getByText("서브 에이전트 1")).toBeTruthy();
    expect(screen.getByText("Bash · git diff")).toBeTruthy();
  });
});
