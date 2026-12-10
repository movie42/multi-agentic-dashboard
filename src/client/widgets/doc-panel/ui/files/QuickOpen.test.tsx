import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CLOSE_EVENT, useCloseShortcut } from "@/client/shared/lib/closeLayers";
import { QuickOpen } from "./QuickOpen";

vi.mock("@/client/entities/files", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fileSearchQueryOptions: (root: string, all: boolean) => ({ queryKey: ["files", root, all], queryFn: () => ({ files: [] }) }),
}));

describe("QuickOpen", () => {
  it("closes on ⌘W instead of the window", () => {
    renderHook(() => useCloseShortcut());
    render(
      <QueryClientProvider client={new QueryClient()}>
        <QuickOpen fallbackRoot="/w" />
      </QueryClientProvider>,
    );
    fireEvent.keyDown(window, { code: "KeyP", metaKey: true });
    expect(screen.getByRole("dialog", { name: "파일 찾기" })).toBeTruthy();
    let unclaimed = true;
    act(() => {
      unclaimed = window.dispatchEvent(new Event(CLOSE_EVENT, { cancelable: true }));
    });
    expect(unclaimed).toBe(false);
    expect(screen.queryByRole("dialog", { name: "파일 찾기" })).toBeNull();
  });
});
