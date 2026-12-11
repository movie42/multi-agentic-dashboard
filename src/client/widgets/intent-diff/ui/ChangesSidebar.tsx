"use client";

import { use, useState } from "react";
import { FileIcon } from "@/client/entities/files";
import { FixFromConclusions } from "@/client/features/fix-from-conclusions";
import { baseName } from "@/client/shared/lib/paths";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import type { WorkingFile } from "@/common/gitGraph/types";
import type { IntentDiffResult } from "@/common/intentDiff/types";
import type { ChangeRange } from "../model/reading";
import { chipFiles, featureSections, planSections, type SideSection, type StatChip } from "../model/sideLists";
import { Reading } from "./ChangesReading";

type SideMode = "plan" | "feature" | "classic";

const MODES: { key: SideMode; label: string }[] = [
  { key: "plan", label: "계획 순서" },
  { key: "feature", label: "기능 지도" },
  { key: "classic", label: "클래식" },
];

const RANGES: { key: ChangeRange; label: string }[] = [
  { key: "working", label: "커밋 안 한 변경" },
  { key: "branch", label: "브랜치 전체" },
];

const CHIPS: { key: StatChip; label: string; tone: string }[] = [
  { key: "hunks", label: "조각", tone: "" },
  { key: "exact", label: "기록으로 연결", tone: "text-done" },
  { key: "file", label: "추정으로 연결", tone: "text-ask" },
  { key: "none", label: "의도 미상", tone: "" },
  { key: "mechanical", label: "기계적", tone: "" },
];

interface ChangesSidebarProps {
  workingFiles: readonly WorkingFile[];
  /** The plain staged · unstaged · untracked list, drawn for the 클래식 view. */
  classic: React.ReactNode;
  /** A file relative to the worktree. */
  onOpenDiff: (file: string) => void;
  onOpenItem: (key: string, title: string) => void;
  onStage: (paths: string[], action: "stage" | "unstage") => void;
}

/** The '변경' sidebar: the changes read by plan, by feature, or as git lists them, staged from any of the three. */
export function ChangesSidebar({ workingFiles, classic, onOpenDiff, onOpenItem, onStage }: ChangesSidebarProps) {
  const reading = use(Reading);
  const [storedMode, writeMode] = useStoredList("agent-control:changes-side-mode");
  const mode: SideMode = storedMode[0] === "feature" || storedMode[0] === "classic" ? storedMode[0] : "plan";
  const [chip, setChip] = useState<StatChip | null>(null);
  if (!reading) return null;
  const { state, range, setRange, reload, askBoard, worktreePath } = reading;
  const result = state.result;

  /** Uncommitted files can be staged; a file only in commits has nothing to stage. */
  const stageAction = (file: string): "stage" | "unstage" | null => {
    const entries = workingFiles.filter((entry) => entry.path === file);
    if (entries.some((entry) => entry.state === "unstaged" || entry.state === "untracked")) return "stage";
    return entries.some((entry) => entry.state === "staged") ? "unstage" : null;
  };

  const fileRow = (file: string) => {
    const action = stageAction(file);
    const slash = file.lastIndexOf("/");
    return (
      <li key={file} className="group flex items-center gap-1.5 rounded px-2 py-0.5 text-[13px] hover:bg-tint">
        <button type="button" onClick={() => onOpenDiff(file)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          <FileIcon name={baseName(file)} />
          <span className="shrink-0">{baseName(file)}</span>
          <span className="truncate text-[12px] text-muted">{slash > 0 ? file.slice(0, slash) : ""}</span>
        </button>
        {action && (
          <button
            type="button"
            title={action === "stage" ? "스테이지" : "스테이지 취소"}
            aria-label={`${baseName(file)} ${action === "stage" ? "스테이지" : "스테이지 취소"}`}
            onClick={() => onStage([file], action)}
            className="rounded px-1.5 font-mono text-[14px] leading-none text-muted opacity-0 group-hover:opacity-100 hover:bg-tint-2 hover:text-fg"
          >
            {action === "stage" ? "+" : "−"}
          </button>
        )}
      </li>
    );
  };

  const sections = (list: SideSection[]) =>
    list.map((section, index) => (
      <section key={section.title ?? `section-${index}`} className={`flex flex-col gap-2 ${section.title ? "" : "border-t border-hair pt-3"}`}>
        {section.title && <h3 className="px-2 text-[12px] font-semibold text-muted">{section.title}</h3>}
        {section.groups.map((group) => {
          const title = group.label ? `${group.label} ${group.title}` : group.title;
          const { key } = group;
          return (
            <div key={key ?? group.title}>
              {key ? (
                <button
                  type="button"
                  onClick={() => onOpenItem(key, title)}
                  className={`flex w-full items-baseline gap-1.5 rounded px-2 py-0.5 text-left text-[13px] font-semibold hover:bg-tint ${group.files.length === 0 ? "text-faint" : ""}`}
                >
                  {group.label && <span className="shrink-0 font-mono text-[12px] font-normal text-muted">{group.label}</span>}
                  <span className="truncate">{group.title}</span>
                  <span className="ml-auto shrink-0 text-[11px] font-normal text-muted">{group.files.length}</span>
                </button>
              ) : (
                <p className="px-2 py-0.5 text-[13px] font-semibold text-muted">{group.title}</p>
              )}
              {group.files.length > 0 && <ul className="flex flex-col pl-3">{group.files.map(fileRow)}</ul>}
            </div>
          );
        })}
      </section>
    ));

  const body = (loaded: IntentDiffResult) => {
    if (chip) {
      const label = CHIPS.find((item) => item.key === chip)?.label ?? "";
      const files = chipFiles(loaded, chip);
      return (
        <section className="flex flex-col gap-1">
          <div className="flex items-center gap-1 rounded bg-tint px-2 py-1 text-[12px] font-semibold">
            <span>
              {label} · 파일 {files.length}
            </span>
            <button
              type="button"
              aria-label={`${label} 필터 풀기`}
              title="필터 풀기"
              onClick={() => setChip(null)}
              className="ml-auto rounded px-1 text-[14px] leading-none text-muted hover:bg-tint-2 hover:text-fg"
            >
              ×
            </button>
          </div>
          <ul className="flex flex-col">{files.map(fileRow)}</ul>
        </section>
      );
    }
    return sections(mode === "feature" ? featureSections(loaded) : planSections(loaded));
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-col gap-2 border-b border-hair px-3 py-2 text-[12px]">
        <div className="flex items-center gap-2">
          <div className="flex rounded-full bg-tint p-0.5 font-semibold">
            {RANGES.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={range === option.key}
                onClick={() => setRange(option.key)}
                className={`rounded-full px-2.5 py-0.5 leading-none ${range === option.key ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={reload} disabled={state.status === "loading"} className="ml-auto text-muted hover:text-fg disabled:opacity-50">
            {state.status === "loading" ? "읽는 중…" : "다시 읽기"}
          </button>
        </div>
        <div className="flex rounded-md bg-tint p-0.5 font-semibold">
          {MODES.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={mode === option.key}
              onClick={() => {
                writeMode([option.key]);
                setChip(null);
              }}
              className={`flex-1 rounded px-2 py-1 leading-none ${mode === option.key ? "bg-bg text-fg" : "text-muted hover:text-fg"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {mode !== "classic" && result && (
          <>
            <div className="flex flex-wrap gap-1">
              {CHIPS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={chip === item.key}
                  onClick={() => setChip(chip === item.key ? null : item.key)}
                  className={`rounded-full px-2 py-0.5 ${chip === item.key ? "bg-fg text-bg" : "bg-tint hover:bg-tint-2"}`}
                >
                  <span className={chip === item.key ? "" : "text-muted"}>{item.label}</span>{" "}
                  <span className={`font-semibold ${chip === item.key ? "" : item.tone}`}>{result.stats[item.key]}</span>
                </button>
              ))}
            </div>
            <FixFromConclusions
              worktreePath={worktreePath}
              threads={askBoard.threads}
              markSent={(threadIds) => askBoard.conclude({ type: "sent", threadIds })}
              onReload={reload}
            />
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 py-3">
        {mode === "classic" ? (
          <div className="px-1">{classic}</div>
        ) : result ? (
          body(result)
        ) : state.status === "error" ? (
          <p className="px-2 text-[13px]">
            <span className="mr-1 font-semibold text-accent">불러오기 실패</span>
            {state.error}
          </p>
        ) : (
          <p className="px-2 text-[13px] text-muted">변경과 세션 기록을 읽는 중이에요…</p>
        )}
      </div>
    </div>
  );
}
