import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLES } from "@/common/roles/roles";
import type { SketchAgent } from "@/common/sketch/types";
import { AgentInspector } from "./AgentInspector";

const agent: SketchAgent = { kind: "agent", id: "a", x: 0, y: 0, w: 200, h: 140, color: "ink", shape: "parallelogram", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: null, cwd: "/repo" };

describe("AgentInspector", () => {
  it("shows 자동 with the role's own defaults", () => {
    render(<AgentInspector item={agent} roles={DEFAULT_ROLES} onChange={vi.fn()} />);
    expect((screen.getByRole("combobox", { name: "역할" }) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe("자동 · 리뷰");
    expect((screen.getByRole("combobox", { name: "모델" }) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe("자동 · sonnet");
  });

  it("overrides the model and the effort for this agent only", () => {
    const onChange = vi.fn();
    render(<AgentInspector item={agent} roles={DEFAULT_ROLES} onChange={onChange} />);
    fireEvent.change(screen.getByRole("combobox", { name: "모델" }), { target: { value: "fable" } });
    expect(onChange).toHaveBeenLastCalledWith({ model: "fable" });
    fireEvent.change(screen.getByRole("combobox", { name: "추론 강도" }), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ effort: null });
  });

  it("changes the shape, and the role follows it while the role is 자동", () => {
    const onChange = vi.fn();
    render(<AgentInspector item={agent} roles={DEFAULT_ROLES} onChange={onChange} />);
    fireEvent.change(screen.getByRole("combobox", { name: "모양" }), { target: { value: "cylinder" } });
    expect(onChange).toHaveBeenLastCalledWith({ shape: "cylinder" });
  });
});
