import type { AgentLaunch, RunnerLaunchRequest, RunnerSession, RunnerSessionKind, SecretRef } from "../../src/common/runner/types.ts";

export const SESSIONS_FILE = "sessions.json";

export interface SavedSession {
  id: string;
  cwd: string;
  kind: RunnerSessionKind;
  prompted: boolean;
  startedAt: number;
  /** A shell's title, so it comes back under the same name. */
  title?: string;
  /** A canvas agent's harness, secret names and model, so it comes back the same way. */
  agent?: AgentLaunch;
}

export interface RestoreRequest {
  launch: RunnerLaunchRequest;
  startedAt: number;
  /** A shell's saved id, reused so links to it survive a daemon restart. */
  id?: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

export function savedSessionsOf(sessions: RunnerSession[]): SavedSession[] {
  return sessions
    .filter((session) => session.status !== "exited")
    // Resume the conversation the terminal ended on, which differs from `id` after `/resume`.
    .map(({ id, conversationId, cwd, kind, prompted, startedAt, title, agent }) => ({
      id: conversationId ?? id,
      cwd,
      kind,
      prompted,
      startedAt,
      ...(title ? { title } : {}),
      ...(agent ? { agent } : {}),
    }))
    .sort((a, b) => a.startedAt - b.startedAt);
}

export function parseSavedSessions(body: unknown): SavedSession[] {
  const list = record(body)?.sessions;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown) => {
    const raw = record(item);
    if (!raw) return [];
    const { id, cwd, kind, prompted, startedAt, title } = raw;
    if (typeof id !== "string" || !id || typeof cwd !== "string" || !cwd.startsWith("/")) return [];
    if (kind !== "claude" && kind !== "shell") return [];
    if (typeof prompted !== "boolean" || typeof startedAt !== "number" || !Number.isFinite(startedAt)) return [];
    const agent = agentOf(raw.agent);
    return [{ id, cwd, kind, prompted, startedAt, ...(typeof title === "string" && title ? { title } : {}), ...(agent ? { agent } : {}) }];
  });
}

const textOrNull = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function agentOf(value: unknown): AgentLaunch | null {
  const raw = record(value);
  if (!raw || typeof raw.harness !== "string" || !Array.isArray(raw.secrets)) return null;
  const secrets = raw.secrets.flatMap((item: unknown): SecretRef[] => {
    const ref = record(item);
    return ref && typeof ref.item === "string" && typeof ref.key === "string" ? [{ item: ref.item, key: ref.key }] : [];
  });
  return { harness: raw.harness, secrets, model: textOrNull(raw.model), effort: textOrNull(raw.effort) };
}

/** The launch fields that bring a canvas agent back with the same rules, secrets and model. */
function agentLaunchOf(agent: AgentLaunch | undefined): Partial<RunnerLaunchRequest> {
  if (!agent) return {};
  return {
    ...(agent.harness ? { harness: agent.harness } : {}),
    ...(agent.secrets.length > 0 ? { secrets: agent.secrets } : {}),
    ...(agent.model ? { model: agent.model } : {}),
    ...(agent.effort ? { effort: agent.effort } : {}),
  };
}

export function restoreRequestsOf(saved: SavedSession[]): RestoreRequest[] {
  return [...saved]
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((session): RestoreRequest =>
      session.kind === "shell"
        ? { startedAt: session.startedAt, id: session.id, launch: { cwd: session.cwd, kind: "shell", ...(session.title ? { title: session.title } : {}) } }
        : {
            startedAt: session.startedAt,
            launch: { ...(session.prompted ? { cwd: session.cwd, resumeSessionId: session.id } : { cwd: session.cwd }), ...agentLaunchOf(session.agent) },
          },
    );
}
