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
});
