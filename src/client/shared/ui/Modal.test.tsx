import { act, render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CLOSE_EVENT, useCloseShortcut } from "../lib/closeLayers";
import { Modal } from "./Modal";

describe("Modal", () => {
  it("closes on ⌘W instead of the window", () => {
    renderHook(() => useCloseShortcut());
    const onClose = vi.fn();
    render(
      <Modal label="확인" onClose={onClose}>
        <p>내용</p>
      </Modal>,
    );
    let unclaimed = true;
    act(() => {
      unclaimed = window.dispatchEvent(new Event(CLOSE_EVENT, { cancelable: true }));
    });
    expect(unclaimed).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
