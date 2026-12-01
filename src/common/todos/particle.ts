/** 구현으로 · 버그로 · In Review로: 으로 after a Hangul final consonant other than ㄹ, 로 otherwise. */
export function withRo(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}로`;
  const final = code % 28;
  return `${word}${final === 0 || final === 8 ? "로" : "으로"}`;
}
