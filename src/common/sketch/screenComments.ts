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

export interface ScreenLine {
  arrowId: string;
  simulatorId: string;
  /** The session the comments go to. */
  receiver: string;
  device: string;
  /** null until a person picks the simulator. */
  udid: string | null;
  /** The work written on the line; null without any. */
  task: string | null;
}

/** Every arrow that joins a simulator to a session, or to an agent holding one, whichever way it was drawn. */
export function screenLinesOf(items: readonly SketchItem[]): ScreenLine[] {
  const drawn = new Map(items.map((item) => [item.id, item]));
  return items.flatMap((item): ScreenLine[] => {
    if (item.kind !== "arrow" || !item.from || !item.to) return [];
    const [from, to] = [drawn.get(item.from), drawn.get(item.to)];
    const [simulator, target, targetId] = from?.kind === "simulator" ? [from, to, item.to] : [to, from, item.from];
    if (simulator?.kind !== "simulator") return [];
    // An end that is no drawing is a session box.
    const receiver = !target ? targetId : target.kind === "agent" ? target.sessionId : null;
    return receiver ? [{ arrowId: item.id, simulatorId: simulator.id, receiver, device: simulator.device?.name ?? "시뮬레이터", udid: simulator.device?.udid ?? null, task: item.prompt ?? null }] : [];
  });
}

/** The newest line of a simulator, the only one that counts. */
export function screenLineOf(simulatorId: string, items: readonly SketchItem[]): ScreenLine | null {
  return screenLinesOf(items).findLast((line) => line.simulatorId === simulatorId) ?? null;
}

/** The session a screen's comments go to: the other end of its newest line. */
export function receiverOf(simulatorId: string, items: readonly SketchItem[]): string | null {
  return screenLineOf(simulatorId, items)?.receiver ?? null;
}

/** Joins a simulator and a session with this arrow in place of the simulator's other lines; an arrow that was there keeps its work. The same items when the two boxes are not such a pair. */
export function joinScreen(items: SketchItem[], a: string, b: string, arrowId: string): SketchItem[] {
  const before = items.find((item) => item.id === arrowId);
  const prompt = before?.kind === "arrow" ? before.prompt : undefined;
  const arrow: SketchItem = { kind: "arrow", id: arrowId, color: "ink", x1: 0, y1: 0, x2: 0, y2: 0, from: a, to: b, ...(prompt ? { prompt } : {}) };
  const others = items.filter((item) => item.id !== arrowId);
  const line = screenLinesOf([...others, arrow]).find((entry) => entry.arrowId === arrowId);
  if (!line) return items;
  const replaced = new Set(screenLinesOf(others).flatMap((entry) => (entry.simulatorId === line.simulatorId ? [entry.arrowId] : [])));
  return [...others.filter((item) => !replaced.has(item.id)), arrow];
}

/** What the session gets when a person hands it work on a simulator's line. */
export function screenTaskText({ device, udid }: Pick<ScreenLine, "device" | "udid">, task: string): string {
  const look = udid ? ` 지금 화면은 \`xcrun simctl io ${udid} screenshot <파일 경로>\`로 찍어 볼 수 있어요.` : "";
  return `[sia] 사람이 캔버스에서 ${device} 시뮬레이터를 이 세션에 잇고 아래 일을 맡겼어요. 앞서 이 시뮬레이터로 맡은 일이 있으면 아래 내용으로 바꿔 주세요.${look}\n\n${task.trim()}`;
}

/** A message about the screen, led by the work its line handed over, so the session judges it by that work. */
export function withScreenTask(task: string | null, message: string): string {
  return task ? `이 시뮬레이터로 맡은 일: ${task}\n\n${message}` : message;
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
