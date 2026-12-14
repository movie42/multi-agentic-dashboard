import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLES } from "@/common/roles/roles";
import { AgentSetup, NEW_AGENT, setupSpot, type AgentDraft } from "./AgentSetup";

const draft: AgentDraft = { ...NEW_AGENT, shape: "parallelogram" };

const setup = (props: Partial<Parameters<typeof AgentSetup>[0]> = {}) => {
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  render(<AgentSetup initial={draft} roles={DEFAULT_ROLES} mode="create" onSubmit={onSubmit} onCancel={onCancel} {...props} />);
  return { onSubmit, onCancel };
};

const next = () => fireEvent.click(screen.getByRole("button", { name: "다음" }));

describe("AgentSetup", () => {
  it("walks the shape, the role and the model in steps, and makes the agent only at the end", () => {
    const { onSubmit } = setup();
    fireEvent.click(screen.getByRole("radio", { name: "원통 · 저장소" }));
    expect(onSubmit).not.toHaveBeenCalled();
    next();
    fireEvent.change(screen.getByRole("combobox", { name: "역할" }), { target: { value: "review" } });
    next();
    fireEvent.change(screen.getByRole("combobox", { name: "모델" }), { target: { value: "fable" } });
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    expect(onSubmit).toHaveBeenCalledWith({ ...draft, shape: "cylinder", role: "review", model: "fable" });
  });

  it("starts a new session by picking its kind: a default session, 시아 or a template run at once", () => {
    const starts = { onDefault: vi.fn(), onSia: vi.fn(), onTemplate: vi.fn() };
    const { onSubmit } = setup({ starts });
    expect(screen.getByRole("dialog", { name: "새 세션" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^기본 세션/ }));
    fireEvent.click(screen.getByRole("button", { name: /^시아/ }));
    fireEvent.click(screen.getByRole("button", { name: /^템플릿/ }));
    expect([starts.onDefault, starts.onSia, starts.onTemplate].map((start) => start.mock.calls.length)).toEqual([1, 1, 1]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("goes on to the shape, role and model steps when the kind is 에이전트 설정", () => {
    setup({ starts: { onDefault: vi.fn(), onSia: vi.fn(), onTemplate: vi.fn() } });
    expect(screen.queryByRole("radiogroup", { name: "모양" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^에이전트 설정/ }));
    expect(screen.getByRole("radiogroup", { name: "모양" })).toBeTruthy();
  });

  it("offers 시아 and 에이전트 설정 when no worktree is set, and says where the rest are", () => {
    const onSia = vi.fn();
    setup({ starts: { onSia } });
    expect(screen.queryByRole("button", { name: /^기본 세션/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^템플릿/ })).toBeNull();
    expect(screen.getByText("기본 세션과 템플릿은 워크트리나 프로젝트 위에서 열어요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^시아/ }));
    expect(onSia).toHaveBeenCalledTimes(1);
  });

  it("goes straight to the steps for a shape drawn with the agent tool", () => {
    setup();
    expect(screen.getByRole("radiogroup", { name: "모양" })).toBeTruthy();
  });

  it("shows 자동 with the role's own defaults", () => {
    setup();
    next();
    expect((screen.getByRole("combobox", { name: "역할" }) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe("자동 · 리뷰");
    next();
    expect((screen.getByRole("combobox", { name: "모델" }) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe("자동 · sonnet");
  });

  it("jumps to any step from its tab and saves an agent that already exists", () => {
    const { onSubmit } = setup({ mode: "edit" });
    fireEvent.click(screen.getByRole("tab", { name: /모델/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "추론 강도" }), { target: { value: "max" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSubmit).toHaveBeenCalledWith({ ...draft, effort: "max" });
  });

  it("closes without making anything on 취소 or Escape", () => {
    const { onSubmit, onCancel } = setup();
    fireEvent.keyDown(screen.getByRole("radio", { name: "원" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("setupSpot", () => {
  const rect = { x: 100, y: 40, w: 200, h: 100 };

  it("puts the panel right of the agent when it fits on screen", () => {
    expect(setupSpot(rect, { x: 0, y: 0, zoom: 1 }, 1000)).toEqual({ x: 312, y: 40 });
  });

  it("puts it on the left when the right side would run off the canvas", () => {
    expect(setupSpot(rect, { x: 0, y: 0, zoom: 1 }, 500)).toEqual({ x: -212, y: 40 });
  });
});
