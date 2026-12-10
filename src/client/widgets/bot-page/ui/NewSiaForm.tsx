"use client";

import { useState } from "react";
import { BOT_PRESETS, type BotPreset } from "@/common/bots/presets";
import { BOT_ID_PATTERN, DEFAULT_SCHEDULE, defaultSia, type BotDefinition, type BotPresetId } from "@/common/bots/types";
import { createBot } from "@/client/entities/runner";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { PendingButton } from "@/client/shared/ui/PendingButton";
import type { WatchProject } from "./WatchList";

interface NewSiaFormProps {
  projects: WatchProject[];
  onCreated: (bot: BotDefinition) => void;
  onCancel: () => void;
}

const FIELD_LABEL = "text-[11px] font-semibold text-muted";
const INPUT = "rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

/** An empty sia, or one filled from a preset; she is edited like any other once made. */
export function NewSiaForm({ projects, onCreated, onCancel }: NewSiaFormProps) {
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [role, setRole] = useState("");
  const [preset, setPreset] = useState<BotPreset | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePreset = (picked: BotPreset) => {
    setPreset(picked);
    setName(picked.name);
    setId(picked.botId);
    setRole(picked.role);
  };

  const handleCreate = async () => {
    if (!name.trim()) return setError("이름을 적어 주세요.");
    if (!BOT_ID_PATTERN.test(id)) return setError("id는 영어 소문자로 시작하고 소문자 · 숫자 · - 만 써요.");
    setError(null);
    const prefix = preset?.projectPrefix;
    const scopeProjects = prefix ? projects.filter((project) => (project.path.split("/").pop() ?? "").startsWith(prefix)).map((project) => project.path) : [];
    const presetId: BotPresetId | null = preset?.id ?? null;
    try {
      onCreated(
        await createBot({
          ...defaultSia(0),
          id,
          name: name.trim(),
          role: role.trim(),
          scopeProjects,
          isDefault: false,
          presetId,
          trigger: { on: preset?.triggerOn ?? false, schedule: DEFAULT_SCHEDULE },
          ...(preset ? { assignments: preset.assignments } : {}),
        }),
      );
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <section aria-label="새 시아" className="flex max-w-3xl flex-col gap-3 rounded-[12px] bg-tint px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={FIELD_LABEL}>틀</span>
        {BOT_PRESETS.map((each) => (
          <button
            key={each.id}
            type="button"
            aria-pressed={preset?.id === each.id}
            onClick={() => handlePreset(each)}
            className={`rounded-full px-3 py-1 text-[12px] font-semibold ${preset?.id === each.id ? "bg-fg text-bg" : "bg-bg text-muted hover:text-fg"}`}
          >
            {each.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>이름</span>
          <input value={name} maxLength={20} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)} className={INPUT} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>id</span>
          <input value={id} maxLength={32} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setId(event.target.value)} className={INPUT} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>맡은 일</span>
        <textarea aria-label="맡은 일" value={role} rows={3} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setRole(event.target.value)} className={INPUT} />
      </label>
      <div className="flex items-center gap-3">
        <PendingButton onRun={handleCreate} pendingLabel="만드는 중" className="rounded-full bg-fg px-4 py-1.5 text-[13px] leading-none font-semibold text-bg">
          만들기
        </PendingButton>
        <button type="button" onClick={onCancel} className="text-[13px] text-muted hover:text-fg">
          취소
        </button>
        {error && <span className="text-[12px] text-accent">{error}</span>}
      </div>
    </section>
  );
}
