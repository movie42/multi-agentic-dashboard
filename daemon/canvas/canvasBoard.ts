import { SKETCH_TEXT_LIMIT } from "../../src/common/sketch/schema.ts";
import type { SketchAgent, SketchItem } from "../../src/common/sketch/types.ts";
import { inputsOf, outputsOf } from "../../src/common/sketch/wiring.ts";

type Boards = Record<string, SketchItem[]>;

export function agentOf(boards: Boards, sessionId: string): { key: string; agent: SketchAgent } | null {
  const found = Object.entries(boards).flatMap(([key, items]) => {
    const agent = items.find((item): item is SketchAgent => item.kind === "agent" && item.sessionId === sessionId);
    return agent ? [{ key, agent }] : [];
  });
  return found[0] ?? null;
}

/** The boards with the session's last answer written into every note its agent points at; null when nothing changes. */
export function writeAnswer(boards: Boards, sessionId: string, answer: string, now: number): Boards | null {
  const found = agentOf(boards, sessionId);
  const items = found ? boards[found.key] : undefined;
  if (!found || !items) return null;
  const targets = new Set(outputsOf(found.agent.id, items));
  if (targets.size === 0) return null;
  const text = answer.trim().slice(0, SKETCH_TEXT_LIMIT);
  return { ...boards, [found.key]: items.map((item) => (item.kind === "note" && targets.has(item.id) ? { ...item, text, answeredAt: now } : item)) };
}

/** What read_canvas shows a session: its own request, the notes linked to it and its secret names; null for a session no canvas holds. */
export function canvasText(boards: Boards, sessionId: string): string | null {
  const found = agentOf(boards, sessionId);
  const items = found ? boards[found.key] : undefined;
  if (!found || !items) return null;
  const inputs = inputsOf(found.agent.id, items);
  const answersTo = outputsOf(found.agent.id, items).length;
  return [
    `맡은 일: ${found.agent.prompt.trim() || "(없음)"}`,
    inputs.texts.length > 0 ? `이어진 메모:\n${inputs.texts.map((input) => `- ${input.text}`).join("\n")}` : "이어진 메모: 없음",
    inputs.secrets.length > 0
      ? `환경 변수로 받은 비밀 값 이름: ${inputs.secrets.flatMap((secret) => secret.keys).join(", ")}`
      : "",
    answersTo > 0 ? `턴을 끝내면 마지막 답이 캔버스 메모 ${answersTo}개에 써져요.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
