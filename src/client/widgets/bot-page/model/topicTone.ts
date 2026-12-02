/** The canvas swatch hues a keyword can be coloured with; gray is left for 기타. */
export const TOPIC_TONES = ["red", "orange", "yellow", "green", "teal", "blue", "violet"] as const;

export type TopicTone = (typeof TOPIC_TONES)[number];

/** The tone a keyword always gets, read from the keyword itself so it stays the same across days and screens. */
export function topicTone(key: string): TopicTone {
  const hash = [...key].reduce((sum, char) => (Math.imul(sum, 31) + (char.codePointAt(0) ?? 0)) | 0, 7);
  return TOPIC_TONES[Math.abs(hash) % TOPIC_TONES.length] ?? "blue";
}
