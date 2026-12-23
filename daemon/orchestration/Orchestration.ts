import {
  CONDUCTOR_SCOPE_KINDS,
  LINK_KINDS,
  MAX_TRIPS,
  type Conductor,
  type ConductorLaunch,
  type LinkKind,
  type OrchestrationLink,
  type ProjectRequest,
  type WorktreeRequest,
} from "../../src/common/orchestration/types.ts";
import type { RunnerSession } from "../../src/common/runner/types.ts";

export const ORCHESTRATION_FILE = "orchestration.json";

/** A daemon-written prompt that has not shown up as UserPromptSubmit yet; stale ones stop blocking the queue. */
const INFLIGHT_MS = 15_000;

export interface OrchestrationDeps {
  get: (id: string) => RunnerSession | null;
  /** Pastes `text` into the session's terminal and presses Enter. */
  send: (id: string, text: string) => void;
  onChange: () => void;
  /** Every worktree folder of a project right now; a plain folder project is just itself. */
  worktreesOf?: (project: string) => Promise<string[]>;
  /** Address a session can curl to read another session's terminal output as plain text. */
  logUrl?: (id: string) => string;
  now?: () => number;
  newId?: () => string;
}

export interface SavedOrchestration {
  conductors: Record<string, Conductor>;
  links: OrchestrationLink[];
}

interface Pending {
  text: string;
  link: string | null;
  /** The person's own words from the chat, not something the daemon or another session wrote. */
  byPerson: boolean;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function conductorOf(value: unknown): Conductor | null {
  const raw = record(value);
  const scope = record(raw?.scope);
  if (!raw || !scope) return null;
  const kind = CONDUCTOR_SCOPE_KINDS.find((item) => item === scope.kind);
  if (!kind || typeof scope.root !== "string") return null;
  // Saved before scopes were kept per project: a project conductor covered its own project.
  const projects = Array.isArray(scope.projects) ? strings(scope.projects) : kind === "project" ? [scope.root] : [];
  return {
    scope: { kind, root: scope.root, paths: strings(scope.paths), projects },
    knownProjects: strings(raw.knownProjects),
    worktreeRequest: null,
    projectRequest: null,
    bot: typeof raw.bot === "string" ? raw.bot : null,
    ...(typeof raw.cardId === "string" ? { cardId: raw.cardId } : {}),
    ...(raw.workersReadOnly === true ? { workersReadOnly: true } : {}),
  };
}

function linkOf(value: unknown): OrchestrationLink | null {
  const raw = record(value);
  if (!raw) return null;
  const kind = LINK_KINDS.find((item) => item === raw.kind);
  const { id, from, to, prompt, trips, paused, createdAt, label, opened } = raw;
  if (!kind || typeof id !== "string" || typeof from !== "string" || typeof to !== "string") return null;
  return {
    id,
    kind,
    from,
    to,
    prompt: typeof prompt === "string" ? prompt : null,
    trips: typeof trips === "number" ? trips : 0,
    paused: paused === true,
    createdAt: typeof createdAt === "number" ? createdAt : 0,
    ...(typeof label === "string" && label ? { label } : {}),
    ...(opened === true ? { opened } : {}),
  };
}

export function parseSavedOrchestration(body: unknown): SavedOrchestration {
  const raw = record(body);
  const conductors = Object.fromEntries(
    Object.entries(record(raw?.conductors) ?? {}).flatMap(([id, value]) => {
      const conductor = conductorOf(value);
      return conductor ? [[id, conductor]] : [];
    }),
  );
  const links = (Array.isArray(raw?.links) ? raw.links : []).flatMap((item: unknown) => {
    const link = linkOf(item);
    return link ? [link] : [];
  });
  return { conductors, links };
}

export function isWithin(cwd: string, folder: string): boolean {
  return cwd === folder || cwd.startsWith(`${folder.replace(/\/+$/, "")}/`);
}

export function reportText(from: RunnerSession, answer: string | null): string {
  const body = answer?.trim() || "(마지막 답을 읽지 못했어요. read_result 도구로 다시 확인해 주세요.)";
  return `[sia] 세션 ${from.id} (${from.cwd})이 할 일을 마치고 보고했어요.\n\n${body}`;
}

export function delegateText(from: RunnerSession, prompt: string): string {
  return `[sia] 세션 ${from.id} (${from.cwd})이 이 일을 맡겼어요. 마치면 마지막 답이 그 세션에 보고돼요.\n\n${prompt.trim()}`;
}

export function revisedText(from: RunnerSession, prompt: string): string {
  return `[sia] 세션 ${from.id} (${from.cwd})이 맡긴 일을 고쳤어요. 앞서 받은 내용 대신 아래 내용으로 이어서 해 주세요.\n\n${prompt.trim()}`;
}

export function waitingText(from: RunnerSession, toolName: string): string {
  return `[sia] 맡긴 세션 ${from.id} (${from.cwd})이 사람의 답을 기다려요 (${toolName}). 사람이 대시보드에서 답하면 이어서 일하고 보고가 와요.`;
}

export function watchText(from: RunnerSession, logUrl: string): string {
  return [
    `[sia] 터미널 세션 ${from.id} (${from.cwd})을 이 세션에 연결했어요.`,
    "사람이 에러나 로그, 터미널 출력을 말하면 붙여 넣기를 기다리지 말고 아래 명령으로 최근 출력을 직접 읽어 보세요. lines 값으로 줄 수를 정해요.",
    `curl -s '${logUrl}?lines=200'`,
    "지금은 이 안내를 받았다고 한 줄로만 답해 주세요.",
  ].join("\n");
}

export function nextText(from: RunnerSession, prompt: string | null, answer: string | null): string {
  const lead = prompt?.trim() || "앞 세션이 끝났어요. 이어서 맡은 일을 시작해 주세요.";
  const result = answer?.trim() ? `\n\n앞 세션(${from.id})의 마지막 답:\n${answer.trim()}` : "";
  return `[sia] ${lead}${result}`;
}

export class Orchestration {
  #conductors = new Map<string, Conductor>();
  #links: OrchestrationLink[] = [];
  #answers = new Map<string, string>();
  #queues = new Map<string, Pending[]>();
  #fedBy = new Map<string, string>();
  /** The branch a judge agent picked this turn; its labelled lines fire only the picked one. */
  #choices = new Map<string, string>();
  #inflight = new Map<string, number>();
  #held = new Set<string>();
  /** Sessions whose current turn a person's own words started. */
  #personTurns = new Set<string>();
  /** For a prompt the daemon put in and that is not submitted yet: whether it holds the person's own words. */
  #given = new Map<string, boolean>();
  /** Sessions a person pressed Enter in since the last prompt. */
  #entered = new Set<string>();
  #deps: Required<OrchestrationDeps>;

  constructor(deps: OrchestrationDeps) {
    this.#deps = {
      now: Date.now,
      newId: () => crypto.randomUUID(),
      worktreesOf: async (project) => [project],
      logUrl: (id) => `http://127.0.0.1/sessions/${id}/log`,
      ...deps,
    };
  }

  load(saved: SavedOrchestration): void {
    this.#conductors = new Map(Object.entries(saved.conductors));
    this.#links = [...saved.links];
  }

  /** Persisted under the id a restart resumes with — the conversation the terminal ended on. */
  snapshot(sessions: RunnerSession[]): SavedOrchestration {
    const keyOf = new Map(sessions.map((session) => [session.id, session.conversationId ?? session.id]));
    const key = (id: string) => keyOf.get(id) ?? id;
    return {
      conductors: Object.fromEntries([...this.#conductors].map(([id, conductor]) => [key(id), { ...conductor, worktreeRequest: null, projectRequest: null }])),
      links: this.#links.map((link) => ({ ...link, from: key(link.from), to: key(link.to) })),
    };
  }

  /** Drops what points at sessions that no longer exist. */
  prune(liveIds: ReadonlySet<string>): void {
    const conductors = [...this.#conductors.keys()].filter((id) => !liveIds.has(id));
    const links = this.#links.filter((link) => !liveIds.has(link.from) || !liveIds.has(link.to));
    if (conductors.length === 0 && links.length === 0) return;
    conductors.forEach((id) => this.#conductors.delete(id));
    this.#links = this.#links.filter((link) => !links.includes(link));
    [this.#answers, this.#queues, this.#fedBy, this.#inflight, this.#given].forEach((map) => {
      [...map.keys()].filter((id) => !liveIds.has(id)).forEach((id) => map.delete(id));
    });
    [this.#held, this.#personTurns, this.#entered].forEach((ids) => {
      [...ids].filter((id) => !liveIds.has(id)).forEach((id) => ids.delete(id));
    });
    this.#deps.onChange();
  }

  decorate(sessions: RunnerSession[]): RunnerSession[] {
    return sessions.map((session) => ({
      ...session,
      orchestration: {
        conductor: this.#conductors.get(session.id) ?? null,
        parentId: this.parentOf(session.id),
        links: this.#links.filter((link) => link.from === session.id),
      },
    }));
  }

  conductor(id: string): Conductor | null {
    return this.#conductors.get(id) ?? null;
  }

  isConductor(id: string): boolean {
    return this.#conductors.has(id);
  }

  parentOf(id: string): string | null {
    return this.#links.find((link) => link.kind === "delegate" && link.to === id)?.from ?? null;
  }

  /** The bot that handed this session its work, directly or through the conductors it opened. */
  botAbove(id: string, seen: ReadonlySet<string> = new Set([id])): string | null {
    const parent = this.parentOf(id);
    if (!parent || seen.has(parent)) return null;
    return this.#conductors.get(parent)?.bot ?? this.botAbove(parent, new Set([...seen, parent]));
  }

  links(): OrchestrationLink[] {
    return [...this.#links];
  }

  lastAnswer(id: string): string | null {
    return this.#answers.get(id) ?? null;
  }

  addConductor(id: string, launch: ConductorLaunch): Conductor {
    const conductor: Conductor = {
      scope: launch.scope,
      knownProjects: [...launch.knownProjects],
      worktreeRequest: null,
      projectRequest: null,
      bot: launch.bot ?? null,
      ...(launch.cardId ? { cardId: launch.cardId } : {}),
      ...(launch.workersReadOnly ? { workersReadOnly: true } : {}),
    };
    this.#conductors.set(id, conductor);
    this.#deps.onChange();
    return conductor;
  }

  addScopePath(conductorId: string, folder: string): boolean {
    const conductor = this.#conductors.get(conductorId);
    if (!conductor) return false;
    const paths = conductor.scope.paths.includes(folder) ? conductor.scope.paths : [...conductor.scope.paths, folder];
    this.#conductors.set(conductorId, { ...conductor, scope: { ...conductor.scope, paths } });
    this.#deps.onChange();
    return true;
  }

  /** Worktree folders the conductor may open sessions in right now, its projects' current worktrees included. */
  async scopeFolders(conductorId: string): Promise<string[]> {
    const conductor = this.#conductors.get(conductorId);
    if (!conductor) return [];
    const projects = await this.scopeProjects(conductorId);
    return [...new Set([...conductor.scope.paths, ...projects.flatMap((entry) => [entry.path, ...entry.worktrees])])];
  }

  /** Each project in scope with its worktree folders as git lists them now. */
  async scopeProjects(conductorId: string): Promise<{ path: string; worktrees: string[] }[]> {
    const conductor = this.#conductors.get(conductorId);
    if (!conductor) return [];
    return Promise.all(
      conductor.scope.projects.map(async (project) => ({ path: project, worktrees: await this.#deps.worktreesOf(project).catch(() => [project]) })),
    );
  }

  async inScope(conductorId: string, cwd: string): Promise<boolean> {
    return (await this.scopeFolders(conductorId)).some((folder) => isWithin(cwd, folder));
  }

  requestProject(conductorId: string, request: Omit<ProjectRequest, "id" | "requestedAt">): ProjectRequest | null {
    const conductor = this.#conductors.get(conductorId);
    if (!conductor) return null;
    const projectRequest = { ...request, id: this.#deps.newId(), requestedAt: this.#deps.now() };
    this.#conductors.set(conductorId, { ...conductor, projectRequest });
    this.#deps.onChange();
    return projectRequest;
  }

  /** Settles the pending project request; `path` is the project folder the person allowed, null when declined. */
  settleProject(conductorId: string, requestId: string, path: string | null, error?: string): ProjectRequest | null {
    const conductor = this.#conductors.get(conductorId);
    const request = conductor?.projectRequest;
    if (!conductor || !request || request.id !== requestId) return null;
    const projects = path && !conductor.scope.projects.includes(path) ? [...conductor.scope.projects, path] : conductor.scope.projects;
    this.#conductors.set(conductorId, { ...conductor, scope: { ...conductor.scope, projects }, projectRequest: null });
    this.#deps.onChange();
    const text = path
      ? `[sia] 프로젝트 ${path}를 맡겨 줬어요. list_worktrees로 워크트리를 보고 start_session으로 세션을 열 수 있어요.`
      : `[sia] 프로젝트 ${request.path}는 맡기지 않았어요.${error ? ` (${error})` : " 사람이 거절했어요."}`;
    this.deliver(conductorId, text, null);
    return request;
  }

  requestWorktree(conductorId: string, request: Omit<WorktreeRequest, "id" | "requestedAt">): WorktreeRequest | null {
    const conductor = this.#conductors.get(conductorId);
    if (!conductor) return null;
    const worktreeRequest = { ...request, id: this.#deps.newId(), requestedAt: this.#deps.now() };
    this.#conductors.set(conductorId, { ...conductor, worktreeRequest });
    this.#deps.onChange();
    return worktreeRequest;
  }

  /**
   * Settles the pending worktree request; `path` is the created folder, null when the person declined.
   * Returns the settled request so the caller can open its first worker.
   */
  settleWorktree(conductorId: string, requestId: string, path: string | null, error?: string): WorktreeRequest | null {
    const conductor = this.#conductors.get(conductorId);
    const request = conductor?.worktreeRequest;
    if (!conductor || !request || request.id !== requestId) return null;
    const paths = path && !conductor.scope.paths.includes(path) ? [...conductor.scope.paths, path] : conductor.scope.paths;
    this.#conductors.set(conductorId, { ...conductor, scope: { ...conductor.scope, paths }, worktreeRequest: null });
    this.#deps.onChange();
    const next = request.prompt ? "첫 요청을 담아 이 폴더에 일꾼을 열었어요. 끝나면 보고가 와요." : "start_session으로 이 폴더에 세션을 열 수 있어요.";
    const text = path
      ? `[sia] 요청한 워크트리 '${request.branch}'를 만들었어요: ${path}\n${next}`
      : `[sia] 요청한 워크트리 '${request.branch}'는 만들지 않았어요.${error ? ` (${error})` : " 사람이 거절했어요."}`;
    this.deliver(conductorId, text, null);
    return request;
  }

  /** A delegate `prompt` is sent to `to` right away; report / next prompts wait for `from` to stop. */
  connect(from: string, to: string, kind: LinkKind, prompt: string | null = null, label: string | null = null): OrchestrationLink | null {
    if (from === to || !this.#deps.get(from) || !this.#deps.get(to)) return null;
    const found = this.#links.find((link) => link.from === from && link.to === to && link.kind === kind);
    const relabelled = found && label !== null && found.label !== label ? { ...found, label } : null;
    if (relabelled) this.#replace(relabelled);
    const existing = relabelled ?? found;
    const link: OrchestrationLink = existing ?? {
      id: this.#deps.newId(),
      kind,
      from,
      to,
      prompt,
      trips: 0,
      paused: false,
      createdAt: this.#deps.now(),
      ...(label ? { label } : {}),
    };
    if (!existing) {
      this.#links = [...this.#links, link];
      this.#deps.onChange();
    }
    // A delegate line drawn by a person carries the work itself: it goes to the worker now, and the
    // worker's answer comes back to the delegator, so neither side is left guessing what the line means.
    const delegator = this.#deps.get(from);
    if (kind === "delegate" && prompt && delegator) {
      this.connect(to, from, "report");
      this.deliver(to, delegateText(delegator, prompt), link.id);
    }
    if (kind === "watch" && !existing && delegator) this.deliver(to, watchText(delegator, this.#deps.logUrl(from)), null);
    return link;
  }

  /** Links a terminal to the session that opened it with its tool; a person's terminal gets a plain delegate line. */
  connectOpened(owner: string, terminal: string): void {
    const link = this.connect(owner, terminal, "delegate");
    if (link) this.#replace({ ...link, opened: true });
  }

  /** The terminals a session opened with its tool. */
  terminalsOf(owner: string): string[] {
    return this.#links.flatMap((link) => (link.opened && link.from === owner ? [link.to] : []));
  }

  /** The conversation of `from` goes on in `to`, which takes over the terminals it opened. */
  moveTerminals(from: string, to: string): void {
    this.#links = this.#links.map((link) => (link.opened && link.from === from ? { ...link, from: to } : link));
    this.#deps.onChange();
  }

  /** The branch names on a session's outgoing next lines: what a judge agent picks from. */
  branchesOf(id: string): string[] {
    return this.#links.flatMap((link) => (link.from === id && link.kind === "next" && link.label ? [link.label] : []));
  }

  /** Records a judge's pick for this turn; `allowed` adds the labels its canvas arrows carry. */
  choose(id: string, label: string, allowed: readonly string[] = this.branchesOf(id)): boolean {
    if (!allowed.includes(label)) return false;
    this.#choices.set(id, label);
    return true;
  }

  disconnect(linkId: string): boolean {
    const before = this.#links.length;
    this.#links = this.#links.filter((link) => link.id !== linkId);
    if (this.#links.length === before) return false;
    this.#deps.onChange();
    return true;
  }

  /**
   * A delegate line's work still waiting in the worker's queue is swapped for the new text; once it went
   * out, the revision follows it. A next line's text is only read at the next stop.
   */
  edit(linkId: string, prompt: string | null): boolean {
    const link = this.#links.find((item) => item.id === linkId);
    if (!link || link.kind === "report" || link.kind === "watch") return false;
    const text = prompt?.trim() ? prompt : null;
    if (link.kind === "delegate" && !text) return false;
    if (text === link.prompt) return true;
    this.#replace({ ...link, prompt: text });
    const delegator = this.#deps.get(link.from);
    if (link.kind !== "delegate" || !text || !delegator) return true;
    const queue = this.#queues.get(link.to) ?? [];
    if (queue.some((item) => item.link === link.id)) {
      this.#queues.set(link.to, queue.map((item) => (item.link === link.id ? { ...item, text: delegateText(delegator, text) } : item)));
    } else {
      this.deliver(link.to, revisedText(delegator, text), link.id);
    }
    return true;
  }

  resume(linkId: string): boolean {
    const link = this.#links.find((item) => item.id === linkId);
    if (!link) return false;
    this.#replace({ ...link, paused: false, trips: 0 });
    return true;
  }

  /**
   * UserPromptSubmit: a prompt the daemon did not write means a person took over, so bounce counts start
   * over. Returns whether a person wrote it.
   */
  onPrompt(id: string, text = ""): boolean {
    // A prompt nobody typed (one the session scheduled) has no Enter; Claude Code's own notes open with a tag,
    // and so does a long paste, which is the person's.
    const typed = this.#entered.has(id) && text.trim() !== "" && !/^\s*<(?!pasted_content )/.test(text);
    if (this.#given.get(id) ?? typed) this.#personTurns.add(id);
    else this.#personTurns.delete(id);
    this.#given.delete(id);
    this.#entered.delete(id);
    // A pick belongs to the turn it was made in; a turn that never stopped must not choose the next one's branch.
    this.#choices.delete(id);
    if (this.#inflight.has(id)) {
      this.#inflight.delete(id);
      return false;
    }
    this.#fedBy.delete(id);
    const touched = this.#links.filter((link) => link.trips > 0 && (link.from === id || link.to === id));
    touched.forEach((link) => this.#replace({ ...link, trips: 0 }));
    return true;
  }

  /** A person pressed Enter in the session's terminal. */
  personEntered(id: string): void {
    this.#entered.add(id);
  }

  /** The session was opened with a first prompt; `byPerson` when it carries the person's own words. */
  openedWith(id: string, byPerson: boolean): void {
    this.#given.set(id, byPerson);
  }

  /** Whether the turn running now was started by a person's own words; false between turns. */
  inPersonTurn(id: string): boolean {
    return this.#personTurns.has(id);
  }

  /** Stop: the session finished a turn. Fire its report / next lines, then hand it anything queued. */
  /** Ends a turn: fires the lines leaving the session and returns the branch it picked, or null. */
  onStop(id: string, answer: string | null): string | null {
    this.#personTurns.delete(id);
    if (this.#held.has(id)) {
      this.#choices.delete(id);
      this.#inflight.delete(id);
      this.#fedBy.delete(id);
      return null;
    }
    if (answer?.trim()) this.#answers.set(id, answer);
    const picked = this.#choices.get(id);
    this.#inflight.delete(id);
    const from = this.#deps.get(id);
    if (from) {
      const fedBy = this.#links.find((link) => link.id === this.#fedBy.get(id)) ?? null;
      this.#fedBy.delete(id);
      const leaving = this.#links.filter((link) => (link.kind === "report" || link.kind === "next") && link.from === id && !link.paused);
      if (picked === undefined && leaving.some((link) => link.label)) console.warn("[orchestration] turn ended without choose_branch; labelled lines held", id);
      leaving.filter((link) => !link.label || link.label === picked).forEach((link) => this.#fire(link, from, answer, fedBy));
    }
    if (picked !== undefined) this.#choices.delete(id);
    this.flush(id);
    return picked ?? null;
  }

  /**
   * A session handing off to a fresh one: its turn fires no lines and nothing is typed into it, so the
   * waiting messages stay queued for `handover` to move.
   */
  hold(id: string): void {
    this.#held.add(id);
  }

  /** The handoff did not happen: the session takes its lines and queue back. */
  release(id: string): void {
    if (!this.#held.delete(id)) return;
    this.flush(id);
  }

  /** Puts text into a session now if it is free, otherwise queues it until its next Stop. */
  deliver(to: string, text: string, link: string | null, byPerson = false): boolean {
    const target = this.#deps.get(to);
    if (!target || target.status === "exited") return false;
    this.#queues.set(to, [...(this.#queues.get(to) ?? []), { text, link, byPerson }]);
    this.flush(to);
    return true;
  }

  queued(id: string): number {
    return this.#queues.get(id)?.length ?? 0;
  }

  /** Idle, no permission waiting, and nothing the daemon typed in is still on its way to a prompt. */
  isFree(id: string): boolean {
    const target = this.#deps.get(id);
    const sentAt = this.#inflight.get(id);
    return target !== null && !this.#held.has(id) && target.status === "idle" && target.permission === null && (sentAt === undefined || this.#deps.now() - sentAt >= INFLIGHT_MS);
  }

  /**
   * `to` replaces `from`: every line and message waiting for `from` now belongs to `to`. Done before `from`
   * closes, so a report fired in between is not lost.
   */
  handover(from: string, to: string): void {
    const moved = (id: string) => (id === from ? to : id);
    this.#links = this.#links
      .map((link) => ({ ...link, from: moved(link.from), to: moved(link.to) }))
      .filter((link) => link.from !== link.to);
    const waiting = this.#queues.get(from) ?? [];
    this.#queues.delete(from);
    [this.#answers, this.#fedBy, this.#inflight, this.#given].forEach((map) => map.delete(from));
    this.#held.delete(from);
    if (waiting.length > 0) this.#queues.set(to, [...(this.#queues.get(to) ?? []), ...waiting]);
    this.#deps.onChange();
    this.flush(to);
  }

  flush(id: string): void {
    const target = this.#deps.get(id);
    const queue = this.#queues.get(id) ?? [];
    if (!target || queue.length === 0 || this.#held.has(id)) return;
    if (target.status === "exited") {
      this.#queues.delete(id);
      return;
    }
    const sentAt = this.#inflight.get(id);
    const busy = target.status !== "idle" || target.permission !== null || (sentAt !== undefined && this.#deps.now() - sentAt < INFLIGHT_MS);
    if (busy) return;
    const [next, ...rest] = queue;
    if (!next) return;
    this.#queues.set(id, rest);
    this.#inflight.set(id, this.#deps.now());
    this.#given.set(id, next.byPerson);
    if (next.link) this.#fedBy.set(id, next.link);
    else this.#fedBy.delete(id);
    this.#deps.send(id, next.text);
  }

  #fire(link: OrchestrationLink, from: RunnerSession, answer: string | null, fedBy: OrchestrationLink | null): void {
    const bounced = fedBy !== null && fedBy.from === link.to;
    const trips = bounced ? link.trips + 1 : link.trips;
    if (trips >= MAX_TRIPS) {
      console.log("[runner] link paused after bouncing", link.id, link.from, "->", link.to);
      this.#replace({ ...link, trips, paused: true });
      return;
    }
    if (trips !== link.trips) this.#replace({ ...link, trips });
    const text = link.kind === "report" ? reportText(from, answer) : nextText(from, link.prompt, answer);
    this.deliver(link.to, text, link.id);
  }

  #replace(link: OrchestrationLink): void {
    this.#links = this.#links.map((item) => (item.id === link.id ? link : item));
    this.#deps.onChange();
  }
}
