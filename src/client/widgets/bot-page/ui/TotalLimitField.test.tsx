import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TotalLimitField } from "./TotalLimitField";

afterEach(() => vi.unstubAllGlobals());

describe("TotalLimitField", () => {
  it("turns the app-wide limit on with the number the person set, and off again", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, totalLimit: null }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<TotalLimitField initial={null} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "모든 시아를 합친 세션 상한 켜기" }));
    fireEvent.change(screen.getByRole("textbox", { name: "모든 시아를 합친 세션 상한" }), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "전체 상한 저장" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/bots\/limits$/);
    expect(JSON.parse(String(init.body))).toEqual({ totalLimit: 8 });
  });
});
