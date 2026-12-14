"use client";

import { useState } from "react";
import { AGENT_EFFORTS, AGENT_MODELS, AGENT_SHAPES, resolveAgent, SHAPE_NAME, type AgentRole } from "@/common/roles/roles";
import type { SketchAgent, SketchRect } from "@/common/sketch/types";
import { Outline } from "./AgentShape";

export type AgentDraft = Pick<SketchAgent, "shape" | "role" | "persona" | "model" | "effort">;
export const NEW_AGENT: AgentDraft = { shape: "rect", role: null, persona: null, model: null, effort: null };

/**
 * What the setup panel is open for: a new agent at a canvas spot (from 새 세션, with the worktree it starts in; from the
 * agent tool, without one), an agent shape, or a session card to hold.
 */
export type AgentSetupTarget =
  | { kind: "new"; box: SketchRect; /** From 새 세션: the worktree it starts in, or null where there is none. */ worktreeId?: string | null }
  | { kind: "edit"; itemId: string }
  | { kind: "session"; nodeId: string };

/** The kinds of new session that start at once instead of going through the agent steps; the first two need a worktree. */
export interface SessionStarts {
  onDefault?: () => void;
  onTemplate?: () => void;
  onSia: () => void;
}

interface AgentSetupProps {
  initial: AgentDraft;
  roles: readonly AgentRole[];
  /** `create` ends in 만들기; `edit` can save from any step. */
  mode: "create" | "edit";
  /** Set when the agent already runs a session: the choices apply from its next start. */
  running?: boolean;
  /** Set for 새 세션: the panel first asks what kind of session to start. */
  starts?: SessionStarts;
  onSubmit: (draft: AgentDraft) => void;
  onCancel: () => void;
}

/** The panel's width on screen, in pixels. */
export const SETUP_WIDTH = 300;

/** Where the panel's top-left goes on the canvas: right of the agent, or left when the right side runs off the canvas. */
export function setupSpot(rect: SketchRect, view: { x: number; y: number; zoom: number }, width: number): { x: number; y: number } {
  const gap = 12 / view.zoom;
  const right = rect.x + rect.w + gap;
  const fits = right * view.zoom + view.x + SETUP_WIDTH <= width;
  return { x: fits ? right : rect.x - gap - SETUP_WIDTH / view.zoom, y: rect.y };
}

const STEPS = ["모양", "역할", "모델"] as const;
const FIELD = "flex flex-col gap-1 text-[11px] font-semibold text-muted";
const CONTROL = "rounded-[6px] bg-tint px-2 py-1.5 text-[12px] font-normal text-fg";
const BUTTON = "rounded-[8px] px-3 py-1.5 text-[12px] font-semibold";

/** The agent's choices one step at a time; nothing is placed until the last step. */
export function AgentSetup({ initial, roles, mode, running = false, starts, onSubmit, onCancel }: AgentSetupProps) {
  const [picking, setPicking] = useState(starts !== undefined);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(initial);
  const change = (patch: Partial<AgentDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const auto = resolveAgent(roles, { ...draft, role: null, model: null, effort: null });
  const { role } = resolveAgent(roles, draft);
  const last = step === STEPS.length - 1;
  const title = mode === "create" ? "새 세션" : "에이전트 설정";
  const kinds =
    starts &&
    [
      { label: "기본 세션", hint: "설정 없이 바로 시작해요", run: starts.onDefault },
      { label: "에이전트 설정", hint: "모양 · 역할 · 모델을 정해 캔버스에 놓아요", run: () => setPicking(false) },
      { label: "시아", hint: "다른 세션에 일을 나눠 주는 세션이에요", run: starts.onSia },
      { label: "템플릿", hint: "저장해 둔 세션 구성을 펼쳐요", run: starts.onTemplate },
    ].flatMap(({ run, ...kind }) => (run ? [{ ...kind, run }] : []));
  const needsWorktree = starts !== undefined && (!starts.onDefault || !starts.onTemplate);
  return (
    <div
      data-sketch-ui
      role="dialog"
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className="flex w-[300px] flex-col gap-3 rounded-[12px] bg-bg p-3 shadow-[0_16px_40px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]"
    >
      <p className="text-[12px] font-semibold text-fg">
        {title}
        {running && <span className="font-normal text-muted"> · 다음 시작부터 반영</span>}
      </p>
      {kinds && picking ? (
        <>
          <div className="flex flex-col gap-1">
            {kinds.map((kind) => (
              <button key={kind.label} type="button" onClick={kind.run} className="flex flex-col items-start gap-0.5 rounded-[8px] px-2.5 py-2 text-left hover:bg-tint">
                <span className="text-[12px] font-semibold text-fg">{kind.label}</span>
                <span className="text-[11px] text-muted">{kind.hint}</span>
              </button>
            ))}
          </div>
          {needsWorktree && <p className="px-2.5 text-[11px] text-muted">기본 세션과 템플릿은 워크트리나 프로젝트 위에서 열어요</p>}
          <div className="flex items-center">
            <button type="button" onClick={onCancel} className={`${BUTTON} text-muted hover:bg-tint`}>
              취소
            </button>
          </div>
        </>
      ) : (
        <>
          <div role="tablist" aria-label="설정 단계" className="flex gap-1">
            {STEPS.map((name, index) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={index === step}
                onClick={() => setStep(index)}
                className="flex-1 rounded-[6px] px-2 py-1 text-[11px] font-semibold text-muted aria-selected:bg-fg aria-selected:text-bg"
              >
                {index + 1} · {name}
              </button>
            ))}
          </div>
          {step === 0 && (
            <div role="radiogroup" aria-label="모양" className="grid grid-cols-3 gap-1.5">
              {AGENT_SHAPES.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  role="radio"
                  aria-checked={draft.shape === shape}
                  aria-label={SHAPE_NAME[shape]}
                  title={SHAPE_NAME[shape]}
                  onClick={() => change({ shape })}
                  className="flex flex-col items-center gap-1 rounded-[8px] p-1.5 text-[10px] text-muted hover:bg-tint aria-checked:bg-tint aria-checked:text-fg aria-checked:shadow-[inset_0_0_0_1.5px_var(--fg)]"
                >
                  <svg viewBox="0 0 44 30" aria-hidden className="h-7 w-11">
                    <Outline shape={shape} box={{ x: 3, y: 3, w: 38, h: 24 }} className="fill-none stroke-current stroke-[1.6]" />
                  </svg>
                  <span className="line-clamp-1">{SHAPE_NAME[shape].split(" · ")[0]}</span>
                </button>
              ))}
            </div>
          )}
          {step === 1 && (
            <>
              <label className={FIELD}>
                역할
                <select aria-label="역할" value={draft.role ?? ""} onChange={(event) => change({ role: event.target.value || null })} className={CONTROL}>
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
                  rows={3}
                  value={draft.persona ?? ""}
                  placeholder={role.persona || "역할 표의 페르소나를 써요"}
                  onChange={(event) => change({ persona: event.target.value || null })}
                  className={`${CONTROL} resize-none`}
                />
              </label>
        </>
      )}
      {step === 2 && (
        <div className="grid grid-cols-2 gap-2">
          <label className={FIELD}>
            모델
            <select aria-label="모델" value={draft.model ?? ""} onChange={(event) => change({ model: AGENT_MODELS.find((model) => model === event.target.value) ?? null })} className={CONTROL}>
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
            <select aria-label="추론 강도" value={draft.effort ?? ""} onChange={(event) => change({ effort: AGENT_EFFORTS.find((effort) => effort === event.target.value) ?? null })} className={CONTROL}>
              <option value="">자동 · {auto.effort}</option>
              {AGENT_EFFORTS.map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={onCancel} className={`${BUTTON} text-muted hover:bg-tint`}>
          취소
        </button>
        <span className="flex-1" />
        {step > 0 && (
          <button type="button" onClick={() => setStep(step - 1)} className={`${BUTTON} text-muted hover:bg-tint`}>
            이전
          </button>
        )}
        {!last && (
          <button type="button" onClick={() => setStep(step + 1)} className={`${BUTTON} ${mode === "create" ? "bg-fg text-bg" : "text-fg hover:bg-tint"}`}>
            다음
          </button>
        )}
        {(last || mode === "edit") && (
          <button type="button" onClick={() => onSubmit(draft)} className={`${BUTTON} bg-fg text-bg`}>
            {mode === "create" ? "만들기" : "저장"}
          </button>
        )}
      </div>
        </>
      )}
    </div>
  );
}
