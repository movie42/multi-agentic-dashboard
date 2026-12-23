import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FocusPicker } from "./FocusPicker";

const projects = [
  { repo: "shop", worktrees: [{ worktreeId: "/p/shop", name: "shop" }, { worktreeId: "/p/shop-a", name: "shop-a" }] },
  { repo: "blog", worktrees: [{ worktreeId: "/p/blog", name: "blog" }] },
];

const setup = (focused: { repos?: string[]; worktreeIds?: string[] } = {}) => {
  const onToggleProject = vi.fn();
  const onToggleWorktree = vi.fn();
  render(
    <FocusPicker
      projects={projects}
      focusedRepos={focused.repos ?? []}
      focusedWorktreeIds={focused.worktreeIds ?? []}
      onToggleProject={onToggleProject}
      onToggleWorktree={onToggleWorktree}
    />,
  );
  return { onToggleProject, onToggleWorktree };
};

describe("FocusPicker", () => {
  it("lists every project with its worktrees and toggles the one checked", () => {
    const { onToggleProject, onToggleWorktree } = setup();
    fireEvent.click(screen.getByRole("button", { name: "포커스" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "shop-a" }));
    expect(onToggleWorktree).toHaveBeenCalledWith("/p/shop-a");
    fireEvent.click(screen.getByRole("checkbox", { name: "blog 프로젝트 전체" }));
    expect(onToggleProject).toHaveBeenCalledWith("blog");
  });

  it("counts what is in focus on its button and checks it in the list", () => {
    setup({ repos: ["blog"], worktreeIds: ["/p/shop-a"] });
    fireEvent.click(screen.getByRole("button", { name: "포커스 2" }));
    expect(screen.getByRole("checkbox", { name: "shop-a" })).toHaveProperty("checked", true);
    expect(screen.getByRole("checkbox", { name: "shop" })).toHaveProperty("checked", false);
  });

  describe("search", () => {
    const open = () => {
      setup();
      fireEvent.click(screen.getByRole("button", { name: "포커스" }));
      return screen.getByRole("searchbox", { name: "프로젝트, 워크트리 찾기" });
    };
    const names = () => screen.queryAllByRole("checkbox").map((box) => box.getAttribute("aria-label"));

    it("is ready to type in, and a project's name keeps the project with all its worktrees", () => {
      const input = open();
      expect(document.activeElement).toBe(input);
      fireEvent.change(input, { target: { value: " SHOP " } });
      expect(names()).toEqual(["shop 프로젝트 전체", "shop", "shop-a"]);
    });

    it("keeps only the worktree typed, under its project", () => {
      fireEvent.change(open(), { target: { value: "shop-a" } });
      expect(names()).toEqual(["shop 프로젝트 전체", "shop-a"]);
    });

    it("says so when nothing matches", () => {
      fireEvent.change(open(), { target: { value: "없는것" } });
      expect(names()).toEqual([]);
      expect(screen.getByText("맞는 프로젝트가 없어요")).toBeTruthy();
    });
  });
});
