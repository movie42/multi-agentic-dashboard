import { describe, expect, it } from "vitest";
import type { ActivityStep } from "@/common/sessions/types";
import { waitingCardIds } from "./waitingAsk";

const card = (id: string, answered = false): ActivityStep => ({
  kind: "ui",
  id,
  at: null,
  surfaceId: id,
  messages: [],
  status: "ok",
  action: answered ? { surfaceId: id, name: "choose", context: {} } : null,
});
const prompt = (id: string, queued = false): ActivityStep => ({ kind: "prompt", id, at: null, text: "말", ...(queued ? { queued: true } : {}) });
const text = (id: string): ActivityStep => ({ kind: "text", id, at: null, text: "답" });

describe("waitingCardIds", () => {
  it("counts an unanswered card after the person's last message as waiting", () => {
    expect([...waitingCardIds([prompt("p"), text("t"), card("c")])]).toEqual(["c"]);
  });

  it("leaves an answered card out", () => {
    expect([...waitingCardIds([prompt("p"), card("c", true)])]).toEqual([]);
  });

  it("leaves out a card the person moved past by typing instead", () => {
    expect([...waitingCardIds([card("c"), prompt("p"), text("t")])]).toEqual([]);
  });

  it("still waits while the person's next message is only queued", () => {
    expect([...waitingCardIds([card("c"), prompt("q", true)])]).toEqual(["c"]);
  });
});
