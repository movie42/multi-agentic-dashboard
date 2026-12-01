"use client";

import { useQuery } from "@tanstack/react-query";
import { ASSIGNMENT_LABEL, ASSIGNMENT_MODES, FLOW_TEMPLATE_ID, type AssignmentTable, type KindAssignment } from "@/common/bots/assignment";
import { TODO_CARD_KIND_LABEL, TODO_CARD_KINDS } from "@/common/todos/types";
import { templatesQueryOptions } from "@/client/entities/runner";

interface AssignmentEditorProps {
  assignments: AssignmentTable;
  onChange: (assignments: AssignmentTable) => void;
}

const FIELD_LABEL = "text-[11px] font-semibold text-muted";
const SELECT = "rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none";

export function AssignmentEditor({ assignments, onChange }: AssignmentEditorProps) {
  const templates = useQuery(templatesQueryOptions()).data ?? [];
  const set = (kind: keyof AssignmentTable, entry: KindAssignment) => onChange({ ...assignments, [kind]: entry });

  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className={FIELD_LABEL}>종류별 기본 배정</legend>
      <table className="mt-1.5 text-left text-[13px]">
        <thead>
          <tr className={FIELD_LABEL}>
            <th className="py-1 pr-3 font-semibold">종류</th>
            <th className="py-1 pr-3 font-semibold">기본 배정</th>
            <th className="py-1 font-semibold">승인 없이 시작</th>
          </tr>
        </thead>
        <tbody>
          {TODO_CARD_KINDS.map((kind) => {
            const entry = assignments[kind];
            return (
              <tr key={kind} className="border-t border-hair" data-assignment={kind}>
                <td className="py-1.5 pr-3 font-semibold">{TODO_CARD_KIND_LABEL[kind]}</td>
                <td className="flex flex-wrap gap-2 py-1.5 pr-3">
                  <select
                    aria-label={`${TODO_CARD_KIND_LABEL[kind]} 기본 배정`}
                    value={entry.mode}
                    onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                      const mode = ASSIGNMENT_MODES.find((each) => each === event.target.value) ?? entry.mode;
                      set(kind, { mode, templateId: mode === "template" ? (entry.templateId ?? FLOW_TEMPLATE_ID) : null, autoStart: mode === "none" ? false : entry.autoStart });
                    }}
                    className={SELECT}
                  >
                    {ASSIGNMENT_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {ASSIGNMENT_LABEL[mode]}
                      </option>
                    ))}
                  </select>
                  {entry.mode === "template" && (
                    <select
                      aria-label={`${TODO_CARD_KIND_LABEL[kind]} 템플릿`}
                      value={entry.templateId ?? FLOW_TEMPLATE_ID}
                      onChange={(event: React.ChangeEvent<HTMLSelectElement>) => set(kind, { ...entry, templateId: event.target.value })}
                      className={SELECT}
                    >
                      {templates.length === 0 && <option value={entry.templateId ?? FLOW_TEMPLATE_ID}>{entry.templateId ?? FLOW_TEMPLATE_ID}</option>}
                      {templates.map((template) => (
                        <option key={template.id} value={template.id}>
                          {template.name}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td className="py-1.5">
                  <input
                    type="checkbox"
                    aria-label={`${TODO_CARD_KIND_LABEL[kind]} 승인 없이 시작`}
                    checked={entry.autoStart}
                    disabled={entry.mode === "none"}
                    onChange={() => set(kind, { ...entry, autoStart: !entry.autoStart })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </fieldset>
  );
}
