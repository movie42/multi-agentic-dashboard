"use client";

import { useState } from "react";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { toastError } from "@/client/shared/model/toastStore";

/** The longest name a sia definition takes. */
const NAME_LIMIT = 20;

interface SiaNameProps {
  name: string;
  onRename: (name: string) => Promise<void>;
}

/** A sia's name on top of her screen; the pencil beside it turns it into a field, Enter saves and Esc leaves it. */
export function SiaName({ name, onRename }: SiaNameProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (value: string) => {
    if (saving) return;
    const next = value.replace(/\s+/g, " ").trim();
    if (!next || next === name) {
      setDraft(null);
      return;
    }
    setSaving(true);
    try {
      await onRename(next);
      setDraft(null);
    } catch (error) {
      toastError("rename-sia", error);
    } finally {
      setSaving(false);
    }
  };

  if (draft !== null) {
    return (
      <form
        onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void save(draft);
        }}
      >
        <input
          autoFocus
          aria-label="시아 이름"
          value={draft}
          maxLength={NAME_LIMIT}
          disabled={saving}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value)}
          onBlur={(event: React.FocusEvent<HTMLInputElement>) => void save(event.target.value)}
          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key === "Escape") setDraft(null);
          }}
          className="w-full rounded-[10px] bg-tint px-2 text-[36px] leading-[1.15] font-bold tracking-[-0.025em] outline-none"
        />
      </form>
    );
  }

  return (
    <div className="group flex min-w-0 items-center gap-2">
      <h1 className="truncate text-[36px] leading-[1.15] font-bold tracking-[-0.025em]">{name}</h1>
      <button
        type="button"
        aria-label="시아 이름 바꾸기"
        title="시아 이름 바꾸기"
        onClick={() => setDraft(name)}
        className="shrink-0 rounded-md p-1 text-muted opacity-0 group-hover:opacity-100 hover:bg-tint hover:text-fg focus-visible:opacity-100"
      >
        {ACTION_ICONS.rename}
      </button>
    </div>
  );
}
