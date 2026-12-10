import { describe, expect, it } from "vitest";
import { BUILTIN_TEMPLATE_PREFIX } from "../templates/types";
import { DEFAULT_ASSIGNMENTS, FLOW_TEMPLATE_ID } from "./assignment";
import { botOf, siaTemplate } from "./types";

describe("assignment table", () => {
  it("points the default at the built-in flow template and starts nothing without approval", () => {
    expect(FLOW_TEMPLATE_ID).toBe(`${BUILTIN_TEMPLATE_PREFIX}flow`);
    expect(Object.values(DEFAULT_ASSIGNMENTS).every((entry) => !entry.autoStart)).toBe(true);
  });

  it("falls back to the default for a broken entry and never auto-starts work nobody is given", () => {
    const bot = botOf({ ...siaTemplate(0), assignments: { ...DEFAULT_ASSIGNMENTS, bug: { mode: "template", templateId: "" }, human: { mode: "none", templateId: null, autoStart: true }, review: { mode: "worker", templateId: "x", autoStart: true } } });
    expect(bot?.assignments.bug).toEqual(DEFAULT_ASSIGNMENTS.bug);
    expect(bot?.assignments.human.autoStart).toBe(false);
    expect(bot?.assignments.review).toEqual({ mode: "worker", templateId: null, autoStart: true });
  });
});
