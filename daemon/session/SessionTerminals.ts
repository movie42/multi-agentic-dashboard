import path from "node:path";
import type { RunnerSession } from "../../src/common/runner/types.ts";
import type { Orchestration } from "../orchestration/Orchestration.ts";
import type { SessionRegistry } from "./SessionRegistry.ts";

export interface TerminalRequest {
  cwd: string;
  command: string;
  title: string;
}

export interface SessionTerminalsDeps {
  registry: Pick<SessionRegistry, "list" | "get" | "launch" | "runInShell" | "retitleShell" | "isShellAtRest" | "close" | "whenClosed">;
  orchestration: Pick<Orchestration, "connectOpened" | "terminalsOf" | "moveTerminals">;
}

/** When a session closes a terminal it opened; every place that tells a session about it uses these words. */
export const TERMINAL_CLOSE_RULE =
  "A terminal whose command has finished stays open, whether it succeeded or failed, so the person can read its log; your next start_terminal in that folder uses it again. Close one with close_terminal only when the person asks you to stop its server or to close it.";

/** The start_terminal tool's answer. */
export function openedText({ id, reused }: { id: string; reused: boolean }, { cwd, command }: TerminalRequest): string {
  const lead = reused ? `Reused terminal ${id} in ${cwd}, whose last command had finished,` : `Opened terminal ${id} in ${cwd}`;
  return `${lead}${command ? ` running \`${command}\`` : ""}. read_result shows its recent lines.`;
}

/**
 * The terminals sessions open with their start_terminal tool: a finished one is used again, a session closes its
 * own, and the ones at rest close with it. Terminals a person opened are never touched.
 */
export class SessionTerminals {
  #deps: SessionTerminalsDeps;
  #closedWithOwner = new Set<string>();

  constructor(deps: SessionTerminalsDeps) {
    this.#deps = deps;
    deps.registry.whenClosed((session) => this.#ownerClosed(session));
  }

  /** Nothing here waits, so two calls at once never pick the same terminal for two commands. */
  open(owner: string, { cwd, command, title }: TerminalRequest): { id: string; reused: boolean } {
    const { registry, orchestration } = this.#deps;
    const folder = path.resolve(cwd);
    const resting = orchestration.terminalsOf(owner).find((id) => {
      const session = registry.get(id);
      return session !== null && path.resolve(session.cwd) === folder && registry.isShellAtRest(id);
    });
    const id = resting ?? registry.launch({ cwd, kind: "shell", ...(title ? { title } : {}) }).id;
    if (resting) registry.retitleShell(id, title);
    else orchestration.connectOpened(owner, id);
    registry.runInShell(id, command);
    return { id, reused: resting !== undefined };
  }

  /** False when `owner` did not open this terminal. */
  close(owner: string, id: string): boolean {
    return this.#deps.orchestration.terminalsOf(owner).includes(id) && this.#deps.registry.close(id);
  }

  /** Whether the terminal went away with the session that opened it, so a request to close it too is already met. */
  closedWithOwner(id: string): boolean {
    return this.#closedWithOwner.has(id);
  }

  #ownerClosed(owner: RunnerSession): void {
    const { registry, orchestration } = this.#deps;
    const terminals = orchestration.terminalsOf(owner.id);
    if (terminals.length === 0) return;
    const conversation = owner.conversationId ?? owner.id;
    const resumed = registry
      .list()
      .find((session) => session.kind === "claude" && session.status !== "exited" && (session.id === conversation || session.conversationId === conversation));
    if (resumed) {
      orchestration.moveTerminals(owner.id, resumed.id);
      return;
    }
    terminals
      .filter((id) => registry.isShellAtRest(id))
      .forEach((id) => {
        this.#closedWithOwner.add(id);
        registry.close(id);
      });
  }
}
