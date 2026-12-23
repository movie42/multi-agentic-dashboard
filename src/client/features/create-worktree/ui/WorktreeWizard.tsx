"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { templatesQueryOptions } from "@/client/entities/runner";
import { readJson } from "@/client/shared/api/json";
import { toastError } from "@/client/shared/model/toastStore";
import { Spinner } from "@/client/shared/ui/Spinner";
import type { WorktreeSummary } from "@/common/board/types";
import type { WizardOrigin, WizardRequest, WizardResponse, WizardTemplate, WorktreePlan } from "@/common/worktreeWizard/types";
import { appendDictation, DictationButton } from "@/client/shared/ui/DictationButton";

type Step =
  | { kind: "closed" }
  | { kind: "thinking"; label: string }
  | { kind: "ask"; sessionId: string; question: string; options: string[] }
  | { kind: "plan"; sessionId: string; plan: WorktreePlan }
  | { kind: "creating"; plan: WorktreePlan }
  | { kind: "created"; name: string };

type Turn = Extract<WizardResponse, { sessionId: string }>;

async function post(request: WizardRequest): Promise<WizardResponse> {
  const response = await fetch("/api/worktree-wizard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const payload = await readJson<WizardResponse>(response);
  if (!payload.ok) throw new Error(payload.error);
  return payload;
}

/** The origin for a button on one worktree (`from`) or on the project header (`from` null). */
export function wizardOrigin(worktree: WorktreeSummary, from: boolean): WizardOrigin {
  return {
    repoId: worktree.projectPath,
    repo: worktree.repo,
    anchorPath: worktree.path,
    from: from ? { path: worktree.path, branch: worktree.branch } : null,
  };
}

export function useWorktreeWizard(origin: WizardOrigin) {
  const [step, setStep] = useState<Step>({ kind: "closed" });
  const [error, setError] = useState<string | null>(null);
  const [template, setTemplate] = useState<WizardTemplate | null>(null);
  const [reply, setReply] = useState("");

  const showTurn = (payload: WizardResponse) => {
    if (!payload.ok || !("sessionId" in payload)) return;
    const { sessionId, turn }: Turn = payload;
    setStep(turn.kind === "ask" ? { kind: "ask", sessionId, question: turn.question, options: turn.options } : { kind: "plan", sessionId, plan: turn.plan });
  };

  const run = async (label: string, request: WizardRequest, fallback: Step) => {
    setError(null);
    setStep({ kind: "thinking", label });
    try {
      showTurn(await post(request));
      setReply("");
    } catch (runError) {
      console.error("[worktree-wizard]", runError);
      setError(runError instanceof Error ? runError.message : String(runError));
      setStep(fallback);
    }
  };

  const open = () => {
    if (step.kind !== "closed" && step.kind !== "created") return;
    void run("저장소를 살펴보는 중", { action: "start", origin }, { kind: "closed" });
  };

  const answer = (text: string) => {
    if (step.kind !== "ask" && step.kind !== "plan") return;
    void run("구성을 정하는 중", { action: "answer", origin, sessionId: step.sessionId, answer: text }, step);
  };

  const editPlan = (patch: Partial<WorktreePlan>) => {
    if (step.kind === "plan") setStep({ ...step, plan: { ...step.plan, ...patch } });
  };

  const create = async () => {
    if (step.kind !== "plan") return;
    const previous = step;
    setError(null);
    setStep({ kind: "creating", plan: step.plan });
    try {
      const payload = await post({ action: "create", origin, plan: step.plan, template });
      setStep({ kind: "created", name: "created" in payload ? payload.created.name : step.plan.name });
      if ("created" in payload && payload.created.launchError) toastError("worktree-wizard", new Error(payload.created.launchError));
    } catch (createError) {
      console.error("[worktree-wizard] create", createError);
      setError(createError instanceof Error ? createError.message : String(createError));
      setStep(previous);
    }
  };

  const close = () => {
    setStep({ kind: "closed" });
    setError(null);
    setTemplate(null);
    setReply("");
  };

  const busy = step.kind === "thinking" || step.kind === "creating";

  return { origin, step, busy, error, template, setTemplate, reply, setReply, open, answer, editPlan, create, close };
}

export type WorktreeWizard = ReturnType<typeof useWorktreeWizard>;

interface ReplyBoxProps {
  placeholder: string;
  wizard: WorktreeWizard;
}

function ReplyBox({ placeholder, wizard }: ReplyBoxProps) {
  const { reply, setReply } = wizard;
  const send = () => {
    if (reply.trim()) wizard.answer(reply.trim());
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  };
  return (
    <div className="flex gap-2">
      <input
        value={reply}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => setReply(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="min-w-0 flex-1 rounded-[8px] bg-bg px-3 py-1.5 text-[13px] outline-none placeholder:text-muted"
      />
      <DictationButton onText={(spoken) => setReply((current) => appendDictation(current, spoken))} />
      <button
        type="button"
        onClick={send}
        disabled={!reply.trim()}
        className="shrink-0 rounded-full border border-hair px-3 py-1 text-[13px] hover:bg-bg disabled:opacity-30"
      >
        보내기
      </button>
    </div>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
}

function Field({ label, value, onChange, mono = false }: FieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-muted">
      {label}
      <input
        value={value}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
        className={`rounded-[8px] bg-bg px-2.5 py-1.5 text-[13px] text-fg outline-none ${mono ? "font-mono" : ""}`}
      />
    </label>
  );
}

interface TemplatePickProps {
  wizard: WorktreeWizard;
  branch: string;
}

function TemplatePick({ wizard, branch }: TemplatePickProps) {
  const templates = useQuery(templatesQueryOptions()).data ?? [];
  const { template } = wizard;
  if (templates.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-[12px] text-muted">
        템플릿 · 고르면 워크트리가 생기는 대로 카드를 펼치고 바로 시작해요
        <select
          value={template?.id ?? ""}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) => wizard.setTemplate(event.target.value ? { id: event.target.value, intent: template?.intent ?? "" } : null)}
          className="rounded-[8px] bg-bg px-2.5 py-1.5 text-[13px] text-fg outline-none"
        >
          <option value="">템플릿 없이 만들기</option>
          {templates.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · 카드 {item.cards.length}개
            </option>
          ))}
        </select>
      </label>
      {template && (
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          이번 작업 내용 · 모든 카드 프롬프트 맨 위에 붙어요
          <span className="flex items-end gap-1.5">
            <textarea
              rows={1}
              value={template.intent}
              onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => wizard.setTemplate({ ...template, intent: event.target.value })}
              placeholder={`비워 두면 브랜치 이름 '${branch}'으로 시작해요`}
              className="field-sizing-content max-h-40 min-h-8 min-w-0 flex-1 resize-none rounded-[8px] bg-bg px-2.5 py-1.5 text-[13px] leading-relaxed text-fg outline-none placeholder:text-muted"
            />
            <DictationButton onText={(text) => wizard.setTemplate({ ...template, intent: appendDictation(template.intent, text) })} />
          </span>
        </label>
      )}
    </div>
  );
}

interface PlanCardProps {
  wizard: WorktreeWizard;
  plan: WorktreePlan;
}

function PlanCard({ wizard, plan }: PlanCardProps) {
  const from = wizard.origin.from;
  return (
    <div className="flex flex-col gap-3">
      {plan.summary && <p className="text-[13px] leading-relaxed">{plan.summary}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="워크트리 이름" value={plan.name} onChange={(name) => wizard.editPlan({ name })} mono />
        <Field label="브랜치" value={plan.branch} onChange={(branch) => wizard.editPlan({ branch })} mono />
        <Field label="기준 브랜치" value={plan.baseBranch} onChange={(baseBranch) => wizard.editPlan({ baseBranch })} mono />
        <Field
          label="Jira 키 (없으면 비움)"
          value={plan.reference ?? ""}
          onChange={(reference) => wizard.editPlan({ reference: reference.trim() || null })}
          mono
        />
      </div>
      {from && (
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={plan.parent === "from"}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => wizard.editPlan({ parent: event.target.checked ? "from" : "none" })}
          />
          이 워크트리의 하위로 연결
        </label>
      )}
      <TemplatePick wizard={wizard} branch={plan.branch} />
      {!wizard.template && (
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          첫 요청 · 채우면 새 워크트리에서 Claude 세션이 이 요청으로 시작해요
          <span className="flex items-end gap-1.5">
            <textarea
              rows={1}
              value={plan.firstPrompt}
              onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => wizard.editPlan({ firstPrompt: event.target.value })}
              placeholder="비워 두면 워크트리와 터미널만 만들어요"
              className="field-sizing-content max-h-40 min-h-8 min-w-0 flex-1 resize-none rounded-[8px] bg-bg px-2.5 py-1.5 text-[13px] leading-relaxed text-fg outline-none placeholder:text-muted"
            />
            <DictationButton onText={(text) => wizard.editPlan({ firstPrompt: appendDictation(plan.firstPrompt, text) })} />
          </span>
        </label>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => void wizard.create()}
          className="shrink-0 rounded-full bg-fg px-3.5 py-1.5 text-[13px] font-semibold text-bg hover:opacity-85"
        >
          만들기
        </button>
        <div className="flex-1">
          <ReplyBox placeholder="에이전트에게 고칠 점 말하기 · 예: develop에서 따 줘" wizard={wizard} />
        </div>
      </div>
    </div>
  );
}

interface WorktreeWizardPanelProps {
  wizard: WorktreeWizard;
}

export function WorktreeWizardPanel({ wizard }: WorktreeWizardPanelProps) {
  const { step, error, origin } = wizard;
  if (step.kind === "closed" && !error) return null;
  const base = origin.from ? (origin.from.branch ?? "현재 워크트리") : "기본 브랜치";

  return (
    <div className="flex flex-col gap-3 rounded-[10px] bg-tint p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] text-muted">
          새 워크트리 · {origin.repo} · 기준 <span className="font-mono">{base}</span>
        </p>
        <button type="button" onClick={wizard.close} className="text-[12px] text-muted hover:text-fg">
          닫기
        </button>
      </div>
      {step.kind === "thinking" && (
        <p className="flex items-center gap-1.5 text-[13px] text-muted">
          <Spinner />
          {step.label}…
        </p>
      )}
      {step.kind === "ask" && (
        <div className="flex flex-col gap-2">
          <p className="text-[14px] font-bold">{step.question}</p>
          {step.options.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {step.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => wizard.answer(option)}
                  className="rounded-lg bg-tint-2 px-3 py-1.5 text-left text-[13px] hover:bg-fg hover:text-bg"
                >
                  {option}
                </button>
              ))}
            </div>
          )}
          <ReplyBox placeholder="Jira 키나 작업 한 줄 · Enter 보내기" wizard={wizard} />
        </div>
      )}
      {step.kind === "plan" && <PlanCard wizard={wizard} plan={step.plan} />}
      {step.kind === "creating" && (
        <p className="flex items-center gap-1.5 text-[13px] text-muted">
          <Spinner />
          <span className="font-mono">{step.plan.name}</span> 워크트리를 만드는 중…
        </p>
      )}
      {step.kind === "created" && (
        <p className="text-[13px]">
          <span className="font-mono">{step.name}</span> 워크트리를 만들었어요. 몇 초 안에 보드에 나타나요.
        </p>
      )}
      {error && (
        <div className="flex items-center gap-2 text-[12px] text-accent">
          <span>{error}</span>
          {step.kind === "closed" && (
            <button type="button" onClick={wizard.open} className="underline">
              다시 시도
            </button>
          )}
        </div>
      )}
    </div>
  );
}
