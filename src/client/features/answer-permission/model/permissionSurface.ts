import type { A2uiMessage } from "@/common/a2ui/messages";
import { hardToUndoIn, usesZshOnlySyntax } from "@/common/runner/commandCheck";
import type { RunnerPermission, RunnerPermissionSuggestion } from "@/common/runner/types";
import { button, escapeMarkdown, surface, text, type Component } from "./surfaceParts";

export const PERMISSION_SURFACE = "permission";

const DESTINATION_LABEL: Record<string, string> = {
  session: "이번 세션",
  localSettings: "이 프로젝트 (나만)",
  projectSettings: "이 프로젝트",
  userSettings: "모든 프로젝트",
  cliArg: "실행 인자",
};

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap((item: unknown) => (typeof item === "string" ? [item] : [])) : [];
}

function ruleText(rule: unknown): string | null {
  if (typeof rule !== "object" || rule === null) return null;
  const toolName = str(Reflect.get(rule, "toolName"));
  const content = str(Reflect.get(rule, "ruleContent"));
  if (!toolName) return null;
  return content ? `${toolName}(${content})` : toolName;
}

export function suggestionLabel(suggestion: RunnerPermissionSuggestion): string {
  if (suggestion.type === "addRules" && Array.isArray(suggestion.rules)) {
    const rules = suggestion.rules.flatMap((rule: unknown) => {
      const label = ruleText(rule);
      return label ? [label] : [];
    });
    return `다시 묻지 않기 · ${rules.join(", ")}`;
  }
  if (suggestion.type === "addDirectories") return `폴더 허용 · ${strings(suggestion.directories).join(", ")}`;
  if (suggestion.type === "setMode") return `모드 전환 · ${str(suggestion.mode) ?? ""}`;
  return String(suggestion.type);
}

function inputView({ toolInput }: RunnerPermission): Component[] {
  // ExitPlanMode carries the whole plan as markdown; JSON would show it as one escaped line.
  const plan = str(toolInput.plan);
  if (plan) return [{ id: "input", component: "Card", child: "plan" }, text("plan", plan)];
  const description = str(toolInput.description);
  return [
    { id: "input", component: "Column", children: description ? ["inputBody", "inputNote"] : ["inputBody"] },
    { id: "inputBody", component: "Code", text: str(toolInput.file_path) ?? JSON.stringify(toolInput, null, 2) },
    ...(description ? [text("inputNote", description, "caption")] : []),
  ];
}

/** Whether the command text is open before the person touches it: always when it may be hard to undo or nothing else describes it. */
export function commandOpensFirst({ toolInput }: RunnerPermission): boolean {
  const command = str(toolInput.command);
  return command !== null && (str(toolInput.description) === null || hardToUndoIn(command).length > 0);
}

function commandView(command: string, source: string | null, { denying, commandOpen, permissionMode }: PermissionSurfaceOptions): Component[] {
  const risky = hardToUndoIn(command);
  // The PermissionRequest hook does not carry why Claude Code asked, so the reason is a guess from the command.
  const why = usesZshOnlySyntax(command) ? "Claude Code가 명령의 일부를 해석하지 못해서 물어본 것 같아요" : "이유를 알 수 없어요";
  const parts: Component[] = [
    ...(source ? [text("source", source, "caption")] : []),
    ...(permissionMode === "bypassPermissions" ? [text("why", `왜 묻나요? ${why}`)] : []),
    text("risk", risky.length > 0 ? `되돌리기 어려운 명령: ${escapeMarkdown(risky.join(", "))}` : "되돌리기 어려운 명령: 자동으로 찾지 못했어요. 원문을 확인하세요"),
    { id: "toggleCommand", component: "Button", variant: "borderless", child: "toggleCommandLabel", action: { event: { name: "toggleCommand", context: denying ? { reason: { "@path": "/reason" } } : {} } } },
    text("toggleCommandLabel", commandOpen ? "명령 원문 접기" : "명령 원문 보기"),
    ...(commandOpen ? [{ id: "inputBody", component: "Code", text: command }] : []),
  ];
  return [{ id: "input", component: "Column", children: parts.flatMap(({ id }) => (id === "toggleCommandLabel" ? [] : [id])) }, ...parts];
}

function suggestionButtons(suggestions: RunnerPermissionSuggestion[]): Component[] {
  if (suggestions.length === 0) return [];
  const items = suggestions.flatMap((suggestion, index): Component[] => {
    const destination = typeof suggestion.destination === "string" ? (DESTINATION_LABEL[suggestion.destination] ?? suggestion.destination) : null;
    const id = `suggestion${index}`;
    return [
      { id, component: "Button", variant: "borderless", child: `${id}Body`, action: { event: { name: "allowSuggestion", context: { index } } } },
      { id: `${id}Body`, component: "Row", children: destination ? [`${id}Label`, `${id}Where`] : [`${id}Label`] },
      text(`${id}Label`, escapeMarkdown(suggestionLabel(suggestion))),
      ...(destination ? [text(`${id}Where`, destination, "caption")] : []),
    ];
  });
  return [{ id: "suggestions", component: "Row", children: suggestions.map((_, index) => `suggestion${index}`) }, ...items];
}

interface PermissionSurfaceOptions {
  denying: boolean;
  /** What the person typed so far: a changed surface starts over, so it goes back in. */
  reason: string;
  commandOpen: boolean;
  permissionMode: string | null;
}

/** A tool permission request as an A2UI surface; its actions are allow, allowSuggestion, toggleCommand, openDeny, cancelDeny and deny. */
export function permissionSurface(permission: RunnerPermission, options: PermissionSurfaceOptions): A2uiMessage[] {
  const { denying, reason } = options;
  const command = str(permission.toolInput.command);
  const description = command ? str(permission.toolInput.description) : null;
  const title = text("title", `**${escapeMarkdown(description ?? `${permission.toolName} 실행 허락이 필요해요`)}**`);
  const input = command ? commandView(command, description && `${escapeMarkdown(permission.toolName)} · 에이전트가 적은 설명이에요`, options) : inputView(permission);
  const controls: Component[] = denying
    ? [
        { id: "controls", component: "Column", children: ["reason", "denyButtons"] },
        { id: "reason", component: "TextField", variant: "longText", value: { "@path": "/reason" }, placeholder: "거부 사유 (Claude에게 전달돼요)" },
        { id: "denyButtons", component: "Row", justify: "end", children: ["cancelDeny", "deny"] },
        ...button("cancelDeny", "취소", "cancelDeny"),
        ...button("deny", "거부", "deny", { variant: "primary", context: { reason: { "@path": "/reason" } } }),
      ]
    : [
        { id: "controls", component: "Row", children: ["allow", "openDeny"] },
        ...button("allow", "허용", "allow", { variant: "primary" }),
        ...button("openDeny", "거부", "openDeny"),
      ];
  const extras: Component[] = denying ? [] : suggestionButtons(permission.suggestions);
  const children = ["title", "input", "controls", ...(extras.length > 0 ? ["suggestions"] : [])];
  return surface(
    PERMISSION_SURFACE,
    [{ id: "root", component: "Column", children }, title, ...input, ...controls, ...extras],
    denying ? { reason } : null,
  );
}
