import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSE_EVENT, useCloseShortcut } from "@/client/shared/lib/closeLayers";
import { useStoredListStore } from "@/client/shared/lib/storedListStore";
import { SiaLauncher } from "./SiaLauncher";

vi.mock("@/client/entities/tokens", () => ({ TokenTotal: () => null }));
vi.mock("@/client/entities/usage", () => ({ UsageMeter: () => null }));
vi.mock("@/client/features/apply-app", () => ({ AppStatusPanel: () => null }));
vi.mock("@/client/features/customize-canvas-color", () => ({ CanvasColorPanel: () => null }));
vi.mock("@/client/features/customize-prompt-color", () => ({ PromptColorPanel: () => null }));
vi.mock("@/client/features/import-project", () => ({ ImportProject: () => null }));

const counts = { needsInput: 1, needsMe: 1, working: 0 };

function launcher(overrides: Partial<React.ComponentProps<typeof SiaLauncher>> = {}) {
  const props = {
    counts,
    siaWorking: true,
    pages: [
      { key: "canvas", label: "Sia Canvas", active: true, run: vi.fn() },
      { key: "todo", label: "할 일", active: false, count: 3, run: vi.fn() },
    ],
    onTalk: vi.fn(),
    talking: false,
    onQuickMenu: vi.fn(),
    fetchedAt: 0,
    error: null,
    ...overrides,
  };
  render(<SiaLauncher {...props} />);
  return props;
}

const button = () => screen.getByRole("button", { name: "시아 메뉴" });

describe("SiaLauncher", () => {
  beforeEach(() => {
    localStorage.clear();
    useStoredListStore.setState({ lists: {} });
  });

  it("badges what waits on the person and marks 시아 working", () => {
    launcher();
    expect(screen.getByLabelText("내 차례 2")).toBeTruthy();
    expect(screen.getByLabelText("시아 작업 중")).toBeTruthy();
  });

  it("opens its menu on a press and goes to a screen from it", () => {
    const props = launcher();
    fireEvent.pointerDown(button(), { button: 0, clientX: 1000, clientY: 700 });
    fireEvent.pointerUp(button(), { clientX: 1000, clientY: 700 });
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitemradio", { name: /할 일/ }));
    expect(props.pages[1]?.run).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens from the keyboard, where Enter fires a click with no press before it", () => {
    launcher();
    fireEvent.click(button());
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("talks to 시아 from the menu", () => {
    const props = launcher();
    fireEvent.pointerDown(button(), { button: 0, clientX: 1000, clientY: 700 });
    fireEvent.pointerUp(button(), { clientX: 1000, clientY: 700 });
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitem", { name: /시아와 대화/ }));
    expect(props.onTalk).toHaveBeenCalled();
  });

  it("jumps to the nearest corner when dragged and keeps it", () => {
    launcher();
    const root = () => document.querySelector("[data-sia-launcher]")?.getAttribute("data-sia-launcher");
    expect(root()).toBe("bottom-right");
    fireEvent.pointerDown(button(), { button: 0, clientX: 1000, clientY: 700 });
    fireEvent.pointerMove(button(), { clientX: 40, clientY: 30 });
    fireEvent.pointerUp(button(), { clientX: 40, clientY: 30 });
    fireEvent.click(button());
    expect(root()).toBe("top-left");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(JSON.parse(localStorage.getItem("agent-control:sia-button-corner") ?? "[]")).toEqual(["top-left"]);
  });
});

describe("SiaLauncher on ⌘W", () => {
  it("closes its open menu instead of the window", () => {
    renderHook(() => useCloseShortcut());
    launcher();
    fireEvent.click(button());
    let unclaimed = true;
    act(() => {
      unclaimed = window.dispatchEvent(new Event(CLOSE_EVENT, { cancelable: true }));
    });
    expect(unclaimed).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
