import { describe, expect, it } from "vitest";
import { askOutcomeOf } from "./askRun.ts";

describe("askOutcomeOf", () => {
  it("takes the final answer from claude's JSON result", () => {
    expect(askOutcomeOf(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "결제일부터 7일이에요." }))).toEqual({ ok: true, text: "결제일부터 7일이에요." });
  });

  it("finds the result inside the list of messages newer claude versions print", () => {
    const printed = JSON.stringify([{ type: "system", subtype: "init" }, { type: "assistant", message: {} }, { type: "result", subtype: "success", is_error: false, result: "2" }]);
    expect(askOutcomeOf(printed)).toEqual({ ok: true, text: "2" });
  });

  it("reports an error result, and output that is not a result at all", () => {
    expect(askOutcomeOf(JSON.stringify({ type: "result", is_error: true, result: "Prompt is too long" }))).toEqual({ ok: false, error: "Prompt is too long" });
    expect(askOutcomeOf("not json")).toEqual({ ok: false, error: "claude가 읽을 수 없는 답을 냈어요." });
  });
});
