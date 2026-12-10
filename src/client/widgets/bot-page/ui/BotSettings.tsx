"use client";

import { useState } from "react";
import { BOT_LIMIT_MAX, type BotDefinition } from "@/common/bots/types";
import { checkBotNow } from "@/client/entities/runner";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { toastError, useToastStore } from "@/client/shared/model/toastStore";
import { PendingButton } from "@/client/shared/ui/PendingButton";
import { AssignmentEditor } from "./AssignmentEditor";
import { WatchList, type WatchProject } from "./WatchList";

interface BotSettingsProps {
  bot: BotDefinition;
  projects: WatchProject[];
  onSave: (bot: BotDefinition) => Promise<void>;
  /** Left out for the default sia, who cannot be removed. */
  onRemove?: () => Promise<void>;
}

const INPUT = "rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

function wholeNumber(text: string): number | null {
  const value = Number(text);
  return text.trim() && Number.isInteger(value) ? value : null;
}

export function BotSettings({ bot, projects, onSave, onRemove }: BotSettingsProps) {
  const [limitOn, setLimitOn] = useState(bot.workerLimit !== null);
  const [workerLimit, setWorkerLimit] = useState(String(bot.workerLimit ?? 3));
  const [watch, setWatch] = useState(bot.watch);
  const [readDms, setReadDms] = useState(bot.readDms);
  const [triggerOn, setTriggerOn] = useState(bot.trigger.on);
  const [assignments, setAssignments] = useState(bot.assignments);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const save = async () => {
    const limit = limitOn ? wholeNumber(workerLimit) : null;
    if (limitOn && (limit === null || limit < 1 || limit > BOT_LIMIT_MAX)) return setError(`세션 상한은 1에서 ${BOT_LIMIT_MAX} 사이로 적어 주세요.`);
    setError(null);
    try {
      await onSave({
        ...bot,
        workerLimit: limit,
        watch,
        readDms,
        trigger: { ...bot.trigger, on: triggerOn },
        assignments,
      });
      setSavedAt(Date.now());
    } catch (failure) {
      setError(errorMessage(failure));
      throw failure;
    }
  };

  const handleCheckNow = async () => {
    try {
      await checkBotNow(bot.id);
      useToastStore.getState().show(`${bot.name}가 Slack을 읽기 시작했어요`);
    } catch (failure) {
      toastError("bot-check", failure, { botId: bot.id });
    }
  };

  return (
    <section className="flex max-w-3xl flex-col gap-4 border-t border-hair pt-6" aria-label="설정">
      <h2 className="text-[14px] font-bold">설정</h2>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={limitOn} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setLimitOn(event.target.checked)} />
          이 시아의 세션 상한 켜기
        </label>
        {limitOn && (
          <input
            aria-label="이 시아의 세션 상한"
            inputMode="numeric"
            value={workerLimit}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setWorkerLimit(event.target.value)}
            className={`${INPUT} w-20`}
          />
        )}
        <span className="text-[12px] text-muted">꺼 두면 세션 수를 막지 않아요. 터미널은 세지 않아요.</span>
      </div>
      <WatchList watch={watch} projects={projects} onChange={setWatch} />
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={readDms} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setReadDms(event.target.checked)} />
          내 DM도 읽기 (시험용)
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={triggerOn} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setTriggerOn(event.target.checked)} />
          정한 때에 스스로 깨어나기 (평일 8–17시, 한 시간마다)
        </label>
        <PendingButton onRun={handleCheckNow} pendingLabel="깨우는 중" className="rounded-full bg-tint px-4 py-1.5 text-[13px] leading-none font-semibold hover:opacity-85">
          지금 확인
        </PendingButton>
        <span className="text-[12px] text-muted">감시 목록의 Slack 채널을 지금 읽어요. 저장한 설정으로 읽어요.</span>
      </div>
      <AssignmentEditor assignments={assignments} onChange={setAssignments} />
      <div className="flex items-center gap-3">
        <PendingButton
          onRun={save}
          pendingLabel="저장하는 중"
          className="rounded-full bg-fg px-4 py-1.5 text-[13px] leading-none font-semibold text-bg hover:opacity-85 disabled:opacity-40"
        >
          저장
        </PendingButton>
        {error && <span className="text-[12px] text-accent">{error}</span>}
        {!error && savedAt !== null && <span className="text-[12px] text-muted">저장했어요</span>}
        {onRemove && (
          <PendingButton onRun={onRemove} pendingLabel="지우는 중" className="ml-auto rounded-full px-4 py-1.5 text-[13px] leading-none font-semibold text-accent shadow-[inset_0_0_0_1px_var(--hair)]">
            시아 지우기
          </PendingButton>
        )}
      </div>
    </section>
  );
}
