import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLES, type AgentRole } from "@/common/roles/roles";
import { RolesTab } from "./RolesTab";

function setup() {
  const puts: AgentRole[][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const roles = JSON.parse(String(init.body)).roles as AgentRole[];
        puts.push(roles);
        return Response.json({ ok: true, roles });
      }
      return Response.json({ ok: true, roles: DEFAULT_ROLES });
    }),
  );
  render(<RolesTab />);
  return { puts };
}

describe("RolesTab", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists every role with its shape's default model", () => {
    setup();
    expect(screen.getAllByRole("group").map((group) => group.getAttribute("aria-label"))).toEqual(DEFAULT_ROLES.map((role) => role.name));
  });

  it("saves an edited harness and skill names", async () => {
    const { puts } = setup();
    const review = screen.getByRole("group", { name: "리뷰" });
    fireEvent.change(review.querySelector("textarea[aria-label='하네스']")!, { target: { value: "변경만 읽는다." } });
    fireEvent.change(review.querySelector("input[aria-label='스킬']")!, { target: { value: "interrogate, how" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]?.find((role) => role.id === "review")).toMatchObject({ harness: "변경만 읽는다.", skills: ["interrogate", "how"] });
    expect(await screen.findByText("저장했어요")).toBeTruthy();
  });

  it("puts the default table back", async () => {
    const { puts } = setup();
    fireEvent.change(screen.getByRole("group", { name: "기록" }).querySelector("select[aria-label='모델']")!, { target: { value: "opus" } });
    fireEvent.click(screen.getByRole("button", { name: "기본값으로 되돌리기" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual(DEFAULT_ROLES);
  });
});
