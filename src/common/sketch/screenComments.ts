import type { ScreenComment, SketchItem, SketchPoint } from "./types";

export type ScreenArea = Pick<ScreenComment, "x" | "y" | "w" | "h">;

/** A drag shorter than this share of the screen both ways is a press. */
const POINT_REACH = 0.02;

const onScreen = (share: number) => Math.min(1, Math.max(0, share));

/** What a press and its release on a screen point at, in shares of the screen's size. */
export function areaBetween(start: SketchPoint, end: SketchPoint): ScreenArea {
  const from = { x: onScreen(start.x), y: onScreen(start.y) };
  const to = { x: onScreen(end.x), y: onScreen(end.y) };
  const w = Math.abs(to.x - from.x);
  const h = Math.abs(to.y - from.y);
  if (w < POINT_REACH && h < POINT_REACH) return { ...from, w: 0, h: 0 };
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w, h };
}

/** The comments with this one added or changed; a blank one is not kept, and one with new words is unsent again. */
export function saveComment(comments: readonly ScreenComment[], comment: ScreenComment): ScreenComment[] {
  const text = comment.text.trim();
  const before = comments.find((entry) => entry.id === comment.id);
  if (text === "") return comments.filter((entry) => entry.id !== comment.id);
  const next = { ...comment, text, sent: before?.text === text && before.sent };
  return before ? comments.map((entry) => (entry.id === comment.id ? next : entry)) : [...comments, next];
}

/** The session a screen's comments go to: the other end of its newest arrow that joins a session or an agent holding one. */
export function receiverOf(simulatorId: string, items: readonly SketchItem[]): string | null {
  const drawn = new Map(items.map((item) => [item.id, item]));
  const joined = items.flatMap((item): string[] => {
    if (item.kind !== "arrow" || !item.from || !item.to) return [];
    const other = item.from === simulatorId ? item.to : item.to === simulatorId ? item.from : null;
    if (other === null) return [];
    const target = drawn.get(other);
    // An end that is no drawing is a session box.
    if (!target) return [other];
    return target.kind === "agent" && target.sessionId ? [target.sessionId] : [];
  });
  return joined.at(-1) ?? null;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

function placeOf({ x, y, w, h }: ScreenArea): string {
  const at = `왼쪽에서 ${percent(x)}, 위에서 ${percent(y)}`;
  return w > 0 || h > 0 ? `${at}부터 가로 ${percent(w)}, 세로 ${percent(h)} 영역` : `${at} 지점`;
}

/** One message with every comment; `crop` is the path of the comment's close-up. */
export function commentMessage(device: string, entries: ReadonlyArray<{ comment: ScreenComment; crop: string }>): string {
  const screens = [...new Set(entries.map(({ comment }) => comment.frame.path))];
  const numbered = entries.map((entry, index) => ({ ...entry, number: index + 1 }));
  const blocks = screens.flatMap((path) => [
    `전체 화면: ${path}`,
    ...numbered
      .filter(({ comment }) => comment.frame.path === path)
      .map(({ comment, crop, number }) => `${number}. ${comment.text}\n위치: ${placeOf(comment)}\n가까이 본 이미지: ${crop}`),
  ]);
  return [`${device} 화면에 남긴 코멘트 ${entries.length}개예요. 이미지를 열어 보고 고쳐 주세요.`, ...blocks].join("\n\n");
}

/** A comment changed while the message was on its way stays unsent. */
export function markSent(comments: readonly ScreenComment[], sent: readonly ScreenComment[]): ScreenComment[] {
  return comments.map((comment) => (sent.some((entry) => entry.id === comment.id && entry.text === comment.text) ? { ...comment, sent: true } : comment));
}
