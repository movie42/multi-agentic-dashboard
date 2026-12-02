import { describe, expect, it } from "vitest";
import { TOPIC_TONES, topicTone } from "./topicTone";

const KEYWORDS = ["keyword:maestro", "keyword:대시보드", "keyword:토스", "keyword:팝업비율", "keyword:팝업", "keyword:ga", "keyword:u+", "keyword:mis"];

describe("topicTone", () => {
  it("gives a keyword the same tone every time", () => {
    expect(KEYWORDS.map(topicTone)).toEqual(KEYWORDS.map(topicTone));
  });

  it("picks one of the topic tones", () => {
    KEYWORDS.forEach((key) => expect(TOPIC_TONES).toContain(topicTone(key)));
  });

  it("spreads the keywords of one day over several tones", () => {
    expect(new Set(KEYWORDS.map(topicTone)).size).toBeGreaterThanOrEqual(5);
  });
});
