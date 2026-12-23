import { tooLongMessage } from "@/common/actions/limits";
import type { WizardOrigin, WizardTemplate, WorktreePlan } from "@/common/worktreeWizard/types";
import { services } from "@/server/container";

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const REF = /^(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const JIRA_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

/** Field-level problems with a plan the user may have edited; empty when it can be created. */
export function planProblems(plan: WorktreePlan): string[] {
  const problems: string[] = [];
  if (!NAME.test(plan.name)) problems.push("워크트리 이름은 영문·숫자·.-_ 만 쓸 수 있어요");
  if (!REF.test(plan.branch) || plan.branch.endsWith("/")) problems.push("브랜치 이름이 올바르지 않아요");
  if (!REF.test(plan.baseBranch)) problems.push("기준 브랜치 이름이 올바르지 않아요");
  if (plan.reference !== null && !JIRA_KEY.test(plan.reference)) problems.push("Jira 키는 ABC-123 모양이어야 해요");
  const tooLong = tooLongMessage(plan.firstPrompt.length);
  if (tooLong) problems.push(tooLong);
  return problems;
}

export function templateIntent(template: WizardTemplate, plan: WorktreePlan): string {
  return template.intent.trim() || plan.branch;
}

export async function createWorktree(
  origin: WizardOrigin,
  plan: WorktreePlan,
  template: WizardTemplate | null = null,
): Promise<{ path: string; name: string; launchError?: string }> {
  const problems = planProblems(plan);
  if (problems.length > 0) throw new Error(problems.join(" · "));
  const created = await services().worktrees.create({
    projectPath: origin.repoId,
    name: plan.name,
    branch: plan.branch,
    baseBranch: plan.baseBranch,
    parentPath: plan.parent === "from" && origin.from ? origin.from.path : null,
    reference: plan.reference,
    prompt: template ? "" : plan.firstPrompt,
  });
  if (!template) return created;
  try {
    await services().runner.startRun({ templateId: template.id, cwd: created.path, intent: templateIntent(template, plan), start: true });
    return created;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[worktree-wizard] template start failed", created.path, message);
    return { ...created, launchError: `워크트리는 만들었지만 템플릿을 시작하지 못했어요: ${message}` };
  }
}
