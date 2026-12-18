"use client";

import { useQuery } from "@tanstack/react-query";
import { Fragment, useContext, useEffect, useRef } from "react";
import { isNotice, messageIn, noticeLabel, noticeSummary, reportOf, type WorkerReport } from "@/common/bots/thread";
import type { ActivityStep, ToolStatus } from "@/common/sessions/types";
import { chatQueryOptions } from "@/client/entities/session";
import { ChatStepAddon } from "@/client/shared/lib/chatStepAddon";
import { ChatTurnLens, type ChatTurnView } from "@/client/shared/lib/chatTurnLens";
import { ChatWorkerLabel } from "@/client/shared/lib/chatWorkerLabel";
import { formatClock } from "@/client/shared/lib/format";
import { Markdown } from "@/client/shared/ui/Markdown";
import { StatusLine } from "@/client/shared/ui/StatusLine";
import { setJump, setUnseen } from "../model/newMessagesStore";
import { waitingCardIds } from "../model/waitingAsk";
import { withoutLiveQuestion } from "../lib/chatSteps";
import { AT_END_PX, chatMark, distanceFromEnd, followMove, scrollerOf, scrollToEnd, type ChatMark } from "../lib/followEnd";
import { PromptContent } from "./PromptContent";
import { SlackCopyButton } from "./SlackCopyButton";
import { answerPlainText, SlackDraftMarkdown } from "./SlackDraftMarkdown";
import { UiActionTarget, UiRow } from "./UiRow";

const STATUS_DOT: Record<ToolStatus, string> = {
  running: "text-now animate-pulse",
  ok: "text-done",
  error: "text-accent",
  stopped: "text-faint",
};

const STATUS_LABEL: Record<ToolStatus, string> = {
  running: "진행 중",
  ok: "완료",
  error: "오류",
  stopped: "중단됨",
};

const TOOL_LINE = "flex items-baseline gap-2 py-0.5 font-mono text-[12px]";

type ToolStep = Extract<ActivityStep, { kind: "tool" }>;
type QuestionStep = Extract<ActivityStep, { kind: "question" }>;
type PlanStep = Extract<ActivityStep, { kind: "plan" }>;
type AskedQuestion = QuestionStep["questions"][number];

const UNANSWERED_LABEL: Record<ToolStatus, string> = {
  running: "답을 기다리는 중",
  ok: "답 없음",
  error: "답하지 않고 넘어감",
  stopped: "답하지 않고 중단됨",
};

const PLAN_LABEL: Record<ToolStatus, string> = {
  running: "승인 대기",
  ok: "승인함",
  error: "거절함",
  stopped: "중단됨",
};

/** A folded line's marker; it turns when the line opens. */
const FOLD_MARK = "shrink-0 text-faint transition-transform";
const FOLD_LINE = "flex cursor-pointer list-none items-baseline gap-1.5 py-1 text-[13px] text-muted hover:text-fg";
const PLAIN_PRE = "max-h-72 overflow-auto font-mono text-[12px] leading-relaxed whitespace-pre-wrap";

function pickedLabels(question: AskedQuestion, answer: string): Set<string> {
  const labels = question.options.map((option) => option.label);
  if (labels.includes(answer)) return new Set([answer]);
  return new Set(answer.split(", ").filter((part) => labels.includes(part)));
}

interface RecordLabelProps {
  label: string;
  state?: string;
  at: number | null;
}

/** The small muted line above a question, a plan or a card, in place of a box around it. */
function RecordLabel({ label, state, at }: RecordLabelProps) {
  return (
    <p className="group/label flex items-baseline gap-1.5 text-[12px] text-muted">
      <span className="font-semibold">{label}</span>
      {state && <span>{state}</span>}
      {at && <span className="ml-auto text-faint tabular-nums opacity-0 group-hover/label:opacity-100">{formatClock(at)}</span>}
    </p>
  );
}

interface AskedQuestionViewProps {
  question: AskedQuestion;
  answer: string | null;
  status: ToolStatus;
}

function AskedQuestionView({ question, answer, status }: AskedQuestionViewProps) {
  const picked = answer === null ? new Set<string>() : pickedLabels(question, answer);
  const chosen = question.options.filter((option) => picked.has(option.label));
  const others = question.options.filter((option) => !picked.has(option.label));
  const typed = answer !== null && chosen.length === 0;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[14px] leading-relaxed whitespace-pre-wrap">
        {question.header && <span className="mr-1.5 text-[12px] font-semibold text-muted">{question.header}</span>}
        {question.question}
      </p>
      {answer === null ? (
        <p className={`text-[13px] ${status === "running" ? "text-now" : "text-muted"}`}>{UNANSWERED_LABEL[status]}</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {typed ? (
            <li className="text-[14px] font-semibold whitespace-pre-wrap">
              <span className="mr-1.5 text-done">✓</span>
              {answer}
              <span className="ml-1.5 text-[12px] font-normal text-muted">직접 입력</span>
            </li>
          ) : (
            chosen.map((option) => (
              <li key={option.label}>
                <p className="text-[14px] font-semibold">
                  <span className="mr-1.5 text-done">✓</span>
                  {option.label}
                </p>
                {option.description && <p className="pl-5 text-[12px] leading-snug text-muted">{option.description}</p>}
              </li>
            ))
          )}
        </ul>
      )}
      {others.length > 0 && (
        <details className="group/others text-[12px] text-muted">
          <summary className="flex cursor-pointer list-none items-baseline gap-1.5 hover:text-fg">
            <span aria-hidden className={`${FOLD_MARK} group-open/others:rotate-90`}>›</span>
            {answer === null ? `선택지 ${others.length}개` : `다른 선택지 ${others.length}개`}
          </summary>
          <ul className="mt-1 flex flex-col gap-1 pl-4">
            {others.map((option) => (
              <li key={option.label}>
                <span className="text-fg">{option.label}</span>
                {option.description && <span> — {option.description}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

interface QuestionRowProps {
  step: QuestionStep;
}

function QuestionRow({ step }: QuestionRowProps) {
  return (
    <li className="flex flex-col gap-2 py-2">
      <RecordLabel label="질문" at={step.at} />
      {step.questions.map((question) => (
        <AskedQuestionView
          key={question.question}
          question={question}
          answer={step.answers?.[question.question] ?? null}
          status={step.status}
        />
      ))}
    </li>
  );
}

interface PlanRowProps {
  step: PlanStep;
}

function PlanRow({ step }: PlanRowProps) {
  return (
    <li className="flex flex-col gap-1.5 py-2">
      <RecordLabel label="계획" state={PLAN_LABEL[step.status]} at={step.at} />
      <Markdown text={step.plan} />
      {step.feedback && <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-muted">{step.feedback}</p>}
    </li>
  );
}

interface ToolRowProps {
  step: ToolStep;
}

/** One call as its own line: status, tool and target; what it sent and got back opens under it, indented and muted. */
function ToolRow({ step }: ToolRowProps) {
  const line = (
    <>
      <span className={`shrink-0 ${STATUS_DOT[step.status]}`} title={STATUS_LABEL[step.status]}>
        ●
      </span>
      <span className="shrink-0 font-semibold">{step.name}</span>
      <span className={`min-w-0 flex-1 truncate ${step.status === "running" ? "text-fg" : "text-muted"}`}>{step.summary}</span>
      {step.at && <span className="shrink-0 text-faint tabular-nums opacity-0 group-hover/tool:opacity-100">{formatClock(step.at)}</span>}
    </>
  );
  if (!step.document && !step.detail && !step.result) return <li className={`group/tool ${TOOL_LINE}`}>{line}</li>;
  return (
    <li>
      <details className="group/tool">
        <summary className={`cursor-pointer list-none hover:text-fg ${TOOL_LINE}`}>{line}</summary>
        <div className="mt-1 mb-2 ml-4 flex flex-col gap-1.5">
          {step.document ? (
            <div className="max-h-96 overflow-auto">
              <Markdown text={step.document.content} />
            </div>
          ) : (
            step.detail && <pre className={`${PLAIN_PRE} text-muted`}>{step.detail}</pre>
          )}
          {step.result && <pre className={`${PLAIN_PRE} ${step.status === "error" ? "text-accent" : "text-faint"}`}>{step.result}</pre>}
        </div>
      </details>
    </li>
  );
}

type ToolRun = [ToolStep, ...ToolStep[]];

interface ToolGroupRowProps {
  steps: ToolRun;
}

function groupStatus(steps: ToolRun): ToolStatus {
  if (steps.some((step) => step.status === "running")) return "running";
  if (steps.some((step) => step.status === "error")) return "error";
  return (steps.at(-1) ?? steps[0]).status;
}

function toolCounts(steps: ToolStep[]): string {
  const counts = new Map<string, number>();
  for (const step of steps) counts.set(step.name, (counts.get(step.name) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(" · ");
}

/** Back-to-back tool calls as one line: how many ran, which tools, the latest call and when; a lone call stays its own line. */
function ToolGroupRow({ steps }: ToolGroupRowProps) {
  if (steps.length === 1) return <ToolRow step={steps[0]} />;
  const last = steps.at(-1) ?? steps[0];
  const status = groupStatus(steps);
  const failed = steps.filter((step) => step.status === "error").length;
  return (
    <li>
      <details className="group/tools">
        <summary className={`cursor-pointer list-none hover:text-fg ${TOOL_LINE}`}>
          <span className={`shrink-0 ${STATUS_DOT[status]}`} title={STATUS_LABEL[status]}>
            ●
          </span>
          <span className="shrink-0 font-semibold">{`도구 ${steps.length}번 실행`}</span>
          {failed > 0 && <span className="shrink-0 text-accent">{`실패 ${failed}`}</span>}
          <span className="max-w-[40%] shrink-0 truncate text-muted">{toolCounts(steps)}</span>
          <span className={`min-w-0 flex-1 truncate ${status === "running" ? "text-fg" : "text-muted"}`}>{last.summary}</span>
          {last.at && <span className="shrink-0 text-faint tabular-nums">{formatClock(last.at)}</span>}
          <span aria-hidden className={`${FOLD_MARK} group-open/tools:rotate-90`}>
            ›
          </span>
        </summary>
        <ol className="mt-0.5 mb-1 ml-4 flex flex-col">
          {steps.map((step) => (
            <ToolRow key={step.id} step={step} />
          ))}
        </ol>
      </details>
    </li>
  );
}

/** One report and the turn the reader took right after it. */
interface ReportTurn {
  id: string;
  at: number | null;
  report: WorkerReport;
  rest: ActivityStep[];
}

type ChatItem =
  | { kind: "step"; step: ActivityStep; quiet: boolean }
  | { kind: "tools"; steps: ToolRun; quiet: boolean }
  | { kind: "reports"; sessionId: string; turns: ReportTurn[] };

/** A turn nobody typed: a daemon message started it, or a handoff that carried no words of a person. */
function startsQuietTurn(step: ActivityStep): boolean {
  if (step.kind !== "prompt" || step.queued) return false;
  const carried = messageIn(step.text);
  return carried === null || isNotice(carried);
}

/**
 * Every run of tool calls becomes one tools item; a run of one is drawn as its own line. Each item knows whether
 * it belongs to a turn nobody typed, which the chat draws fainter.
 */
function groupSteps(steps: ActivityStep[]): ChatItem[] {
  return steps.reduce<{ items: ChatItem[]; quiet: boolean }>(
    ({ items, quiet: before }, step) => {
      const quiet = step.kind === "prompt" && !step.queued ? startsQuietTurn(step) : before;
      const previous = items.at(-1);
      if (step.kind !== "tool") return { items: [...items, { kind: "step", step, quiet }], quiet };
      if (previous?.kind === "tools") return { items: [...items.slice(0, -1), { kind: "tools", steps: [...previous.steps, step], quiet }], quiet };
      return { items: [...items, { kind: "tools", steps: [step], quiet }], quiet };
    },
    { items: [], quiet: false },
  ).items;
}

/** What the person still has to answer stays in the main flow even when the turn around it is grouped. */
const ASKS_THE_PERSON: ReadonlySet<ActivityStep["kind"]> = new Set(["question", "plan", "ui"]);

interface Turn {
  lead: Extract<ActivityStep, { kind: "prompt" }> | null;
  steps: ActivityStep[];
}

function turnsOf(steps: ActivityStep[]): Turn[] {
  return steps.reduce<Turn[]>((turns, step) => {
    if (step.kind === "prompt" && !step.queued) return [...turns, { lead: step, steps: [step] }];
    const last = turns.at(-1);
    return last ? [...turns.slice(0, -1), { ...last, steps: [...last.steps, step] }] : [{ lead: null, steps: [step] }];
  }, []);
}

function reportIn(turn: Turn): WorkerReport | null {
  const carried = turn.lead ? messageIn(turn.lead.text) : null;
  return carried ? reportOf(carried) : null;
}

/**
 * The conversation as the chat draws it. A worker's reports, and the turns the reader took after them, fold into
 * one line per worker at the place of its latest report, so several workers' reports never interleave; questions
 * for the person inside those turns stay where they were.
 */
function arrange(steps: ActivityStep[]): ChatItem[] {
  const turns = turnsOf(steps);
  const reports = turns.map(reportIn);
  const lastOf = new Map(reports.flatMap((report, index) => (report ? [[report.sessionId, index] as const] : [])));
  return turns.flatMap((turn, index): ChatItem[] => {
    const report = reports[index];
    if (!report || !turn.lead) return groupSteps(turn.steps);
    const kept = groupSteps(turn.steps.filter((step) => ASKS_THE_PERSON.has(step.kind)));
    if (lastOf.get(report.sessionId) !== index) return kept;
    const grouped = turns.flatMap((each, at): ReportTurn[] => {
      const found = reports[at];
      return found?.sessionId === report.sessionId && each.lead
        ? [{ id: each.lead.id, at: each.lead.at, report: found, rest: each.steps.slice(1).filter((step) => !ASKS_THE_PERSON.has(step.kind)) }]
        : [];
    });
    return [{ kind: "reports", sessionId: report.sessionId, turns: grouped }, ...kept];
  });
}

const REPORT_KIND: Record<WorkerReport["kind"], string> = { done: "끝냄", waiting: "답 기다림" };

function folderName(cwd: string): string {
  return cwd.split("/").filter(Boolean).at(-1) ?? cwd;
}

function firstLine(report: WorkerReport): string {
  if (report.kind === "waiting") return "사람의 답을 기다려요";
  return report.body.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
}

interface ReportGroupRowProps {
  turns: ReportTurn[];
  working: boolean;
}

/** One worker's reports as one folded line: the work, how its latest report ended, its first line, and how many came. */
function ReportGroupRow({ turns, working }: ReportGroupRowProps) {
  const labelOf = useContext(ChatWorkerLabel);
  const last = turns.at(-1);
  if (!last) return null;
  const label = labelOf?.(last.report.sessionId) ?? folderName(last.report.cwd);
  return (
    <li>
      <details className="group/reports">
        <summary className={FOLD_LINE}>
          <span aria-hidden className={`${FOLD_MARK} group-open/reports:rotate-90`}>›</span>
          <span className="min-w-0 truncate">
            <span className="font-semibold">{label}</span>
            {` · ${REPORT_KIND[last.report.kind]} · ${firstLine(last.report)}`}
            {turns.length > 1 && ` · 보고 ${turns.length}`}
          </span>
        </summary>
        <ol className="mt-1 mb-2 ml-4 flex flex-col gap-2">
          {turns.map((turn) => (
            <li key={turn.id} className="flex flex-col gap-1">
              <p className="text-[12px] text-muted">
                <span className="font-semibold">{REPORT_KIND[turn.report.kind]}</span>
                {turn.at && <span className="tabular-nums">{` · ${formatClock(turn.at)}`}</span>}
              </p>
              {turn.report.body && (
                <div className="text-[13px] text-muted">
                  <Markdown text={turn.report.body} />
                </div>
              )}
              {turn.rest.length > 0 && <ol className="flex flex-col gap-1">{groupSteps(turn.rest).map((item) => renderItem(item, working, null, NO_WAITING))}</ol>}
            </li>
          ))}
        </ol>
      </details>
    </li>
  );
}

function itemKey(item: ChatItem): string {
  if (item.kind === "reports") return `reports-${item.sessionId}`;
  return item.kind === "tools" ? `tools-${item.steps[0].id}` : item.step.id;
}

const NO_WAITING: ReadonlySet<string> = new Set();

function renderItem(item: ChatItem, working: boolean, lastTextId: string | null, waiting: ReadonlySet<string>): React.ReactNode {
  if (item.kind === "reports") return <ReportGroupRow key={itemKey(item)} turns={item.turns} working={working} />;
  return (
    <QuietTurn key={itemKey(item)} quiet={item.quiet && !(item.kind === "step" && item.step.kind === "prompt")}>
      {item.kind === "tools" ? <ToolGroupRow steps={item.steps} /> : <ChatRow step={item.step} copyable={!(working && item.step.id === lastTextId)} waiting={waiting.has(item.step.id)} />}
    </QuietTurn>
  );
}

interface TextRowProps {
  /** The chat's id for the message; a search hit scrolls to it. */
  stepId: string;
  text: string;
  copyable: boolean;
}

function TextRow({ stepId, text, copyable }: TextRowProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const addon = useContext(ChatStepAddon);
  return (
    <li data-step={stepId} data-step-kind="text" className="flex flex-col gap-1.5 py-1">
      <div ref={bodyRef}>
        <SlackDraftMarkdown text={text} />
      </div>
      {copyable && <SlackCopyButton source={bodyRef} plainText={answerPlainText(text)} label="답 전체 복사" />}
      {addon?.(stepId)}
    </li>
  );
}

interface PromptTextProps {
  text: string;
}

/** A message the daemon typed in, folded to one muted line naming what it was; a report adds its first line. */
function NoticeRow({ text }: PromptTextProps) {
  const summary = noticeSummary(text);
  return (
    <li>
      <details className="group/notice">
        <summary className={FOLD_LINE}>
          <span aria-hidden className={`${FOLD_MARK} group-open/notice:rotate-90`}>›</span>
          <span className="shrink-0 font-semibold">{noticeLabel(text)}</span>
          {summary && <span className="min-w-0 truncate">{summary}</span>}
        </summary>
        <pre className={`mt-1 mb-2 ml-4 ${PLAIN_PRE} text-muted`}>{text}</pre>
      </details>
    </li>
  );
}

interface PromptBubbleProps extends PromptTextProps {
  stepId: string;
}

function PromptBubble({ stepId, text }: PromptBubbleProps) {
  const addon = useContext(ChatStepAddon)?.(stepId);
  return (
    <li data-step={stepId} data-step-kind="prompt" className="flex flex-col items-end gap-1.5 py-1">
      <div
        data-prompt-bubble
        className="flex max-w-[85%] flex-col items-start gap-2 rounded-2xl rounded-br-md bg-prompt px-3.5 py-2 text-[14px] leading-relaxed text-prompt-ink"
      >
        <PromptContent text={text} />
      </div>
      {addon && <div className="w-full">{addon}</div>}
    </li>
  );
}

/** A handoff shows as its folded line, followed by the message it carried: a person's words stay their bubble. */
function FoldedPrompt({ stepId, text }: PromptBubbleProps) {
  const carried = messageIn(text);
  if (carried === text) return isNotice(text) ? <NoticeRow text={text} /> : <PromptBubble stepId={stepId} text={text} />;
  return (
    <>
      <NoticeRow text={text} />
      {carried !== null && (isNotice(carried) ? <NoticeRow text={carried} /> : <PromptBubble stepId={stepId} text={carried} />)}
    </>
  );
}

interface ChatRowProps {
  step: ActivityStep;
  copyable: boolean;
  /** An agent-drawn card that still waits for the person's answer. */
  waiting?: boolean;
}

function ChatRow({ step, copyable, waiting = false }: ChatRowProps) {
  if (step.kind === "tool") return <ToolRow step={step} />;
  if (step.kind === "question") return <QuestionRow step={step} />;
  if (step.kind === "plan") return <PlanRow step={step} />;
  if (step.kind === "ui") return <UiRow step={step} waiting={waiting} />;
  if (step.kind === "output") {
    return (
      <li className="py-1">
        <pre className={`${PLAIN_PRE} ${step.error ? "text-accent" : "text-muted"}`}>{step.text}</pre>
      </li>
    );
  }
  if (step.kind === "thinking") {
    return (
      <li>
        <details className="group/thinking">
          <summary className={FOLD_LINE}>
            <span aria-hidden className={`${FOLD_MARK} group-open/thinking:rotate-90`}>›</span>
            <span className="shrink-0 font-semibold text-faint">생각</span>
            <span className="min-w-0 flex-1 truncate group-open/thinking:hidden">{step.text.split("\n", 1)[0]}</span>
          </summary>
          <p className="mb-1 ml-4 text-[13px] leading-relaxed whitespace-pre-wrap text-muted">{step.text}</p>
        </details>
      </li>
    );
  }
  if (step.kind === "prompt" && step.queued) {
    return (
      <li className="flex flex-col items-end gap-1 py-1">
        <div
          data-prompt-bubble
          className="flex max-w-[85%] flex-col items-start gap-2 rounded-2xl rounded-br-md border border-dashed border-faint px-3.5 py-2 text-[14px] leading-relaxed text-muted"
        >
          <PromptContent text={step.text} />
        </div>
        <span className="text-[11px] text-muted">대기 중 · 지금 하는 일이 끝나면 전달돼요</span>
      </li>
    );
  }
  if (step.kind === "prompt") return <FoldedPrompt stepId={step.id} text={step.text} />;
  return <TextRow stepId={step.id} text={step.text} copyable={copyable} />;
}

interface QuietTurnProps {
  quiet: boolean;
  children: React.ReactNode;
}

/** Marks the rows of a turn nobody typed; the chat's stylesheet fades them. */
function QuietTurn({ quiet, children }: QuietTurnProps) {
  if (!quiet) return children;
  return (
    <li data-quiet>
      <ol className="flex flex-col gap-1">{children}</ol>
    </li>
  );
}

interface ChatStepsProps {
  steps: ActivityStep[];
  working: boolean;
  /** Live terminal the answers from agent-drawn cards are typed into. */
  terminalHandle?: string | null;
}

function idsOf(item: ChatItem): string[] {
  return item.kind === "reports" ? item.turns.map((turn) => turn.id) : item.kind === "tools" ? [item.steps[0].id] : [item.step.id];
}

function headOf(item: ChatItem, view: ChatTurnView | null): React.ReactNode {
  if (!view) return null;
  const id = idsOf(item).find((each) => view.heads.has(each));
  return id === undefined ? null : <li className="list-none">{view.heads.get(id)}</li>;
}

interface ItemUnit {
  id: string | null;
  /** The key of its first item. */
  key: string;
  items: ChatItem[];
}

/** Runs of items in the same unit; a report group sits where its last turn is, so it joins that turn's unit. */
function unitsOf(items: ChatItem[], unitOf: ReadonlyMap<string, string> | undefined): ItemUnit[] {
  return items.reduce<ItemUnit[]>((units, item) => {
    const id = unitOf?.get(idsOf(item).at(-1) ?? "") ?? null;
    const last = units.at(-1);
    return last && last.id === id ? [...units.slice(0, -1), { ...last, items: [...last.items, item] }] : [...units, { id, key: itemKey(item), items: [item] }];
  }, []);
}

/** The rows of one conversation as a document: answers flow on the page, only the person's words are bubbles. */
export function ChatSteps({ steps, working, terminalHandle = null }: ChatStepsProps) {
  const lens = useContext(ChatTurnLens);
  const view = lens ? lens(steps) : null;
  const keep = view?.keep ?? null;
  const shown = keep ? steps.filter((step) => keep.has(step.id)) : steps;
  const lastTextId = shown.findLast((step) => step.kind === "text")?.id ?? null;
  const waiting = waitingCardIds(steps);
  return (
    <UiActionTarget.Provider value={terminalHandle}>
      <ol data-chat-steps className="flex flex-col gap-1">
        {unitsOf(arrange(shown), view?.unitOf).map((unit) => {
          const rows = unit.items.map((item) => (
            <Fragment key={itemKey(item)}>
              {headOf(item, view)}
              {renderItem(item, working, lastTextId, waiting)}
            </Fragment>
          ));
          if (unit.id === null) return <Fragment key={unit.key}>{rows}</Fragment>;
          return (
            <li key={unit.key} data-chat-unit className={`my-1.5 list-none rounded-[14px] px-4 pt-1 pb-2 shadow-[0_0_0_1px_var(--hair)] ${view?.unitClass?.get(unit.id) ?? ""}`}>
              <ol className="flex flex-col gap-1">{rows}</ol>
            </li>
          );
        })}
      </ol>
    </UiActionTarget.Provider>
  );
}

export type ChatLayout = "box" | "page";

interface ChatViewProps {
  sessionId: string;
  /** Live terminal the answers from agent-drawn cards are typed into. */
  terminalHandle?: string | null;
  working: boolean;
  layout: ChatLayout;
  /** A question card waiting for an answer is shown below the chat, so its transcript copy is hidden. */
  liveQuestion?: boolean;
}

export function ChatView({ sessionId, terminalHandle = null, working, layout, liveQuestion = false }: ChatViewProps) {
  const chat = useQuery(chatQueryOptions(sessionId));
  const isQueued = (step: ActivityStep) => step.kind === "prompt" && step.queued === true;
  const steps = chat.data ? withoutLiveQuestion(chat.data, liveQuestion).filter((step) => !isQueued(step)) : null;
  // Claude Code takes queued input as soon as it goes idle, so anything still listed then was pulled back or lost.
  const queued = working ? (chat.data?.filter(isQueued) ?? []) : [];
  const listRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<ChatMark | null>(null);
  const atEndRef = useRef(true);
  const drawn = steps !== null;

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const scroller = layout === "box" ? list : scrollerOf(list);
    const target: HTMLElement | Window = scroller === document.scrollingElement ? window : scroller;
    const onScroll = () => {
      atEndRef.current = distanceFromEnd(scroller) < AT_END_PX;
      if (atEndRef.current) setUnseen(sessionId, false);
    };
    target.addEventListener("scroll", onScroll, { passive: true });
    setJump(sessionId, () => scrollToEnd(scroller));
    return () => {
      target.removeEventListener("scroll", onScroll);
      setJump(sessionId, null);
      setUnseen(sessionId, false);
    };
  }, [drawn, layout, sessionId]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || !chat.data) return;
    const mark = chatMark(chat.data);
    const move = followMove(markRef.current, mark, atEndRef.current);
    markRef.current = mark;
    if (move === "unseen") {
      setUnseen(sessionId, true);
      return;
    }
    if (move === "end" || atEndRef.current) {
      scrollToEnd(layout === "box" ? list : scrollerOf(list));
      atEndRef.current = true;
      setUnseen(sessionId, false);
    }
  }, [chat.data, working, layout, sessionId]);

  if (chat.error) return <StatusLine error={chat.error} label="대화를 읽지 못했어요" />;
  if (!steps) return <p className="text-[12px] text-muted">불러오는 중…</p>;

  return (
    <div
      ref={listRef}
      data-chat
      className={`flex min-h-24 flex-col gap-2 pr-1 wrap-anywhere ${layout === "box" ? "max-h-[36rem] overflow-y-auto" : ""}`}
    >
      {steps.length === 0 ? (
        <p className="text-[13px] text-muted">아직 대화가 없어요</p>
      ) : (
        <ChatSteps steps={steps} working={working} terminalHandle={terminalHandle} />
      )}
      {working && (
        <p className="flex items-center gap-1.5 px-2 text-[12px] text-now">
          <span className="size-1.5 animate-pulse rounded-full bg-current" />
          작업 중
        </p>
      )}
      {queued.length > 0 && (
        <ol className="flex flex-col gap-0.5">
          {queued.map((step) => (
            <ChatRow key={step.id} step={step} copyable={false} />
          ))}
        </ol>
      )}
    </div>
  );
}
