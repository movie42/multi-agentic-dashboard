import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { resolvePage } from "./pages";

const show = (name: string) =>
  function Stub(props: Record<string, unknown>) {
    const params = props.searchParams instanceof URLSearchParams ? props.searchParams.toString() : "";
    const ids = Array.isArray(props.agentIds) ? props.agentIds.join(",") : "";
    return <p>{[name, params, ids].filter(Boolean).join(" | ")}</p>;
  };

vi.mock("@/client/views/dashboard", () => ({ Dashboard: show("board") }));
vi.mock("@/client/views/diff", () => ({ DiffContent: show("diff") }));
vi.mock("@/client/views/doc", () => ({ DocContent: show("doc") }));
vi.mock("@/client/views/files", () => ({ FilesContent: show("files") }));
vi.mock("@/client/views/runner", () => ({ RunnerView: show("runner") }));
vi.mock("@/client/views/session", () => ({ SessionWindow: show("session") }));
vi.mock("@/client/views/settings", () => ({ SettingsWindow: show("settings") }));

async function renderPage(address: string) {
  const page = resolvePage(new URL(address, "http://127.0.0.1:3100"));
  if (page.kind !== "page") throw new Error(`expected a page, got a redirect to ${page.to}`);
  render(await page.load());
  return page;
}

describe("resolvePage", () => {
  it.each([
    ["/", "board", "Agent Control"],
    ["/diff?path=/repo&base=abc", "diff", "변경 읽기 · Agent Control"],
    ["/doc?path=/repo/docs/a.html", "doc", "문서 · Agent Control"],
    ["/files?path=/repo", "files", "파일 · Agent Control"],
    ["/runner", "runner", "세션 러너 · Agent Control"],
    ["/session?id=a", "session", "세션 · Agent Control"],
    ["/settings", "settings", "설정 · Agent Control"],
    ["/nowhere", "board", "Agent Control"],
  ])("sends %s to the %s page titled %s", async (address, name, title) => {
    const page = await renderPage(address);
    expect(screen.getByText(new RegExp(`^${name}`))).toBeTruthy();
    expect(page.title).toBe(title);
  });

  it("redirects /diff with only a path to the explorer's changes view", () => {
    expect(resolvePage(new URL("http://127.0.0.1:3100/diff?path=/repo"))).toEqual({
      kind: "redirect",
      to: "/files?path=%2Frepo&view=changes&range=branch",
    });
  });

  it("redirects /graph to the explorer window, whose first tab is the git graph", () => {
    expect(resolvePage(new URL("http://127.0.0.1:3100/graph?path=/repo"))).toEqual({ kind: "redirect", to: "/files?path=%2Frepo" });
  });

  it.each(["base=abc", "head=def", "task=APP-1"])("keeps /diff when %s is given", async (extra) => {
    await renderPage(`/diff?path=/repo&${extra}`);
    expect(screen.getByText(`diff | path=%2Frepo&${extra}`)).toBeTruthy();
  });

  it("opens every session named in /session?id=a&id=b", async () => {
    await renderPage("/session?id=a&id=b");
    expect(screen.getByText("session | a,b")).toBeTruthy();
  });

  it("hands the address values to the page", async () => {
    await renderPage("/files?path=/repo&view=changes");
    expect(screen.getByText("files | path=%2Frepo&view=changes")).toBeTruthy();
  });
});
