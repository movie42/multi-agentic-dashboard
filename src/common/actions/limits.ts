export const MAX_SESSION_INPUT = 200_000;

export function tooLongMessage(length: number): string | null {
  if (length <= MAX_SESSION_INPUT) return null;
  const count = (value: number) => value.toLocaleString("ko-KR");
  return `보낼 내용이 너무 길어요 (${count(length)}자 / 최대 ${count(MAX_SESSION_INPUT)}자)`;
}
