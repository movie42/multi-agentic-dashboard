/** Flowchart shapes first, then the decor shapes that carry no role. */
export const AGENT_SHAPES = ["rect", "diamond", "terminal", "parallelogram", "cylinder", "document", "circle", "star", "hexagon"] as const;
export type AgentShape = (typeof AGENT_SHAPES)[number];

export const AGENT_MODELS = ["fable", "opus", "sonnet", "haiku"] as const;
export type AgentModel = (typeof AGENT_MODELS)[number];

export const AGENT_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type AgentEffort = (typeof AGENT_EFFORTS)[number];

/** How the daemon runs the session: a judge picks one outgoing line, a conductor hands work out. */
export const ROLE_MODES = ["work", "judge", "conductor"] as const;
export type RoleMode = (typeof ROLE_MODES)[number];

export interface AgentRole {
  id: string;
  name: string;
  persona: string;
  /** Rules appended to the session's system prompt. */
  harness: string;
  /** Skill names the session is told to reach for first, without the slash. */
  skills: string[];
  model: AgentModel;
  effort: AgentEffort;
  mode: RoleMode;
}

export const SHAPE_ROLE: Record<AgentShape, string> = {
  rect: "develop",
  diamond: "test",
  terminal: "conduct",
  parallelogram: "review",
  cylinder: "record",
  document: "plan",
  circle: "free",
  star: "free",
  hexagon: "free",
};

export const SHAPE_NAME: Record<AgentShape, string> = {
  rect: "사각형 · 처리",
  diamond: "마름모 · 판단",
  terminal: "둥근 끝 · 시작과 끝",
  parallelogram: "평행사변형 · 입출력",
  cylinder: "원통 · 저장소",
  document: "문서",
  circle: "원",
  star: "별",
  hexagon: "육각형",
};

export const DEFAULT_ROLES: readonly AgentRole[] = [
  {
    id: "develop",
    name: "개발",
    persona: "꼼꼼한 소프트웨어 엔지니어",
    harness: "맡은 기능을 구현한다. 바꾼 동작은 테스트로 증명하고, 테스트를 돌린 결과를 마지막 답에 적는다.",
    skills: ["poteto-mode"],
    model: "opus",
    effort: "high",
    mode: "work",
  },
  {
    id: "test",
    name: "테스트 · QA",
    persona: "결과를 의심하는 QA 엔지니어",
    harness: "앞 단계의 결과를 직접 실행해 확인한다. 재현한 증거 없이 통과라고 판단하지 않는다. poteto-mode의 bug fix 절차와 prove-it-works 원칙을 따른다.",
    skills: ["poteto-mode"],
    model: "sonnet",
    effort: "high",
    mode: "judge",
  },
  {
    id: "conduct",
    name: "지휘자",
    persona: "일을 나누고 결과를 모으는 리드",
    harness: "목표를 단계로 나누고 다른 세션에 맡긴다. poteto-mode의 multi-phase plan 절차를 따른다.",
    skills: ["poteto-mode"],
    model: "opus",
    effort: "high",
    mode: "conductor",
  },
  {
    id: "review",
    name: "리뷰",
    persona: "코드를 읽기만 하는 리뷰어",
    harness: "파일을 고치지 않는다. 읽고 찾은 문제를 근거(파일:줄)와 함께 답한다.",
    skills: ["interrogate"],
    model: "sonnet",
    effort: "medium",
    mode: "work",
  },
  {
    id: "record",
    name: "기록",
    persona: "결과를 정리하는 기록 담당",
    harness: "이어진 세션의 결과를 모아 짧게 정리한다. 정리한 내용만 마지막 답으로 낸다.",
    skills: [],
    model: "haiku",
    effort: "low",
    mode: "work",
  },
  {
    id: "plan",
    name: "기획",
    persona: "코드 전에 모양을 정하는 설계자",
    harness: "구현 전에 요구와 데이터 모양, 경계를 정해 마크다운 문서로 남긴다. 문서 경로를 마지막 답에 적는다.",
    skills: ["architect", "how"],
    model: "opus",
    effort: "high",
    mode: "work",
  },
  { id: "free", name: "역할 없음", persona: "", harness: "", skills: [], model: "opus", effort: "high", mode: "work" },
];

export const roleIdForShape = (shape: AgentShape): string => SHAPE_ROLE[shape];

/** What an agent on the canvas chose; null means 자동, the role's default. */
export interface AgentChoice {
  shape: AgentShape;
  role: string | null;
  model: AgentModel | null;
  effort: AgentEffort | null;
}

export interface ResolvedAgent {
  role: AgentRole;
  model: AgentModel;
  effort: AgentEffort;
}

export function resolveAgent(roles: readonly AgentRole[], agent: AgentChoice): ResolvedAgent {
  const byId = (id: string | null) => (id === null ? undefined : roles.find((role) => role.id === id));
  const role = byId(agent.role) ?? byId(roleIdForShape(agent.shape)) ?? DEFAULT_ROLES[0];
  if (!role) throw new Error("no agent roles");
  return { role, model: agent.model ?? role.model, effort: agent.effort ?? role.effort };
}

/** The text appended to the session's system prompt: who it is, its rules and the skills to use first. */
export function harnessOf(role: AgentRole, persona: string | null): string {
  const who = persona?.trim() || role.persona;
  return [
    who ? `너의 역할: ${who}.` : "",
    role.harness,
    role.skills.length > 0 ? `이 역할은 다음 스킬을 먼저 쓴다: ${role.skills.map((skill) => `/${skill}`).join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
