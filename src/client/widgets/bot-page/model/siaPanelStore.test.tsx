import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useDocViewerStore } from "@/client/features/view-doc";
import { CLOSE_EVENT, useCloseShortcut } from "@/client/shared/lib/closeLayers";
import { closeSiaPanel, openSiaPanel, toggleSiaPanel, useSiaPanelCloseLayer, useSiaPanelOpen, useSiaPanelShortcut } from "./siaPanelStore";

const pressJ = (init: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyJ", metaKey: true, ...init }));

afterEach(() => {
  closeSiaPanel();
  useDocViewerStore.getState().closeAll();
});

describe("sia panel store", () => {
  it("opens, closes and toggles from anywhere", () => {
    const { result } = renderHook(() => useSiaPanelOpen());
    act(() => openSiaPanel());
    expect(result.current).toBe(true);
    act(() => toggleSiaPanel());
    expect(result.current).toBe(false);
  });

  it("toggles on ⌘J", () => {
    renderHook(() => useSiaPanelShortcut(() => false));
    const { result } = renderHook(() => useSiaPanelOpen());
    act(() => pressJ());
    expect(result.current).toBe(true);
    act(() => pressJ());
    expect(result.current).toBe(false);
  });

  it("leaves the panel shut on ⌘J while her full screen shows", () => {
    renderHook(() => useSiaPanelShortcut(() => true));
    const { result } = renderHook(() => useSiaPanelOpen());
    act(() => pressJ());
    expect(result.current).toBe(false);
  });
});

describe("sia panel on ⌘W", () => {
  const pressClose = () => {
    let unclaimed = true;
    act(() => {
      unclaimed = window.dispatchEvent(new Event(CLOSE_EVENT, { cancelable: true }));
    });
    return unclaimed;
  };

  it("closes the open panel instead of the window", () => {
    renderHook(() => useCloseShortcut());
    renderHook(() => useSiaPanelCloseLayer({ onCanvas: false, fullScreen: false }));
    const { result } = renderHook(() => useSiaPanelOpen());
    act(() => openSiaPanel());
    expect(pressClose()).toBe(false);
    expect(result.current).toBe(false);
    expect(pressClose()).toBe(true);
  });

  it("leaves ⌘W alone while her full screen hides the panel", () => {
    renderHook(() => useCloseShortcut());
    renderHook(() => useSiaPanelCloseLayer({ onCanvas: false, fullScreen: true }));
    act(() => openSiaPanel());
    expect(pressClose()).toBe(true);
  });

  it("waits on the canvas until the document in front of her tab closes", () => {
    renderHook(() => useCloseShortcut());
    act(() => useDocViewerStore.getState().open("/w/docs/d/A/index.html"));
    renderHook(() => useSiaPanelCloseLayer({ onCanvas: true, fullScreen: false }));
    const { result } = renderHook(() => useSiaPanelOpen());
    act(() => openSiaPanel());
    expect(pressClose()).toBe(true);
    act(() => useDocViewerStore.getState().closeAll());
    expect(pressClose()).toBe(false);
    expect(result.current).toBe(false);
  });
});
