import { ASK_USER_QUESTION, questionsOf } from "../../src/common/runner/questions.ts";
import { hardToUndoIn, usesZshOnlySyntax } from "../../src/common/runner/commandCheck.ts";
import type { RunnerPermission, RunnerPermissionAnswer, RunnerPermissionSuggestion } from "../../src/common/runner/types.ts";

export const PERMISSION_HOLD_MS = 590_000;
export const DENIED_MESSAGE = "The user denied this from the sia dashboard.";
export const RESEND_MESSAGE =
  "sia sent this back without asking the user: Claude Code cannot read its zsh-only syntax, such as ${(f)x}, ${${x}...} or ${=x}. It did not run. Send the same work again in plain syntax that bash and zsh both read, for example `while IFS= read -r line`, and keep to that syntax for the rest of the session. If any part deletes or overwrites something, do not send that part again: ask the user.";

export type PermissionDecision =
  | { behavior: "allow"; updatedPermissions?: RunnerPermissionSuggestion[]; updatedInput?: Record<string, unknown> }
  | { behavior: "deny"; message: string };

export interface PermissionHookOutput {
  hookSpecificOutput?: { hookEventName: "PermissionRequest"; decision: PermissionDecision };
}

export interface PermissionRequestInput {
  toolName: string;
  toolInput: Record<string, unknown>;
  suggestions: RunnerPermissionSuggestion[];
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

export function permissionInputOf(body: unknown): PermissionRequestInput | null {
  const raw = record(body);
  const toolName = raw?.tool_name;
  const toolInput = record(raw?.tool_input);
  if (typeof toolName !== "string" || !toolInput) return null;
  if (toolName === ASK_USER_QUESTION && questionsOf({ toolName, toolInput }).length === 0) return null;
  const suggestions = Array.isArray(raw?.permission_suggestions)
    ? raw.permission_suggestions.flatMap((item: unknown) => {
        const suggestion = record(item);
        return suggestion && typeof suggestion.type === "string" ? [suggestion] : [];
      })
    : [];
  return { toolName, toolInput, suggestions };
}

/** In bypass mode Claude Code still asks about a command it cannot read. The agent can rewrite that one; a person cannot judge it. */
export function canSendBack({ toolName, toolInput }: PermissionRequestInput, permissionMode: unknown): boolean {
  const command = toolInput.command;
  return permissionMode === "bypassPermissions" && toolName === "Bash" && typeof command === "string" && usesZshOnlySyntax(command) && hardToUndoIn(command).length === 0;
}

export function decisionFor(permission: RunnerPermission, answer: RunnerPermissionAnswer): PermissionDecision | null {
  if (answer.behavior === "deny") return { behavior: "deny", message: answer.message };
  if (answer.behavior === "answer") {
    const asked = new Set(questionsOf(permission).map((question) => question.question));
    const keys = Object.keys(answer.answers);
    if (asked.size === 0 || keys.length === 0 || keys.some((key) => !asked.has(key))) return null;
    return { behavior: "allow", updatedInput: { ...permission.toolInput, answers: answer.answers } };
  }
  if (answer.suggestionIndex === null) return { behavior: "allow" };
  const suggestion = permission.suggestions[answer.suggestionIndex];
  return suggestion ? { behavior: "allow", updatedPermissions: [suggestion] } : null;
}

export function hookOutput(decision: PermissionDecision): PermissionHookOutput {
  return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision } };
}

export function answerOf(body: unknown): { requestId: string; answer: RunnerPermissionAnswer } | null {
  const raw = record(body);
  const requestId = raw?.requestId;
  const answer = record(raw?.answer);
  if (typeof requestId !== "string" || !answer) return null;
  if (answer.behavior === "deny") {
    return { requestId, answer: { behavior: "deny", message: typeof answer.message === "string" && answer.message.trim() ? answer.message : DENIED_MESSAGE } };
  }
  if (answer.behavior === "answer") {
    const answers = record(answer.answers);
    if (!answers || !Object.values(answers).every((value: unknown) => typeof value === "string")) return null;
    return { requestId, answer: { behavior: "answer", answers: Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, String(value)])) } };
  }
  if (answer.behavior !== "allow") return null;
  const index = answer.suggestionIndex;
  if (index !== null && !(typeof index === "number" && Number.isInteger(index) && index >= 0)) return null;
  return { requestId, answer: { behavior: "allow", suggestionIndex: index } };
}
