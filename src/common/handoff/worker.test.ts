import { describe, expect, it } from "vitest";
import {
  HANDOFF_COMMAND,
  WORKER_HANDOFF_PERCENT,
  continueText,
  handoffPathOf,
  handoffPercentOf,
  handoffStateLabel,
} from "./worker";

describe("worker handoff text", () => {
  it("reads the document path from the last line of the handoff answer", () => {
    expect(handoffPathOf("문서를 남겼어요.\n\nHANDOFF: /repo/docs/a/b/handoff.md\n")).toBe("/repo/docs/a/b/handoff.md");
  });

  it("finds no path when the last line is not the path line", () => {
    expect(handoffPathOf("HANDOFF: /repo/handoff.md\n이어서 할게요")).toBeNull();
    expect(handoffPathOf("문서를 남겼어요.")).toBeNull();
    expect(handoffPathOf(null)).toBeNull();
  });

  it("refuses a relative path", () => {
    expect(handoffPathOf("HANDOFF: docs/handoff.md")).toBeNull();
  });

  it("writes the fresh session's first message with the document path", () => {
    expect(continueText("/tmp/handoff.md")).toBe("[sia] 지난 세션이 길어져 이어서 진행합니다. /tmp/handoff.md를 읽고 이어서 진행하세요.");
  });

  it("sends /handoff with the fixed focus", () => {
    expect(HANDOFF_COMMAND).toBe("/handoff 지금 하던 작업을 이어서 진행");
  });

  it("hands off at 85% unless the environment lowers it", () => {
    expect(WORKER_HANDOFF_PERCENT).toBe(85);
    expect(handoffPercentOf(undefined)).toBe(85);
    expect(handoffPercentOf("5")).toBe(5);
    expect(handoffPercentOf("abc")).toBe(85);
    expect(handoffPercentOf("0")).toBe(85);
  });

  it("labels the card while handing off and after a failure", () => {
    expect(handoffStateLabel({ phase: "handing-off" })).toBe("넘기는 중 · handoff 문서 작성");
    expect(handoffStateLabel({ phase: "failed", reason: "no-path-line" })).toBe("넘기기 실패 · 경로 줄 없음 · 이 세션을 계속 씁니다");
    expect(handoffStateLabel({ phase: "failed", reason: "launch-failed" })).toBe("넘기기 실패 · 새 세션 시작 실패 · 이 세션을 계속 씁니다");
  });
});
