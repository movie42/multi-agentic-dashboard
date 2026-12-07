import { describe, expect, it } from "vitest";
import { contextLabel } from "./contextLabel";

describe("contextLabel", () => {
  it("shows the share with the tokens used, and names what the share is measured against", () => {
    const label = contextLabel({ percent: 44, tokens: 175_943, windowSize: 1_000_000 });
    expect(label.text).toBe("44% · 176K");
    expect(label.title).toBe("자동 압축 기준으로 44% 찼어요. 마지막 답의 입력 토큰은 176K예요. 모델 창은 1M이에요. 터미널 상태줄은 모델 창으로 나눠서 숫자가 달라요.");
  });

  it("shows only the share when Claude Code sent no token counts", () => {
    const label = contextLabel({ percent: 12, tokens: null, windowSize: null });
    expect(label.text).toBe("12%");
    expect(label.title).toBe("자동 압축 기준으로 12% 찼어요.");
  });

  it("reads a window in thousands as 케이", () => {
    expect(contextLabel({ percent: 5, tokens: null, windowSize: 200_000 }).title).toContain("모델 창은 200K예요.");
  });
});
