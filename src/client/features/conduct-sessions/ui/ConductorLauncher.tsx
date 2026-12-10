"use client";

import { startTransition, useActionState, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { newSiaOf } from "@/common/bots/newSia";
import { BOT_PRESETS, type BotPreset } from "@/common/bots/presets";
import type { BotDefinition } from "@/common/bots/types";
import type { ConductorScopeKind } from "@/common/orchestration/types";
import { boardQueryOptions } from "@/client/entities/board";
import { botKeys, botsQueryOptions, createBot, dispatchCardTo, wakeBot } from "@/client/entities/runner";
import { toastError, useToastStore } from "@/client/shared/model/toastStore";
import { Spinner } from "@/client/shared/ui/Spinner";
import { appendDictation, DictationButton } from "@/client/shared/ui/DictationButton";

export const SCOPE_LABEL: Record<ConductorScopeKind, string> = { app: "고른 프로젝트들", project: "프로젝트 전체", worktree: "이 워크트리와 하위 워크트리" };

type LaunchResult = { kind: "idle" } | { kind: "sent" } | { kind: "error" };

/** Picking 새 시아 in the card form. */
const NEW_SIA = "";

const CHIP = "rounded-full px-2.5 py-0.5 leading-5 shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint-2 aria-pressed:bg-fg aria-pressed:text-bg aria-pressed:shadow-none";
const FIELD = "rounded-[8px] bg-bg px-3 py-1.5 text-[13px] outline-none placeholder:text-muted";

interface ConductorLauncherProps {
  /** Where it was opened from; null outside any project. The sia it makes belongs to no project either way. */
  worktreePath: string | null;
  scope: ConductorScopeKind;
  /** The project or worktree it was opened from, shown so the person knows where the request came from. */
  scopeName: string;
  /** A to-do card to hand over: the person picks an existing sia or makes a new one for it. */
  card?: { id: string; title: string };
  onClose: () => void;
  /** Called instead of `onClose` once the sia has the request. */
  onLaunched?: () => void;
}

/**
 * '시아 열기': makes a new sia — named by the person, by a preset or from the task — and wakes her with the
 * task. For a card the person may give it to an existing sia instead. A sia is a role, not tied to a project.
 */
export function ConductorLauncher({ worktreePath, scope, scopeName, card, onClose, onLaunched = onClose }: ConductorLauncherProps) {
  const queryClient = useQueryClient();
  const [prompt, setPrompt] = useState("");
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<BotPreset | null>(null);
  const [target, setTarget] = useState(NEW_SIA);
  const { data: board } = useQuery({ ...boardQueryOptions(), refetchInterval: false });
  const projects = [...new Set((board?.worktrees ?? []).map((worktree) => worktree.projectPath))];
  const originProject = (board?.worktrees ?? []).find((worktree) => worktree.path === worktreePath)?.projectPath ?? null;
  const bots = useQuery(botsQueryOptions()).data ?? [];

  const makeSia = async (task: string): Promise<BotDefinition> => {
    const made = await createBot(newSiaOf({ preset, name, task, projects, takenIds: bots.map((bot) => bot.id), now: Date.now(), originProject }));
    queryClient.setQueryData(botKeys.all, (current: BotDefinition[] | undefined) => [...(current ?? []), made]);
    return made;
  };

  const [result, dispatch, sending] = useActionState<LaunchResult>(async () => {
    try {
      if (card) {
        const botId = target === NEW_SIA ? (await makeSia(card.title)).id : target;
        useToastStore.getState().show(await dispatchCardTo(botId, card.id));
      } else {
        const made = await makeSia(prompt);
        await wakeBot(made.id, { prompt, projects });
      }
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
  const making = !card || target === NEW_SIA;

  return (
    <div className="flex flex-col gap-2.5 rounded-[10px] bg-tint p-3">
      <p className="text-[14px] font-bold">
        {card ? "시아에게 맡기기" : "시아 열기"} {!card && scope !== "app" && <span className="font-normal text-muted">· {scopeName}에서</span>}
        {card && <span className="font-normal text-muted">· {card.title}</span>}
      </p>
      {card && (
        <div role="group" aria-label="맡을 시아" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          {[{ id: NEW_SIA, name: "새 시아" }, ...bots].map((sia) => (
            <label key={sia.id || "new"} className="inline-flex items-center gap-1.5">
              <input type="radio" name="sia-target" checked={target === sia.id} onChange={() => setTarget(sia.id)} />
              {sia.name}
            </label>
          ))}
        </div>
      )}
      {making && (
        <>
          <div role="group" aria-label="틀" className="flex flex-wrap items-center gap-1.5 text-[12px]">
            {BOT_PRESETS.map((each) => (
              <button key={each.id} type="button" aria-pressed={preset?.id === each.id} onClick={() => setPreset(preset?.id === each.id ? null : each)} className={CHIP}>
                {each.label}
              </button>
            ))}
          </div>
          <input
            aria-label="이름"
            value={name}
            maxLength={20}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
            placeholder={`이름 · 비우면 ${preset ? preset.name : card ? "카드 제목" : "맡길 일"}에서 지어요`}
            className={FIELD}
          />
        </>
      )}
      {!card && (
        <div className="flex items-end gap-1.5">
          <textarea
            aria-label="맡길 일"
            rows={2}
            autoFocus
            value={prompt}
            onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setPrompt(event.target.value)}
            placeholder="시아에게 맡길 일 · 시아가 워크트리를 만들고 세션을 열어 일을 나눠요"
            className="field-sizing-content max-h-40 min-h-12 min-w-0 flex-1 resize-none rounded-[8px] bg-bg px-3 py-2 text-[14px] leading-relaxed outline-none placeholder:text-muted"
          />
          <DictationButton onText={(text) => setPrompt((current) => appendDictation(current, text))} className="mb-1" />
        </div>
      )}
      <p className="text-[12px] text-muted">시아가 연 세션은 권한 확인 없이 일하고, 턴이 끝날 때마다 시아에게 보고해요.</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={launch}
          disabled={sending || result.kind === "sent"}
          className="inline-flex items-center gap-1.5 rounded-full bg-fg px-3.5 py-1.5 text-[13px] leading-5 font-semibold text-bg hover:opacity-85 disabled:opacity-30"
        >
          {sending && <Spinner />}
          {sending ? (card ? "맡기는 중" : "여는 중") : card ? "맡기기" : "시아 열기"}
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
