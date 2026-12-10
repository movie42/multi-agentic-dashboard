import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorkingFile } from "@/common/gitGraph/types";
import { ChangeList } from "./ChangeList";

const files: WorkingFile[] = [
  { path: "src/a.ts", from: null, state: "staged", status: "M" },
  { path: "src/a.ts", from: null, state: "unstaged", status: "M" },
  { path: "src/new.ts", from: null, state: "untracked", status: "?" },
];

describe("ChangeList ('파일 순서')", () => {
  it("groups files by index state and stages or unstages a whole group", () => {
    const onStage = vi.fn();
    render(<ChangeList root="/r" files={files} onOpenDiff={vi.fn()} onStage={onStage} />);
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent?.replace(/모두.*/, ""))).toEqual(["스테이지된 변경 1", "변경 1", "새 파일 1"]);
    fireEvent.click(screen.getByRole("button", { name: "모두 스테이지 취소" }));
    expect(onStage).toHaveBeenCalledWith(["src/a.ts"], "unstage");
  });

  it("opens the file's diff with its absolute path", () => {
    const onOpenDiff = vi.fn();
    render(<ChangeList root="/r" files={files.slice(2)} onOpenDiff={onOpenDiff} onStage={vi.fn()} />);
    fireEvent.click(screen.getByText("new.ts"));
    expect(onOpenDiff).toHaveBeenCalledWith("/r/src/new.ts");
  });
});
