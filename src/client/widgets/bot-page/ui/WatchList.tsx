"use client";

import { WATCH_SOURCES, type BotWatch, type WatchSource } from "@/common/bots/types";

export interface WatchProject {
  path: string;
  name: string;
}

interface WatchListProps {
  watch: BotWatch[];
  projects: WatchProject[];
  onChange: (watch: BotWatch[]) => void;
}

const SOURCE_LABEL: Record<WatchSource, string> = {
  slackChannels: "Slack 채널",
  jiraProjects: "Jira 프로젝트",
  notionPages: "Notion 페이지",
  figmaFiles: "Figma 파일",
};

const FIELD_LABEL = "text-[11px] font-semibold text-muted";
const AREA = "min-h-16 resize-y rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

function lines(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter(Boolean);
}

interface WatchBlockProps {
  entry: BotWatch;
  name: string;
  onChange: (entry: BotWatch) => void;
  onRemove: () => void;
}

function WatchBlock({ entry, name, onChange, onRemove }: WatchBlockProps) {
  return (
    <li className="flex flex-col gap-2 rounded-[10px] p-3 shadow-[inset_0_0_0_1px_var(--hair)]" data-watch-project={entry.project}>
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-semibold">{name}</span>
        <button type="button" onClick={onRemove} className="ml-auto text-[12px] text-muted hover:text-fg">
          빼기
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {WATCH_SOURCES.map((source) => (
          <label key={source} className="flex flex-col gap-1">
            <span className={FIELD_LABEL}>{SOURCE_LABEL[source]}</span>
            <textarea
              aria-label={`${name} ${SOURCE_LABEL[source]}`}
              defaultValue={entry[source].join("\n")}
              placeholder="한 줄에 하나씩"
              onBlur={(event: React.FocusEvent<HTMLTextAreaElement>) => onChange({ ...entry, [source]: lines(event.target.value) })}
              className={AREA}
            />
          </label>
        ))}
      </div>
    </li>
  );
}

export function WatchList({ watch, projects, onChange }: WatchListProps) {
  const nameOf = (path: string) => projects.find((project) => project.path === path)?.name ?? path;
  const addable = projects.filter((project) => !watch.some((entry) => entry.project === project.path));

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className={FIELD_LABEL}>감시 목록</legend>
      <ul className="mt-1.5 flex flex-col gap-2">
        {watch.map((entry) => (
          <WatchBlock
            key={entry.project}
            entry={entry}
            name={nameOf(entry.project)}
            onChange={(next) => onChange(watch.map((each) => (each.project === next.project ? next : each)))}
            onRemove={() => onChange(watch.filter((each) => each.project !== entry.project))}
          />
        ))}
      </ul>
      {addable.length > 0 && (
        <select
          aria-label="감시할 프로젝트 더하기"
          value=""
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
            if (event.target.value) onChange([...watch, { project: event.target.value, slackChannels: [], jiraProjects: [], notionPages: [], figmaFiles: [] }]);
          }}
          className="self-start rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none"
        >
          <option value="">+ 프로젝트 더하기</option>
          {addable.map((project) => (
            <option key={project.path} value={project.path}>
              {project.name}
            </option>
          ))}
        </select>
      )}
    </fieldset>
  );
}
