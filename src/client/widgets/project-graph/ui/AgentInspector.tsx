"use client";

import { AGENT_EFFORTS, AGENT_MODELS, AGENT_SHAPES, resolveAgent, SHAPE_NAME, type AgentRole } from "@/common/roles/roles";
import type { SketchAgent } from "@/common/sketch/types";

export type AgentPatch = Partial<Pick<SketchAgent, "shape" | "role" | "persona" | "model" | "effort">>;

interface AgentInspectorProps {
  item: SketchAgent;
  roles: readonly AgentRole[];
  onChange: (patch: AgentPatch) => void;
}

const FIELD = "flex flex-col gap-1 text-[11px] font-semibold text-muted";
const CONTROL = "rounded-[6px] bg-tint px-2 py-1 text-[12px] font-normal text-fg";

/** One agent's own choices; each one left at 자동 follows the role table. */
export function AgentInspector({ item, roles, onChange }: AgentInspectorProps) {
  const auto = resolveAgent(roles, { ...item, role: null, model: null, effort: null });
  const { role } = resolveAgent(roles, item);
  return (
    <div data-sketch-ui className="flex w-64 flex-col gap-2.5 rounded-[12px] bg-bg p-3 shadow-[0_16px_40px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]">
      <p className="text-[12px] font-semibold text-fg">에이전트{item.sessionId ? " · 다음 시작부터 반영" : ""}</p>
      <label className={FIELD}>
        모양
        <select aria-label="모양" value={item.shape} onChange={(event) => onChange({ shape: AGENT_SHAPES.find((shape) => shape === event.target.value) ?? item.shape })} className={CONTROL}>
          {AGENT_SHAPES.map((shape) => (
            <option key={shape} value={shape}>
              {SHAPE_NAME[shape]}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD}>
        역할
        <select aria-label="역할" value={item.role ?? ""} onChange={(event) => onChange({ role: event.target.value || null })} className={CONTROL}>
          <option value="">자동 · {auto.role.name}</option>
          {roles.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD}>
        페르소나
        <textarea
          aria-label="페르소나"
          rows={2}
          value={item.persona ?? ""}
          placeholder={role.persona || "역할 표의 페르소나를 써요"}
          onChange={(event) => onChange({ persona: event.target.value || null })}
          className={`${CONTROL} resize-none`}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={FIELD}>
          모델
          <select aria-label="모델" value={item.model ?? ""} onChange={(event) => onChange({ model: AGENT_MODELS.find((model) => model === event.target.value) ?? null })} className={CONTROL}>
            <option value="">자동 · {auto.model}</option>
            {AGENT_MODELS.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          추론 강도
          <select aria-label="추론 강도" value={item.effort ?? ""} onChange={(event) => onChange({ effort: AGENT_EFFORTS.find((effort) => effort === event.target.value) ?? null })} className={CONTROL}>
            <option value="">자동 · {auto.effort}</option>
            {AGENT_EFFORTS.map((effort) => (
              <option key={effort} value={effort}>
                {effort}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
