import type { SessionContext } from "@/common/runner/types";

const tokenCount = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 0 });

/** The context share with its tokens, and a tooltip that says the share is measured against the compaction window. */
export function contextLabel({ percent, tokens, windowSize }: SessionContext): { text: string; title: string } {
  // "K" is read 케이 and takes 예요; "M" is read 엠 and takes 이에요.
  const countWithEnding = (count: number) => `${tokenCount.format(count)}${tokenCount.format(count).endsWith("M") ? "이에요" : "예요"}`;
  return {
    text: [`${percent}%`, ...(tokens !== null ? [tokenCount.format(tokens)] : [])].join(" · "),
    title: [
      `자동 압축 기준으로 ${percent}% 찼어요.`,
      ...(tokens !== null ? [`마지막 답의 입력 토큰은 ${countWithEnding(tokens)}.`] : []),
      ...(windowSize !== null ? [`모델 창은 ${countWithEnding(windowSize)}.`, "터미널 상태줄은 모델 창으로 나눠서 숫자가 달라요."] : []),
    ].join(" "),
  };
}
