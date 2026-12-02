import type { LinkKind } from "@/common/orchestration/types";
import type { RunnerLaunchRequest } from "@/common/runner/types";

export interface TerminalRunner {
  launch: (request: RunnerLaunchRequest) => Promise<{ id: string }>;
  connect: (from: string, to: string, kind: LinkKind, prompt: string | null) => Promise<void>;
}

export interface OpenTerminalRequest {
  worktreePath: string;
  openedFrom?: { sessionId: string; title: string } | undefined;
}

/**
 * A terminal opened from a session is named after that session and hangs off it on the canvas by a
 * delegate line with no prompt, so nothing is sent to either side. One opened from a worktree, the
 * quick menu or the 시아 button stays unnamed and unlinked.
 */
export async function openTerminal(runner: TerminalRunner, { worktreePath, openedFrom }: OpenTerminalRequest): Promise<void> {
  const shell = await runner.launch({ cwd: worktreePath, kind: "shell", ...(openedFrom ? { title: openedFrom.title.trim() } : {}) });
  if (openedFrom) await runner.connect(openedFrom.sessionId, shell.id, "delegate", null);
}
