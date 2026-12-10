import { DEFAULT_ASSIGNMENTS, type AssignmentTable } from "./assignment";
import type { BotPresetId } from "./types";

export interface BotPreset {
  id: BotPresetId;
  label: string;
  /** The new sia's name and id, which the person can still change. */
  name: string;
  botId: string;
  role: string;
  /** Start of the project folder's name her scope takes, among the projects on the board; null for none. */
  projectPrefix: string | null;
  assignments: AssignmentTable;
  /** Whether her timetable starts on; only the Slack-watch sia wakes by herself. */
  triggerOn: boolean;
}

const NONE = { mode: "none", templateId: null, autoStart: false } as const;

const NOTHING: AssignmentTable = { implement: NONE, bug: NONE, review: NONE, research: NONE, docs: NONE, human: NONE };

/** Ready-made sias from the plan's preset table; after making one she is edited like any other. */
export const BOT_PRESETS: readonly BotPreset[] = [
  {
    id: "compose-front",
    label: "컴포즈 프론트 담당",
    name: "컴포즈",
    botId: "compose",
    role: "컴포즈 모바일 주문 앱과 관리자 웹의 구현 · 버그 카드를 맡아요. COMP 키 워크트리에서 일꾼을 열어요.",
    projectPrefix: "compose_mobile_order",
    assignments: DEFAULT_ASSIGNMENTS,
    triggerOn: false,
  },
  {
    id: "dashboard-dev",
    label: "대시보드 개발 담당",
    name: "대시보드",
    botId: "dashboard",
    role: "Agent Control 대시보드의 기능 · 버그를 맡아요. 데몬 재시작과 앱 재설치는 사람에게 넘겨요.",
    projectPrefix: "multi-agentic-dashboard",
    assignments: DEFAULT_ASSIGNMENTS,
    triggerOn: false,
  },
  {
    id: "slack-watch",
    label: "Slack 감시 · 카드 정리 담당",
    name: "Slack 감시",
    botId: "slack",
    role: "감시 목록의 새 글을 읽고 카드를 제안하거나 카드 기록에 요약을 달아요. 코드는 고치지 않아요. 담당이 분명한 카드는 그 시아에게 넘겨요.",
    projectPrefix: null,
    assignments: NOTHING,
    triggerOn: true,
  },
];
