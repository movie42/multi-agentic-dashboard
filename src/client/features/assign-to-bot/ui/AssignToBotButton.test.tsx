import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useToastStore } from "@/client/shared/model/toastStore";
import { AssignToBotButton } from "./AssignToBotButton";

afterEach(() => {
  vi.unstubAllGlobals();
  useToastStore.setState({ toasts: [] });
});

describe("AssignToBotButton", () => {
  it("hands the card to sia through the daemon and shows what happened", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, message: "시아에게 넘겼어요" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AssignToBotButton cardId="card-7" />);

    fireEvent.click(screen.getByRole("button", { name: "시아에게 맡기기" }));

    await waitFor(() => expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(["시아에게 넘겼어요"]));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/bots\/sia\/dispatch$/);
    expect(JSON.parse(String(init.body))).toEqual({ cardId: "card-7" });
  });
});
