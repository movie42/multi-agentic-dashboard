import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useStoredListStore } from "@/client/shared/lib/storedListStore";
import { SideNav } from "./SideNav";

vi.mock("@/client/entities/tokens", () => ({ TokenTotal: () => null }));
vi.mock("@/client/entities/usage", () => ({ UsageMeter: () => null }));
vi.mock("@/client/features/apply-app", () => ({ AppStatusPanel: () => null }));
vi.mock("@/client/features/customize-canvas-color", () => ({ CanvasColorPanel: () => null }));
vi.mock("@/client/features/customize-prompt-color", () => ({ PromptColorPanel: () => null }));
vi.mock("@/client/features/import-project", () => ({ ImportProject: () => null }));

function nav(overrides: Partial<React.ComponentProps<typeof SideNav>> = {}) {
  const props = {
    counts: { needsInput: 1, needsMe: 1, working: 0 },
    pages: [
      { key: "canvas", label: "Sia Canvas", active: true, run: vi.fn() },
      { key: "todo", label: "할 일", active: false, count: 3, run: vi.fn() },
    ],
    sias: [
      { id: "compose", name: "컴포즈", state: "working" as const, waiting: 0, doing: "토큰 버그", delegated: 3, active: false },
      { id: "slack", name: "Slack 감시", state: "needs-me" as const, waiting: 2, doing: null, delegated: 0, active: true },
    ],
    onOpenSia: vi.fn(),
    onAllSias: vi.fn(),
    onQuickMenu: vi.fn(),
    fetchedAt: 0,
    error: null,
    ...overrides,
  };
  render(<SideNav {...props} />);
  return props;
}

describe("SideNav", () => {
  beforeEach(() => {
    localStorage.clear();
    useStoredListStore.setState({ lists: {} });
  });

  it("sits on the left as navigation, with no 시아와 대화 entry", () => {
    nav();
    expect(screen.getByRole("navigation", { name: "앱 메뉴" })).toBeTruthy();
    expect(screen.queryByText("시아와 대화")).toBeNull();
  });

  it("goes to a screen", () => {
    const props = nav();
    fireEvent.click(screen.getByRole("button", { name: /할 일/ }));
    expect(props.pages[1]?.run).toHaveBeenCalled();
  });

  it("lists the open sias with their state and opens one", () => {
    const props = nav();
    const list = screen.getByRole("list", { name: "열린 시아" });
    expect(list.textContent).toContain("컴포즈");
    expect(screen.getByLabelText("Slack 감시 내 차례 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /컴포즈/ }));
    expect(props.onOpenSia).toHaveBeenCalledWith("compose");
    fireEvent.click(screen.getByRole("button", { name: "모든 시아" }));
    expect(props.onAllSias).toHaveBeenCalled();
  });

  it("adds a second line with what the sia is on and how many sessions she handed work to", () => {
    nav();
    const row = screen.getByRole("button", { name: /컴포즈/ });
    expect(row.textContent).toContain("토큰 버그");
    expect(row.textContent).toContain("맡긴 일 3");
    expect(screen.getByRole("button", { name: /Slack 감시/ }).textContent).toContain("쉬는 중");
  });

  it("says so when no sia is open", () => {
    nav({ sias: [] });
    expect(screen.getByText("열린 시아가 없어요")).toBeTruthy();
  });

  it("widens when its right edge is dragged and keeps the width", () => {
    // jsdom has no pointer capture; the handle only needs the calls to exist.
    Object.assign(HTMLElement.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
    vi.stubGlobal("innerWidth", 1600);
    nav();
    const handle = screen.getByRole("separator", { name: "왼쪽 메뉴 크기 조절" });
    fireEvent.pointerDown(handle, { button: 0, clientX: 256, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 336, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 336, pointerId: 1 });
    expect(document.documentElement.style.getPropertyValue("--sidebar-w")).toBe("336px");
    expect(localStorage.getItem("agent-control:sidebar-width")).toBe("336");
    vi.unstubAllGlobals();
  });

  it("folds away and back with ⌘B, keeping the choice", () => {
    nav();
    fireEvent.keyDown(window, { code: "KeyB", metaKey: true });
    expect(screen.queryByRole("navigation", { name: "앱 메뉴" })).toBeNull();
    expect(JSON.parse(localStorage.getItem("agent-control:sidebar-collapsed") ?? "[]")).toEqual(["1"]);
    fireEvent.click(screen.getByRole("button", { name: "메뉴 펴기" }));
    expect(screen.getByRole("navigation", { name: "앱 메뉴" })).toBeTruthy();
  });
});
