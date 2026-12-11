import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkingFile } from "@/common/gitGraph/types";
import { sampleResult } from "../model/sampleResult.testdata";
import { ChangesReading } from "./ChangesReading";
import { ChangesSidebar } from "./ChangesSidebar";

const onOpenDiff = vi.fn();
const onOpenItem = vi.fn();
const onStage = vi.fn();

function renderSidebar(workingFiles: WorkingFile[] = [{ path: "src/a.ts", from: null, state: "unstaged", status: "M" }]) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      url.startsWith("/api/intent-diff?") ? Promise.resolve(Response.json({ ok: true, result: sampleResult() })) : new Promise(() => {}),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ChangesReading worktreePath="/r" initialRange="working" enabled>
        <ChangesSidebar workingFiles={workingFiles} classic={<p>클래식 목록</p>} onOpenDiff={onOpenDiff} onOpenItem={onOpenItem} onStage={onStage} />
      </ChangesReading>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  onOpenDiff.mockReset();
  onOpenItem.mockReset();
  onStage.mockReset();
});

describe("ChangesSidebar", () => {
  it("lists files by plan item and stages a file from its row", async () => {
    renderSidebar();
    expect(await screen.findByText("Phase 1 · 데이터")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "a.ts 스테이지" })[0]!);
    expect(onStage).toHaveBeenCalledWith(["src/a.ts"], "stage");
  });

  it("opens a file's diff from its row", async () => {
    renderSidebar();
    fireEvent.click((await screen.findAllByRole("button", { name: /^a\.ts\s*src$/ }))[0]!);
    expect(onOpenDiff).toHaveBeenCalledWith("src/a.ts");
  });

  it("opens a plan item's reading tab from its title", async () => {
    renderSidebar();
    fireEvent.click(await screen.findByRole("button", { name: /목록 계산/ }));
    expect(onOpenItem).toHaveBeenCalledWith("item:P1-1", "P1-1 목록 계산");
  });

  it("shows no stage button on a file that is already committed", async () => {
    renderSidebar();
    await screen.findAllByRole("button", { name: /^b\.ts\s*src$/ });
    expect(screen.queryByRole("button", { name: "b.ts 스테이지" })).toBeNull();
  });

  it("switches to 기능 지도 and 클래식", async () => {
    renderSidebar();
    await screen.findByText("Phase 1 · 데이터");
    fireEvent.click(screen.getByRole("button", { name: "기능 지도" }));
    expect(screen.getByRole("button", { name: /^목록/ })).toBeTruthy();
    expect(screen.getByText("import 연결 없음")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "클래식" }));
    expect(screen.getByText("클래식 목록")).toBeTruthy();
  });

  it("narrows the list to a stat chip's files and lets go on a second press", async () => {
    renderSidebar();
    await screen.findByText("Phase 1 · 데이터");
    fireEvent.click(screen.getByRole("button", { name: /의도 미상 1/ }));
    expect(screen.getAllByRole("button", { name: /\.ts\s*src$/ }).map((button) => button.textContent)).toEqual(["c.tssrc"]);
    fireEvent.click(screen.getByRole("button", { name: /의도 미상 1/ }));
    expect(screen.getByText("Phase 1 · 데이터")).toBeTruthy();
  });

  it("reads the whole branch from where it left its root when 브랜치 전체 is picked", async () => {
    renderSidebar();
    await screen.findByText("Phase 1 · 데이터");
    fireEvent.click(screen.getByRole("button", { name: "브랜치 전체" }));
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith("/api/intent-diff?"));
    expect(urls).toEqual(["/api/intent-diff?path=%2Fr&base=HEAD", "/api/intent-diff?path=%2Fr"]);
  });

  it("lets go of a stat chip from its ✕ and when the view changes", async () => {
    renderSidebar();
    await screen.findByText("Phase 1 · 데이터");
    fireEvent.click(screen.getByRole("button", { name: /의도 미상 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "의도 미상 필터 풀기" }));
    expect(screen.getByText("Phase 1 · 데이터")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /의도 미상 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "기능 지도" }));
    expect(screen.getByText("import 연결 없음")).toBeTruthy();
  });
});
