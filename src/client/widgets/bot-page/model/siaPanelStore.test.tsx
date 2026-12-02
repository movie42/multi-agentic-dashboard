import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { closeSiaPanel, openSiaPanel, toggleSiaPanel, useSiaPanelOpen, useSiaPanelShortcut } from "./siaPanelStore";

const pressJ = (init: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyJ", metaKey: true, ...init }));

afterEach(() => closeSiaPanel());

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
