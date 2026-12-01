import { isNotice, messageIn, reportOf, type WorkerName } from "@/common/bots/thread";
import type { ActivityStep, ToolRefs } from "@/common/sessions/types";

/** A card as the topic lookup needs it. */
export interface TopicCard {
  id: string;
  title: string;
  jiraKeys: string[];
  /** Sessions attached to the card, conductors and their workers included. */
  sessionIds: string[];
}

export interface TopicSources {
  cards: readonly TopicCard[];
  workers: readonly WorkerName[];
}

/** One piece of work the bot's chat is about: a card, a conductor session, or a name the bot gave. */
export interface Topic {
  key: string;
  label: string;
}

/** One turn of the chat (a message and what answered it) and the topics it belongs to; none means 일반. */
export interface TurnTopics {
  leadId: string;
  stepIds: string[];
  topics: Topic[];
}

const ISSUE_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/g;
/** Shorter titles match too many unrelated sentences. */
const MIN_TITLE_MATCH = 6;

interface Turn {
  lead: Extract<ActivityStep, { kind: "prompt" }> | null;
  steps: ActivityStep[];
}

function turnsOf(steps: readonly ActivityStep[]): Turn[] {
  return steps.reduce<Turn[]>((turns, step) => {
    if (step.kind === "prompt" && !step.queued) return [...turns, { lead: step, steps: [step] }];
    const last = turns.at(-1);
    return last ? [...turns.slice(0, -1), { ...last, steps: [...last.steps, step] }] : [{ lead: null, steps: [step] }];
  }, []);
}

function typedByPerson(lead: Turn["lead"]): boolean {
  if (!lead) return false;
  const carried = messageIn(lead.text);
  return carried !== null && !isNotice(carried);
}

function topicResolver({ cards, workers }: TopicSources) {
  const card = (id: string): Topic => ({ key: `card:${id}`, label: cards.find((each) => each.id === id)?.title ?? `카드 ${id.slice(0, 6)}` });
  const session = (id: string): Topic => {
    const worker = workers.find((each) => each.sessionId === id);
    const owner = worker?.cardId ?? cards.find((each) => each.sessionIds.includes(id))?.id ?? null;
    return owner ? card(owner) : { key: `session:${id}`, label: worker?.label ?? `세션 ${id.slice(0, 8)}` };
  };
  const named = (title: string): Topic => {
    const same = cards.find((each) => each.title.trim() === title.trim());
    return same ? card(same.id) : { key: `named:${title.trim()}`, label: title.trim() };
  };
  const fromRefs = (refs: ToolRefs): Topic[] => [...refs.cardIds.map(card), ...refs.sessionIds.map(session)];
  const fromWords = (text: string): Topic[] => [
    ...[...text.matchAll(ISSUE_KEY)].flatMap(([key]) => cards.filter((each) => each.jiraKeys.includes(key)).map((each) => card(each.id))),
    ...cards.filter((each) => each.title.trim().length >= MIN_TITLE_MATCH && text.includes(each.title.trim())).map((each) => card(each.id)),
  ];
  return { card, session, named, fromRefs, fromWords };
}

function unique(topics: Topic[]): Topic[] {
  return topics.filter((topic, index) => topics.findIndex((each) => each.key === topic.key) === index);
}

function refsIn(turn: Turn): ToolRefs[] {
  return turn.steps.flatMap((step) => (step.kind === "tool" && step.refs ? [step.refs] : []));
}

function wordsIn(turn: Turn): string {
  return turn.steps
    .flatMap((step) => {
      if (step.kind === "text") return [step.text];
      if (step.kind === "prompt") return [messageIn(step.text) ?? ""];
      return [];
    })
    .join("\n");
}

/**
 * The topics of each turn of one conversation. A topic the bot set with set_topic wins; otherwise the cards and
 * sessions its tool calls named, the worker a report came from, and issue keys or card titles in the words. A turn
 * the person opened with nothing to go on carries the turn before it; a turn the daemon opened does not.
 */
export function turnTopics(steps: readonly ActivityStep[], sources: TopicSources): TurnTopics[] {
  const resolve = topicResolver(sources);
  return turnsOf(steps).reduce<TurnTopics[]>((done, turn) => {
    const refs = refsIn(turn);
    const set = refs.filter((each) => each.topic !== null);
    const explicit = set.flatMap((each) => {
      const pointed = resolve.fromRefs(each);
      return pointed.length > 0 ? pointed : [resolve.named(each.topic ?? "")];
    });
    const report = turn.lead ? reportOf(messageIn(turn.lead.text) ?? "") : null;
    const inferred = [...refs.flatMap(resolve.fromRefs), ...(report ? [resolve.session(report.sessionId)] : []), ...resolve.fromWords(wordsIn(turn))];
    const found = unique(explicit.length > 0 ? explicit : inferred);
    const carried = found.length === 0 && typedByPerson(turn.lead) ? (done.at(-1)?.topics ?? []) : found;
    const leadId = turn.lead?.id ?? turn.steps[0]?.id ?? "";
    return [...done, { leadId, stepIds: turn.steps.map((step) => step.id), topics: carried }];
  }, []);
}
