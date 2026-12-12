import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { TodoCard } from "@/common/todos/types";
import type { FlowTaskSummary } from "@/common/workflow/types";

export function agentCard(overrides: Partial<AgentCard> = {}): AgentCard {
  return {
    id: "pane-1",
    worktreeId: "wt-1",
    repo: "repo",
    worktreeName: "wt",
    branch: "feat/x",
    worktreePath: "/tmp/wt",
    agentType: "claude",
    state: "idle",
    prompt: null,
    title: null,
    session: null,
    lastMessage: null,
    toolName: null,
    backgroundRunning: false,
    subagents: [],
    interrupted: false,
    dormant: false,
    stateSince: null,
    updatedAt: null,
    unread: false,
    terminalHandle: null,
    artifacts: [],
    parentId: null,
    model: null,
    context: null,
    effort: null,
    permissionMode: null,
    permission: null,
    orchestration: null,
    ...overrides,
  };
}

export function flowTask(overrides: Partial<FlowTaskSummary> = {}): FlowTaskSummary {
  return {
    taskId: "task",
    title: "Task",
    domain: "domain",
    branch: null,
    pageIndex: null,
    grillPage: null,
    prdExists: false,
    grill: null,
    plan: null,
    screen: null,
    tasks: null,
    verify: null,
    featureDoc: null,
    links: [],
    updatedAt: 0,
    ...overrides,
  };
}

export function worktreeSummary(overrides: Partial<WorktreeSummary> = {}): WorktreeSummary {
  return {
    worktreeId: "wt-1",
    repo: "repo",
    name: "wt",
    branch: "feat/x",
    path: "/tmp/wt",
    projectPath: "/tmp/repo",
    isMain: false,
    parentWorktreeId: null,
    unread: false,
    lastActivityAt: null,
    flowTasks: [],
    otherFlowTasks: [],
    pullRequest: { kind: "none" },
    jira: { kind: "not-applicable" },
    featureId: null,
    ...overrides,
  };
}

export function todoCard(overrides: Partial<TodoCard> = {}): TodoCard {
  return {
    id: "card-1",
    title: "Card",
    memo: "",
    statusId: "st-todo",
    jira: [],
    links: [],
    sessionIds: [],
    ignoredSessionIds: [],
    repo: null,
    worktreePath: null,
    hidden: false,
    agentMovedAt: null,
    doneSuggestedAt: null,
    pendingLaunch: null,
    doneAt: null,
    archivedAt: null,
    origin: null,
    dueDate: null,
    startDate: null,
    jiraParent: null,
    jiraParentChecked: false,
    assignee: null,
    kind: null,
    nowLine: null,
    activity: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}
