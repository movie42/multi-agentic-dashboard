import { describe, expect, it } from "vitest";
import { handoffText } from "../../src/common/bots/thread.ts";
import { recentExchanges } from "./handoff.ts";

const user = (content: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ type: "user", message: { role: "user", content }, ...extra });
const assistant = (text: string) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
const toolUse = () => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t", name: "Read", input: {} }] } });
const toolResult = () => user([{ type: "tool_result", tool_use_id: "t", content: "file body" }]);

describe("recentExchanges", () => {
  it("keeps the last exchanges, each message with the bot's final answer to it", () => {
    const lines = [
      user("첫 질문"),
      assistant("첫 답"),
      user("둘째 질문"),
      assistant("읽어 볼게요"),
      toolUse(),
      toolResult(),
      assistant("둘째 답"),
    ].join("\n");
    expect(recentExchanges(lines, "sia", 1)).toBe("- 사람: 둘째 질문\n  sia: 둘째 답");
    expect(recentExchanges(lines, "sia", 5)).toBe("- 사람: 첫 질문\n  sia: 첫 답\n- 사람: 둘째 질문\n  sia: 둘째 답");
  });

  it("labels daemon messages by their first line and unwraps an earlier handoff to the message it carried", () => {
    const lines = [
      user("[Agent Control] Time for your hourly check (오후 2:00).\n\nWhat to read…"),
      assistant("정리했어요"),
      user(handoffText("wake", { kind: "excerpt", text: "- 사람: 옛날" }, "다시 왔어")),
      assistant("네"),
      user(handoffText("context", { kind: "excerpt", text: "- 사람: 옛날" }, null)),
      assistant("이어서 할게요"),
    ].join("\n");
    expect(recentExchanges(lines, "sia", 5)).toBe(
      "- Agent Control: [Agent Control] Time for your hourly check (오후 2:00).\n  sia: 정리했어요\n- 사람: 다시 왔어\n  sia: 네",
    );
  });

  it("clips long messages and answers, and skips meta lines and broken lines", () => {
    const lines = [user("가".repeat(500)), user("숨김", { isMeta: true }), "{broken", assistant("나".repeat(900))].join("\n");
    const [said, answer] = recentExchanges(lines, "sia", 5).split("\n");
    expect(said).toBe(`- 사람: ${"가".repeat(300)}…`);
    expect(answer).toBe(`  sia: ${"나".repeat(400)}…`);
  });

  it("is empty for a transcript with nobody talking", () => {
    expect(recentExchanges("", "sia", 5)).toBe("");
  });
});
