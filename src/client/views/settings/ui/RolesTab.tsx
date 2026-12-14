"use client";

import { useState } from "react";
import { useRoles } from "@/client/entities/role";
import { AGENT_EFFORTS, AGENT_MODELS, AGENT_SHAPES, DEFAULT_ROLES, SHAPE_NAME, SHAPE_ROLE, type AgentRole } from "@/common/roles/roles";

type SaveStatus = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

const FIELD = "flex flex-col gap-1 text-[12px] font-semibold text-muted";
const CONTROL = "rounded-md bg-bg px-2.5 py-1.5 text-[13px] font-normal text-fg shadow-[inset_0_0_0_1px_var(--hair)] focus:outline-2 focus:outline-fg";
const MODE_NAME: Record<AgentRole["mode"], string> = { work: "작업", judge: "판단", conductor: "지휘" };

const skillsOf = (text: string) =>
  text
    .split(",")
    .map((skill) => skill.trim().replace(/^\//, ""))
    .filter(Boolean);

interface RolesFormProps {
  roles: readonly AgentRole[];
  status: SaveStatus;
  onSave: (roles: AgentRole[]) => void;
}

function RolesForm({ roles, status, onSave }: RolesFormProps) {
  const [draft, setDraft] = useState<AgentRole[]>([...roles]);
  /** Skills are typed as one comma list and read back on save, so a half-typed name is not cut. */
  const [skillText, setSkillText] = useState<Record<string, string>>(Object.fromEntries(roles.map((role) => [role.id, role.skills.join(", ")])));
  const edit = (id: string, change: Partial<AgentRole>) => setDraft((current) => current.map((role) => (role.id === id ? { ...role, ...change } : role)));
  const shapesOf = (id: string) => AGENT_SHAPES.filter((shape) => SHAPE_ROLE[shape] === id).map((shape) => SHAPE_NAME[shape]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft.map((role) => ({ ...role, skills: skillsOf(skillText[role.id] ?? "") })));
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-[13px] text-muted">캔버스 에이전트는 모양으로 역할을 정해요. 에이전트마다 역할 · 페르소나 · 모델을 따로 고르면 그쪽이 먼저예요.</p>
      {draft.map((role) => (
        <fieldset key={role.id} role="group" aria-label={role.name} className="flex flex-col gap-2.5 rounded-[12px] p-4 shadow-[inset_0_0_0_1px_var(--hair)]">
          <div className="flex items-baseline gap-2">
            <input aria-label="이름" value={role.name} onChange={(event) => edit(role.id, { name: event.target.value })} className={`${CONTROL} w-40 font-semibold`} />
            <span className="text-[12px] text-muted">
              {shapesOf(role.id).join(" · ") || "모양 없음"} · {MODE_NAME[role.mode]}
            </span>
          </div>
          <label className={FIELD}>
            페르소나
            <input aria-label="페르소나" value={role.persona} onChange={(event) => edit(role.id, { persona: event.target.value })} className={CONTROL} />
          </label>
          <label className={FIELD}>
            하네스
            <textarea aria-label="하네스" rows={3} value={role.harness} onChange={(event) => edit(role.id, { harness: event.target.value })} className={`${CONTROL} resize-y`} />
          </label>
          <div className="grid grid-cols-[1fr_auto_auto] gap-2">
            <label className={FIELD}>
              스킬
              <input
                aria-label="스킬"
                value={skillText[role.id] ?? ""}
                placeholder="poteto-mode, interrogate"
                onChange={(event) => setSkillText((current) => ({ ...current, [role.id]: event.target.value }))}
                className={CONTROL}
              />
            </label>
            <label className={FIELD}>
              모델
              <select aria-label="모델" value={role.model} onChange={(event) => edit(role.id, { model: AGENT_MODELS.find((model) => model === event.target.value) ?? role.model })} className={CONTROL}>
                {AGENT_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>
            <label className={FIELD}>
              추론 강도
              <select aria-label="추론 강도" value={role.effort} onChange={(event) => edit(role.id, { effort: AGENT_EFFORTS.find((effort) => effort === event.target.value) ?? role.effort })} className={CONTROL}>
                {AGENT_EFFORTS.map((effort) => (
                  <option key={effort} value={effort}>
                    {effort}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
      ))}
      <div className="sticky bottom-4 flex items-center gap-2 self-end rounded-[10px] bg-bg p-1.5 shadow-[0_10px_30px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]">
        {status.kind === "saved" && <span className="px-2 text-[13px] text-muted">저장했어요</span>}
        {status.kind === "error" && <span className="px-2 text-[13px] text-ask">{status.message}</span>}
        <button type="button" onClick={() => onSave([...DEFAULT_ROLES])} className="rounded-md px-3 py-2 text-[14px] font-semibold text-muted hover:bg-tint">
          기본값으로 되돌리기
        </button>
        <button type="submit" disabled={status.kind === "saving"} className="rounded-md bg-fg px-3 py-2 text-[14px] font-semibold text-bg disabled:opacity-50">
          저장
        </button>
      </div>
    </form>
  );
}

/** 설정 → 역할: the app-wide role table canvas agents start from. */
export function RolesTab() {
  const { roles, save } = useRoles();
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const handleSave = (next: AgentRole[]) => {
    setStatus({ kind: "saving" });
    save(next)
      .then(() => setStatus({ kind: "saved" }))
      .catch((error: unknown) => {
        console.warn("[roles] save failed", error);
        setStatus({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      });
  };
  // A table that loads or saves anew starts a fresh draft.
  return <RolesForm key={JSON.stringify(roles)} roles={roles} status={status} onSave={handleSave} />;
}
