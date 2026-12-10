"use client";

import { startTransition, useActionState, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SIA_BOT_ID } from "@/common/bots/types";
import type { ConductorScopeKind } from "@/common/orchestration/types";
import { boardQueryOptions } from "@/client/entities/board";
import { botsQueryOptions, wakeBot } from "@/client/entities/runner";
import { toastError } from "@/client/shared/model/toastStore";
import { Spinner } from "@/client/shared/ui/Spinner";
import { appendDictation, DictationButton } from "@/client/shared/ui/DictationButton";

export const SCOPE_LABEL: Record<ConductorScopeKind, string> = { app: "고른 프로젝트들", project: "프로젝트 전체", worktree: "이 워크트리와 하위 워크트리" };

type LaunchResult = { kind: "idle" } | { kind: "sent" } | { kind: "error" };

interface ConductorLauncherProps {
  /** Where it was opened from; null outside any project. The sia it opens belongs to no project either way. */
  worktreePath: string | null;
  scope: ConductorScopeKind;
  /** The project or worktree it was opened from, shown so the person knows where the request came from. */
  scopeName: string;
  onClose: () => void;
  /** Called instead of `onClose` once the sia has the request. */
  onLaunched?: () => void;
}

/**
 * '시아 열기': hands the request to a sia, who opens worktrees and sessions for it. Every sia is offered — a
 * sia is a role, not tied to a project — with the ones whose scope holds this project first, then the default one.
 */
export function ConductorLauncher({ worktreePath, scope, scopeName, onClose, onLaunched = onClose }: ConductorLauncherProps) {
  const [prompt, setPrompt] = useState("");
  const { data: board } = useQuery({ ...boardQueryOptions(), refetchInterval: false });
  const worktrees = board?.worktrees ?? [];
  const ownProject = worktrees.find((worktree) => worktree.path === worktreePath)?.projectPath ?? null;
  const projects = [...new Set(worktrees.map((worktree) => worktree.projectPath))];
  const bots = useQuery(botsQueryOptions()).data ?? [];
  const fits = (scopeProjects: readonly string[]) => ownProject !== null && scopeProjects.includes(ownProject);
  const sias = [...bots].sort((a, b) => Number(fits(b.scopeProjects)) - Number(fits(a.scopeProjects)) || Number(b.isDefault) - Number(a.isDefault));
  const [picked, setPicked] = useState<string | null>(null);
  const siaId = picked ?? sias[0]?.id ?? SIA_BOT_ID;
  const [result, dispatch, sending] = useActionState<LaunchResult>(async () => {
    try {
      await wakeBot(siaId, { prompt, projects });
      onLaunched();
      return { kind: "sent" };
    } catch (error) {
      toastError("launch-conductor", error);
      return { kind: "error" };
    }
  }, { kind: "idle" });

  const launch = () => {
    if (!sending) startTransition(() => dispatch());
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-[10px] bg-tint p-3">
      <p className="text-[14px] font-bold">
        시아 열기 {scope !== "app" && <span className="font-normal text-muted">· {scopeName}에서</span>}
      </p>
      <div role="group" aria-label="열 시아" className="flex flex-wrap items-center gap-1.5 text-[12px]">
        {sias.map((sia) => (
          <button
            key={sia.id}
            type="button"
            aria-pressed={siaId === sia.id}
            onClick={() => setPicked(sia.id)}
            className="rounded-full px-2.5 py-0.5 leading-5 shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint-2 aria-pressed:bg-fg aria-pressed:text-bg aria-pressed:shadow-none"
          >
            {sia.name}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-1.5">
        <textarea
          rows={2}
          autoFocus
          value={prompt}
          onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setPrompt(event.target.value)}
          placeholder="시아에게 맡길 일 · 시아가 워크트리를 만들고 세션을 열어 일을 나눠요"
          className="field-sizing-content max-h-40 min-h-12 min-w-0 flex-1 resize-none rounded-[8px] bg-bg px-3 py-2 text-[14px] leading-relaxed outline-none placeholder:text-muted"
        />
        <DictationButton onText={(text) => setPrompt((current) => appendDictation(current, text))} className="mb-1" />
      </div>
      <p className="text-[12px] text-muted">시아가 연 세션은 권한 확인 없이 일하고, 턴이 끝날 때마다 시아에게 보고해요.</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={launch}
          disabled={sending || result.kind === "sent"}
          className="inline-flex items-center gap-1.5 rounded-full bg-fg px-3.5 py-1.5 text-[13px] leading-5 font-semibold text-bg hover:opacity-85 disabled:opacity-30"
        >
          {sending && <Spinner />}
          {sending ? "여는 중" : "시아 열기"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-3.5 py-1.5 text-[13px] leading-5 font-semibold shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint-2"
        >
          취소
        </button>
      </div>
    </div>
  );
}
