"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { jiraSiteSchema } from "@/common/settings/schema";
import { saveSettings, settingsKey, settingsQueryOptions } from "@/client/entities/settings";
import { RolesTab } from "./RolesTab";

type SettingsTab = "general" | "roles";
const TABS: ReadonlyArray<{ id: SettingsTab; label: string }> = [
  { id: "general", label: "일반" },
  { id: "roles", label: "역할" },
];

/** App-wide settings: 일반 holds the default Jira site, 역할 the role table canvas agents start from. */
export function SettingsWindow() {
  const settings = useQuery(settingsQueryOptions());
  const [tab, setTab] = useState<SettingsTab>("general");
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 px-6 pt-10 pb-24">
      <h1 className="text-[22px] font-bold tracking-[-0.015em]">설정</h1>
      <div role="tablist" aria-label="설정" className="flex self-start rounded-full bg-tint p-0.5 text-[13px] font-semibold">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            onClick={() => setTab(entry.id)}
            className="rounded-full px-3.5 py-1.5 leading-none text-muted aria-selected:bg-fg aria-selected:text-bg"
          >
            {entry.label}
          </button>
        ))}
      </div>
      {tab === "roles" ? (
        <RolesTab />
      ) : settings.error ? (
        <p className="text-[14px] text-muted">{settings.error.message}</p>
      ) : !settings.data ? (
        <p className="text-[14px] text-muted">불러오는 중…</p>
      ) : (
        <JiraSiteForm saved={settings.data.jira.site} />
      )}
    </main>
  );
}

interface JiraSiteFormProps {
  saved: string | null;
}

type FormStatus = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

function JiraSiteForm({ saved }: JiraSiteFormProps) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(saved ?? "");
  const [status, setStatus] = useState<FormStatus>({ kind: "idle" });

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (text && !jiraSiteSchema.safeParse(text).success) {
      setStatus({ kind: "error", message: "https:// 로 시작하는 주소를 넣어 주세요" });
      return;
    }
    setStatus({ kind: "saving" });
    try {
      const next = await saveSettings({ jiraSite: text || null });
      queryClient.setQueryData(settingsKey, next);
      setDraft(next.jira.site ?? "");
      setStatus({ kind: "saved" });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-2">
      <label htmlFor="jira-site" className="text-[15px] font-semibold">
        Jira 기본 주소
      </label>
      <p className="text-[13px] text-muted">
        세션 머리 줄의 Jira 칩이 이 주소로 열려요. 프로젝트마다 다른 주소는 projects.json의 <code>jira.site</code>에 적으면 그쪽이 먼저예요. 비우면 키만 보여요.
      </p>
      <div className="flex items-center gap-2">
        <input
          id="jira-site"
          type="text"
          inputMode="url"
          value={draft}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            setDraft(event.target.value);
            setStatus({ kind: "idle" });
          }}
          placeholder="https://abc.atlassian.net"
          className="min-w-0 flex-1 rounded-md bg-bg px-3 py-2 text-[14px] shadow-[inset_0_0_0_1px_var(--hair)] focus:outline-2 focus:outline-fg"
        />
        <button type="submit" disabled={status.kind === "saving"} className="shrink-0 rounded-md bg-fg px-3 py-2 text-[14px] font-semibold text-bg disabled:opacity-50">
          저장
        </button>
      </div>
      {status.kind === "saved" && <p className="text-[13px] text-muted">저장했어요</p>}
      {status.kind === "error" && <p className="text-[13px] text-ask">{status.message}</p>}
    </form>
  );
}
