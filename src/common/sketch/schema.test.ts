import { describe, expect, it } from "vitest";
import { sketchItemSchema, sketchItemsSchema } from "./schema";

const box = { x: 0, y: 0, w: 160, h: 100, color: "ink" };

describe("sketch schema", () => {
  it("keeps an agent's shape, role, prompt, model and session", () => {
    const agent = { kind: "agent", id: "g", ...box, shape: "diamond", role: null, persona: null, prompt: "테스트 돌려", model: null, effort: "high", sessionId: "s1" };
    expect(sketchItemSchema.parse(agent)).toEqual(agent);
  });

  it("rejects an agent shape outside the list", () => {
    const agent = { kind: "agent", id: "g", ...box, shape: "heart", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: null };
    expect(sketchItemSchema.safeParse(agent).success).toBe(false);
  });

  it("stores a secret note's key names only and refuses a value", () => {
    expect(sketchItemSchema.parse({ kind: "secret", id: "k", ...box, keys: ["API_TOKEN", "DB_PASSWORD"] })).toMatchObject({ keys: ["API_TOKEN", "DB_PASSWORD"] });
    expect(sketchItemSchema.safeParse({ kind: "secret", id: "k", ...box, keys: ["API_TOKEN=abc"] }).success).toBe(false);
  });

  it("keeps a section's title and an arrow's attached ends and label", () => {
    expect(sketchItemSchema.parse({ kind: "section", id: "sec", ...box, title: "결제" })).toMatchObject({ title: "결제" });
    const arrow = { kind: "arrow", id: "a", x1: 0, y1: 0, x2: 10, y2: 10, color: "ink", from: "n", to: "g", label: "통과" };
    expect(sketchItemSchema.parse(arrow)).toEqual(arrow);
  });

  it("reads a file written before agents existed", () => {
    const old = { boards: { ":all": [{ kind: "arrow", id: "a", x1: 0, y1: 0, x2: 10, y2: 10, color: "ink" }, { kind: "rect", id: "r", ...box }] } };
    for (const items of Object.values(old.boards)) expect(sketchItemsSchema.parse(items)).toEqual(items);
  });
});
