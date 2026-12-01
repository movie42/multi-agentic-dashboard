import { describe, expect, it } from "vitest";
import type { ActivityStep } from "@/common/sessions/types";
import { chatMark, followMove } from "./followEnd";

const text = (id: string): ActivityStep => ({ kind: "text", id, at: null, text: "답" });
const said = (id: string, words = "말"): ActivityStep => ({ kind: "prompt", id, at: null, text: words });

describe("followMove", () => {
  const base = chatMark([said("p1"), text("t1")]);

  it("goes to the end on the first draw", () => {
    expect(followMove(null, base, false)).toBe("end");
  });

  it("follows new rows only while the reader is at the end", () => {
    const grown = chatMark([said("p1"), text("t1"), text("t2")]);
    expect(followMove(base, grown, true)).toBe("end");
    expect(followMove(base, grown, false)).toBe("unseen");
  });

  it("stays when nothing was added", () => {
    expect(followMove(base, chatMark([said("p1"), text("t1")]), false)).toBe("stay");
  });

  it("goes to the end when the person sent a message, even from above", () => {
    expect(followMove(base, chatMark([said("p1"), text("t1"), said("p2")]), false)).toBe("end");
  });

  it("does not count a daemon report as the person's message", () => {
    const report = said("r1", "[Agent Control] 세션 abc (/wt)이 할 일을 마치고 보고했어요.");
    expect(followMove(base, chatMark([said("p1"), text("t1"), report]), false)).toBe("unseen");
  });
});
