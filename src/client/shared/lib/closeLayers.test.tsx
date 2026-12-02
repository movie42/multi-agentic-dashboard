import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CLOSE_EVENT, useCloseLayer, useCloseShortcut } from "./closeLayers";

/** What the desktop shell does on ⌘W: true means no layer took it, so the window closes. */
const pressClose = () => window.dispatchEvent(new Event(CLOSE_EVENT, { cancelable: true }));

describe("close layers", () => {
  it("leaves ⌘W to the window when nothing is open", () => {
    renderHook(() => useCloseShortcut());
    expect(pressClose()).toBe(true);
  });

  it("closes the layer opened last, one per press", () => {
    renderHook(() => useCloseShortcut());
    const first = vi.fn();
    const second = vi.fn();
    const one = renderHook(({ open }) => useCloseLayer(open, first), { initialProps: { open: true } });
    const two = renderHook(({ open }) => useCloseLayer(open, second), { initialProps: { open: true } });

    let unclaimed = true;
    act(() => {
      unclaimed = pressClose();
    });
    expect(unclaimed).toBe(false);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();

    two.rerender({ open: false });
    act(() => {
      pressClose();
    });
    expect(first).toHaveBeenCalledTimes(1);

    one.rerender({ open: false });
    expect(pressClose()).toBe(true);
  });

  it("puts a layer that opens again back on top", () => {
    renderHook(() => useCloseShortcut());
    const below = vi.fn();
    const reopened = vi.fn();
    const layer = renderHook(({ open }) => useCloseLayer(open, reopened), { initialProps: { open: true } });
    renderHook(() => useCloseLayer(true, below));
    layer.rerender({ open: false });
    layer.rerender({ open: true });

    act(() => {
      pressClose();
    });
    expect(reopened).toHaveBeenCalledTimes(1);
    expect(below).not.toHaveBeenCalled();
  });

  it("calls the latest close a layer was given", () => {
    renderHook(() => useCloseShortcut());
    const stale = vi.fn();
    const latest = vi.fn();
    const layer = renderHook(({ close }) => useCloseLayer(true, close), { initialProps: { close: stale } });
    layer.rerender({ close: latest });

    act(() => {
      pressClose();
    });
    expect(latest).toHaveBeenCalledTimes(1);
    expect(stale).not.toHaveBeenCalled();
  });

  it("drops a layer whose host unmounts", () => {
    renderHook(() => useCloseShortcut());
    const close = vi.fn();
    const layer = renderHook(() => useCloseLayer(true, close));
    layer.unmount();
    expect(pressClose()).toBe(true);
    expect(close).not.toHaveBeenCalled();
  });
});
