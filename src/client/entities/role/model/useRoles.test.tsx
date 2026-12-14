import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLES } from "@/common/roles/roles";
import { useRoles } from "./useRoles";

const respond = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

describe("useRoles", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts from the default roles and loads the saved ones", async () => {
    const saved = DEFAULT_ROLES.map((role) => (role.id === "review" ? { ...role, model: "opus" as const } : role));
    vi.stubGlobal("fetch", vi.fn(() => respond({ ok: true, roles: saved })));
    const { result } = renderHook(() => useRoles());
    expect(result.current.roles).toEqual(DEFAULT_ROLES);
    await waitFor(() => expect(result.current.roles.find((role) => role.id === "review")?.model).toBe("opus"));
  });

  it("saves edited roles and shows them", async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => respond({ ok: true, roles: init?.body ? JSON.parse(String(init.body)).roles : DEFAULT_ROLES }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useRoles());
    const edited = DEFAULT_ROLES.map((role) => (role.id === "plan" ? { ...role, name: "설계" } : role));
    await act(() => result.current.save(edited));
    expect(fetchMock).toHaveBeenCalledWith("/api/roles", expect.objectContaining({ method: "PUT" }));
    expect(result.current.roles.find((role) => role.id === "plan")?.name).toBe("설계");
  });
});
