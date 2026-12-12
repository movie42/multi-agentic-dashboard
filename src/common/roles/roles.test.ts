import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES, harnessOf, resolveAgent, roleIdForShape } from "./roles";

describe("agent roles", () => {
  it("gives every flowchart shape its role and the decor shapes none", () => {
    expect(roleIdForShape("rect")).toBe("develop");
    expect(roleIdForShape("diamond")).toBe("test");
    expect(roleIdForShape("terminal")).toBe("conduct");
    expect(roleIdForShape("parallelogram")).toBe("review");
    expect(roleIdForShape("cylinder")).toBe("record");
    expect(roleIdForShape("document")).toBe("plan");
    expect(roleIdForShape("star")).toBe("free");
  });

  it("resolves an automatic model and effort to the role's defaults", () => {
    expect(resolveAgent(DEFAULT_ROLES, { shape: "parallelogram", role: null, model: null, effort: null })).toMatchObject({ role: { id: "review" }, model: "sonnet", effort: "medium" });
  });

  it("keeps a model, effort and role the person chose over the defaults", () => {
    expect(resolveAgent(DEFAULT_ROLES, { shape: "rect", role: "plan", model: "fable", effort: "max" })).toMatchObject({ role: { id: "plan" }, model: "fable", effort: "max" });
  });

  it("falls back to the shape's role when the chosen role was deleted", () => {
    expect(resolveAgent(DEFAULT_ROLES, { shape: "rect", role: "gone", model: null, effort: null }).role.id).toBe("develop");
  });

  it("writes the persona, the role's rules and its skills into the harness", () => {
    const review = DEFAULT_ROLES.find((role) => role.id === "review");
    if (!review) throw new Error("review role missing");
    const harness = harnessOf(review, "보안 전문가");
    expect(harness).toContain("보안 전문가");
    expect(harness).toContain(review.harness);
    expect(harness).toContain("/interrogate");
  });

  it("leaves the harness empty for a decor shape with no persona", () => {
    const free = DEFAULT_ROLES.find((role) => role.id === "free");
    if (!free) throw new Error("free role missing");
    expect(harnessOf(free, null)).toBe("");
  });
});
