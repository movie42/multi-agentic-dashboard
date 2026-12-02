import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { RunnerSession } from "../../src/common/runner/types.ts";
import type { TodoBoard } from "../../src/common/todos/types.ts";
import { lastAnswerInTranscript } from "../orchestration/lastAnswer.ts";
import { answerLead } from "./cardFacts.ts";
import { claudeTranscripts, projectDirOf } from "./transcripts.ts";

export type SessionState = "waiting" | "working" | "idle" | "exited";

export interface SessionProgress {
  id: string;
  state: SessionState;
  lastAnswer: string | null;
}

export interface GitProgress {
  branch: string | null;
  /** Files changed but not committed. */
  changed: number;
  /** Commits on the branch that the default branch does not have; null when there is no default branch to compare. */
  ahead: number | null;
  lastCommit: string | null;
}

export type PrProgress =
  | { kind: "none" }
  | { kind: "unknown" }
  | { kind: "found"; number: number; state: "OPEN" | "MERGED" | "CLOSED"; isDraft: boolean; url: string };

/** What a card's sessions and worktree show about how far its work got. */
export interface CardProgress {
  title: string;
  sessions: SessionProgress[];
  git: GitProgress | null;
  pr: PrProgress;
}

export interface ProgressPorts {
  session: (id: string) => RunnerSession | null;
  /** The last answer of a Claude session run in `cwd`. */
  answer: (id: string, cwd: string, session: RunnerSession | null) => Promise<string | null>;
  git: (dir: string) => Promise<GitProgress | null>;
  pr: (dir: string, branch: string) => Promise<PrProgress>;
}

const NO_PR: PrProgress = { kind: "none" };

function stateOf(session: RunnerSession | null): SessionState {
  if (!session || session.status === "exited") return "exited";
  if (session.status === "waiting" || session.permission !== null) return "waiting";
  return session.status;
}

/** Every card still on the board with a session or a worktree, read through what its sessions actually did. */
export async function gatherProgress(board: TodoBoard, ports: ProgressPorts): Promise<CardProgress[]> {
  const cards = board.cards.filter((card) => card.archivedAt === null && !card.hidden && (card.sessionIds.length > 0 || card.worktreePath !== null));
  return Promise.all(
    cards.map(async (card): Promise<CardProgress> => {
      const sessions = await Promise.all(
        card.sessionIds.map(async (id): Promise<SessionProgress> => {
          const live = ports.session(id);
          const cwd = live?.cwd ?? card.worktreePath;
          return { id, state: stateOf(live), lastAnswer: cwd ? await ports.answer(id, cwd, live) : null };
        }),
      );
      const dir = card.worktreePath ?? card.sessionIds.map((id) => ports.session(id)?.cwd).find((cwd) => cwd !== undefined) ?? null;
      const git = dir ? await ports.git(dir) : null;
      const pr = dir && git?.branch ? await ports.pr(dir, git.branch) : NO_PR;
      return { title: card.title, sessions, git, pr };
    }),
  );
}

type Stage = "waiting" | "working" | "review" | "committed" | "editing" | "merged" | "none";

const STAGES: readonly { stage: Stage; heading: string }[] = [
  { stage: "waiting", heading: "내 차례" },
  { stage: "working", heading: "세션이 일하는 중" },
  { stage: "review", heading: "PR 리뷰 중" },
  { stage: "committed", heading: "커밋까지, PR 없음" },
  { stage: "editing", heading: "고치는 중, 커밋 전" },
  { stage: "merged", heading: "머지됨" },
  { stage: "none", heading: "구현 흔적 없음" },
];

function stageOf(card: CardProgress): Stage {
  if (card.pr.kind === "found" && card.pr.state === "MERGED") return "merged";
  if (card.sessions.some((session) => session.state === "waiting")) return "waiting";
  if (card.sessions.some((session) => session.state === "working")) return "working";
  if (card.pr.kind === "found" && card.pr.state === "OPEN") return "review";
  if ((card.git?.ahead ?? 0) > 0) return "committed";
  if ((card.git?.changed ?? 0) > 0) return "editing";
  return "none";
}

function prFact(pr: PrProgress): string | null {
  if (pr.kind === "unknown") return "PR 확인 못 함";
  if (pr.kind === "none") return null;
  const state = pr.state === "MERGED" ? "머지됨" : pr.state === "CLOSED" ? "닫힘" : pr.isDraft ? "초안" : "열림";
  return `PR #${pr.number} ${state}`;
}

function factsOf(card: CardProgress, stage: Stage): string[] {
  const { git } = card;
  const pr = prFact(card.pr);
  return [
    ...(pr && card.pr.kind === "found" ? [pr] : []),
    ...(stage !== "merged" && git && (git.ahead ?? 0) > 0 ? [`커밋 ${git.ahead}개`] : []),
    ...(stage === "committed" && git?.lastCommit ? [`마지막 커밋 ${git.lastCommit}`] : []),
    ...(stage !== "merged" && git && git.changed > 0 ? [`안 올린 변경 ${git.changed}개`] : []),
    ...(pr && card.pr.kind === "unknown" ? [pr] : []),
  ];
}

function cardLines(card: CardProgress, stage: Stage): string[] {
  const facts = factsOf(card, stage);
  const answer = answerLead(card.sessions.findLast((session) => session.lastAnswer !== null)?.lastAnswer ?? null);
  return [`- ${card.title}${facts.length > 0 ? ` — ${facts.join(" · ")}` : ""}`, ...(answer && stage !== "merged" ? [`  - 마지막 답: ${answer}`] : [])];
}

/** The briefing: cards grouped by how far their sessions got, the person's turn first. */
export function progressMarkdown(cards: readonly CardProgress[]): string {
  if (cards.length === 0) return "- 세션이나 워크트리가 붙은 카드가 없어요.";
  const staged = cards.map((card) => ({ card, stage: stageOf(card) }));
  return STAGES.flatMap(({ stage, heading }) => {
    const mine = staged.filter((each) => each.stage === stage);
    return mine.length > 0 ? [[`### ${heading}`, ...mine.flatMap((each) => cardLines(each.card, stage))].join("\n")] : [];
  }).join("\n\n");
}

const run = promisify(execFile);
const TIMEOUT_MS = 10_000;
const SHARED_BRANCH = /^(main|master|develop|staging|release\/.+|main-.+|develop-.+)$/;

async function out(command: string, args: string[], cwd: string): Promise<string | null> {
  try {
    return (await run(command, args, { cwd, timeout: TIMEOUT_MS })).stdout.trim();
  } catch {
    return null;
  }
}

async function readGit(dir: string): Promise<GitProgress | null> {
  const branch = await out("git", ["rev-parse", "--abbrev-ref", "HEAD"], dir);
  if (branch === null) return null;
  const [status, lastCommit, base] = await Promise.all([
    out("git", ["status", "--porcelain"], dir),
    out("git", ["log", "-1", "--format=%s"], dir),
    out("git", ["rev-parse", "--abbrev-ref", "origin/HEAD"], dir),
  ]);
  const count = base && !SHARED_BRANCH.test(branch) ? await out("git", ["rev-list", "--count", `${base}..HEAD`], dir) : null;
  const ahead = count ? Number(count) : NaN;
  return {
    branch: branch === "HEAD" ? null : branch,
    changed: status ? status.split("\n").filter(Boolean).length : 0,
    ahead: Number.isInteger(ahead) ? ahead : null,
    lastCommit: lastCommit || null,
  };
}

function prOf(stdout: string): PrProgress {
  const [first]: unknown[] = JSON.parse(stdout);
  if (typeof first !== "object" || first === null) return { kind: "none" };
  const value = Object.fromEntries(Object.entries(first));
  const state = value.state === "MERGED" || value.state === "CLOSED" ? value.state : "OPEN";
  return typeof value.number === "number" ? { kind: "found", number: value.number, state, isDraft: value.isDraft === true, url: String(value.url ?? "") } : { kind: "none" };
}

async function readPr(dir: string, branch: string): Promise<PrProgress> {
  if (SHARED_BRANCH.test(branch)) return { kind: "none" };
  const stdout = await out("gh", ["pr", "list", "--head", branch, "--state", "all", "--limit", "1", "--json", "number,state,isDraft,url"], dir);
  if (stdout === null) return { kind: "unknown" };
  try {
    return prOf(stdout);
  } catch {
    return { kind: "unknown" };
  }
}

async function readAnswer(id: string, cwd: string, session: RunnerSession | null): Promise<string | null> {
  const raw = session ? await claudeTranscripts.of(session) : await readFile(path.join(projectDirOf(cwd), `${id}.jsonl`), "utf8").catch(() => null);
  return raw ? lastAnswerInTranscript(raw) : null;
}

/** Reads sessions from the daemon's registry, answers from Claude Code's transcripts, and git and gh in the worktree. */
export function progressPorts(sessions: () => RunnerSession[]): ProgressPorts {
  return { session: (id) => sessions().find((session) => session.id === id) ?? null, answer: readAnswer, git: readGit, pr: readPr };
}
