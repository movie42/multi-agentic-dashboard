import { useState } from "react";
import { isAndroidId } from "@/common/simulator/types";
import { useSimulators } from "@/client/entities/simulator";

const KINDS = ["Android", "iOS"] as const;
const FILTERS = ["전체", ...KINDS] as const;

const kindOf = (udid: string): (typeof KINDS)[number] => (isAndroidId(udid) ? "Android" : "iOS");
const keep = (event: React.PointerEvent) => event.stopPropagation();

/** The simulators and emulators of this Mac, to choose the one a card shows. */
export function DevicePicker({ onPick }: { onPick: (device: { udid: string; name: string }) => void }) {
  const { data: simulators, error } = useSimulators();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("전체");
  if (error) return <p className="p-1 text-[13px] text-accent">시뮬레이터 목록을 불러오지 못했어요</p>;
  if (!simulators) return <p className="p-1 text-[13px] text-muted">시뮬레이터를 찾고 있어요</p>;
  if (simulators.length === 0) return <p className="p-1 text-[13px] text-muted">시뮬레이터가 없어요</p>;

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = simulators.filter(({ name, os }) => words.every((word) => `${name} ${os}`.toLowerCase().includes(word)));
  const sections = KINDS.filter((kind) => filter === "전체" || filter === kind)
    .map((kind) => ({ kind, devices: found.filter(({ udid }) => kindOf(udid) === kind) }))
    .filter(({ devices }) => devices.length > 0);

  return (
    <div className="flex h-full flex-col gap-2">
      <div data-sketch-ui onPointerDown={keep} className="flex shrink-0 flex-col gap-2">
        <input
          type="search"
          value={query}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
          aria-label="기기 찾기"
          placeholder="기기 찾기"
          className="w-full rounded-[8px] bg-tint px-3 py-2 text-[13px] outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--faint)]"
        />
        <div className="flex self-start rounded-full bg-tint p-0.5 text-[12px] font-semibold">
          {FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={filter === option}
              onClick={() => setFilter(option)}
              className="rounded-full px-3 py-1 leading-none text-muted aria-pressed:bg-fg aria-pressed:text-bg"
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        {sections.map(({ kind, devices }) => (
          <section key={kind} aria-label={kind} className="flex flex-col gap-1">
            <h3 className="px-1 text-[12px] font-semibold text-muted">
              {kind} {devices.length}
            </h3>
            {devices.map(({ udid, name, os, booted }) => (
              <button
                key={udid}
                type="button"
                data-sketch-ui
                onPointerDown={keep}
                onClick={() => onPick({ udid, name })}
                className={`flex shrink-0 items-baseline gap-2 rounded-[8px] bg-tint px-3 py-2 text-left text-[13px] font-semibold hover:bg-tint-2 ${booted ? "text-fg" : "text-muted"}`}
              >
                <span className="min-w-0 truncate">{name}</span>{" "}
                <span className="shrink-0 text-[12px] font-normal text-muted">{booted ? os : `${os} · 꺼짐`}</span>
              </button>
            ))}
          </section>
        ))}
        {sections.length === 0 && <p className="p-1 text-[13px] text-muted">맞는 기기가 없어요</p>}
      </div>
    </div>
  );
}
