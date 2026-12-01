import { isNotice, messageIn, reportOf, type WorkerName } from "@/common/bots/thread";
import type { ActivityStep, ToolRefs } from "@/common/sessions/types";

/** A card as the topic lookup needs it. */
export interface TopicCard {
  id: string;
  title: string;
  jiraKeys: string[];
  /** Sessions attached to the card, conductors and their workers included. */
  sessionIds: string[];
  /** The repository the card's work is in, when it is known. */
  repo: string | null;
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

/** A piece of work with the keyword its own name suggests; null when its name says nothing (an unknown session). */
interface WorkTopic extends Topic {
  keyword: string | null;
}

/** One turn of the chat (a message and what answered it), the work it belongs to, and the short keywords the chat groups it under; none means 일반. */
export interface TurnTopics {
  leadId: string;
  stepIds: string[];
  topics: Topic[];
  keywords: Topic[];
}

/** The keywords sia set with set_topic, by the work she set them for and as words to find in titles and messages. */
export interface KeywordVocabulary {
  byTopic: ReadonlyMap<string, string>;
  words: readonly string[];
}

export const NO_VOCABULARY: KeywordVocabulary = { byTopic: new Map(), words: [] };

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

function folderName(cwd: string): string {
  return cwd.split("/").filter(Boolean).at(-1) ?? cwd;
}

function topicResolver({ cards, workers }: TopicSources) {
  const card = (id: string): WorkTopic => {
    const found = cards.find((each) => each.id === id);
    if (!found) return { key: `card:${id}`, label: `카드 ${id.slice(0, 6)}`, keyword: null };
    const [issue] = found.jiraKeys;
    const first = issue ? (cards.find((each) => each.jiraKeys[0] === issue) ?? found) : found;
    return { key: `card:${id}`, label: found.title, keyword: latinWordIn(first.title) ?? first.repo ?? titleKeyword(first.title) };
  };
  const session = (id: string, cwd: string | null = null): WorkTopic => {
    const worker = workers.find((each) => each.sessionId === id);
    const owner = worker?.cardId ?? cards.find((each) => each.sessionIds.includes(id))?.id ?? null;
    if (owner) return card(owner);
    const label = worker?.label ?? (cwd ? folderName(cwd) : null);
    return { key: `session:${id}`, label: label ?? `세션 ${id.slice(0, 8)}`, keyword: label };
  };
  const named = (title: string): WorkTopic => {
    const same = cards.find((each) => each.title.trim() === title.trim());
    return same ? card(same.id) : { key: `named:${title.trim()}`, label: title.trim(), keyword: titleKeyword(title) };
  };
  const fromRefs = (refs: ToolRefs): WorkTopic[] => [...refs.cardIds.map((id) => card(id)), ...refs.sessionIds.map((id) => session(id))];
  const fromWords = (text: string): WorkTopic[] => [
    ...[...text.matchAll(ISSUE_KEY)].flatMap(([key]) => cards.filter((each) => each.jiraKeys.includes(key)).map((each) => card(each.id))),
    ...cards.filter((each) => each.title.trim().length >= MIN_TITLE_MATCH && text.includes(each.title.trim())).map((each) => card(each.id)),
  ];
  return { card, session, named, fromRefs, fromWords };
}

function unique<T extends Topic>(topics: T[]): T[] {
  return topics.filter((topic, index) => topics.findIndex((each) => each.key === topic.key) === index);
}

function refsIn(turn: Turn): ToolRefs[] {
  return turn.steps.flatMap((step) => (step.kind === "tool" && step.refs ? [step.refs] : []));
}

/** The words that opened the turn; an answer names cards in passing (an hourly summary), so it is left out. */
function wordsIn(turn: Turn): string {
  return turn.steps
    .flatMap((step) => (step.kind === "prompt" ? [messageIn(step.text) ?? ""] : []))
    .join("\n");
}

/** A turn the person's next words go on from: one they opened, or a worker's report; not an hourly check or a handoff. */
function continues(turn: ResolvedTurn): boolean {
  return turn.typed || turn.reporter !== null;
}

interface ResolvedTurn {
  leadId: string;
  stepIds: string[];
  topics: WorkTopic[];
  /** Whether the topics came from set_topic rather than from what the turn touched. */
  labelled: boolean;
  /** The worker whose report opened the turn, which a turn sweeping over many pieces of work is still about. */
  reporter: WorkTopic | null;
  /** The keywords sia gave the turn, carried to the person's follow-up like its topics. */
  set: string[];
  /** What the person said to open the turn; empty when the daemon opened it. */
  said: string;
  typed: boolean;
}

/**
 * The topics of each turn of one conversation. A topic the bot set with set_topic wins; otherwise the cards and
 * sessions its tool calls named, the worker a report came from, and issue keys or card titles in the words that
 * opened it. A turn the person opened with nothing to go on carries the turn before it when that one continues.
 */
function resolveTurns(steps: readonly ActivityStep[], sources: TopicSources): ResolvedTurn[] {
  const resolve = topicResolver(sources);
  return turnsOf(steps).reduce<ResolvedTurn[]>((done, turn) => {
    const refs = refsIn(turn);
    const labelled = refs.filter((each) => each.topic !== null || each.keyword !== null);
    const explicit = labelled.flatMap((each) => {
      const pointed = resolve.fromRefs(each);
      return pointed.length > 0 ? pointed : each.topic ? [resolve.named(each.topic)] : [];
    });
    const report = turn.lead ? reportOf(messageIn(turn.lead.text) ?? "") : null;
    const reporter = report ? resolve.session(report.sessionId, report.cwd) : null;
    const inferred = [...(reporter ? [reporter] : []), ...refs.flatMap(resolve.fromRefs), ...resolve.fromWords(wordsIn(turn))];
    const found = unique(labelled.length > 0 ? explicit : inferred);
    const set = labelled.flatMap((each) => (each.keyword ? [each.keyword] : []));
    const typed = typedByPerson(turn.lead);
    const previous = done.at(-1);
    const carry = found.length === 0 && set.length === 0 && typed && previous !== undefined && continues(previous);
    return [
      ...done,
      {
        leadId: turn.lead?.id ?? turn.steps[0]?.id ?? "",
        stepIds: turn.steps.map((step) => step.id),
        topics: carry ? previous.topics : found,
        labelled: carry ? previous.labelled : labelled.length > 0,
        reporter: carry ? previous.reporter : reporter,
        set: carry ? previous.set : set,
        said: typed && turn.lead ? (messageIn(turn.lead.text) ?? "") : "",
        typed,
      },
    ];
  }, []);
}

/** The keywords sia set across these conversations, the latest winning for a piece of work. */
export function keywordVocabulary(chats: readonly (readonly ActivityStep[])[], sources: TopicSources): KeywordVocabulary {
  const byTopic = new Map<string, string>();
  const words: string[] = [];
  chats.flatMap((steps) => resolveTurns(steps, sources)).forEach((turn) => {
    const [first] = turn.set;
    if (first === undefined) return;
    turn.topics.forEach((topic) => byTopic.set(topic.key, first));
    turn.set.filter((word) => !words.some((known) => keywordKey(known) === keywordKey(word))).forEach((word) => words.push(word));
  });
  return { byTopic, words };
}

function keywordKey(word: string): string {
  return `keyword:${word.trim().toLowerCase()}`;
}

const LATIN = /[A-Za-z0-9]/;

/** Whether the word stands on its own in the text: MIS in "MIS 매장", not in "MISSION". Case does not matter. */
function mentions(text: string, word: string): boolean {
  const haystack = text.toLowerCase();
  const needle = word.trim().toLowerCase();
  if (needle.length < 2) return false;
  const joinsBefore = LATIN.test(needle[0] ?? "");
  const joinsAfter = LATIN.test(needle.at(-1) ?? "");
  return haystack.split(needle).some((before, index, parts) => {
    const after = parts[index + 1];
    if (after === undefined) return false;
    return !(joinsBefore && LATIN.test(before.at(-1) ?? " ")) && !(joinsAfter && LATIN.test(after[0] ?? " "));
  });
}

/** Words a work title opens with that say nothing about which work it is. */
const GENERIC_WORDS: ReadonlySet<string> = new Set(["후속", "어드민", "관리자", "화면", "기능", "개발", "추가", "수정", "삭제", "버그", "작업", "연동", "문서", "구현", "지원", "등록", "개선", "신규"]);
const TITLE_NOISE = /\b[A-Z][A-Z0-9]+-\d+\b|\[[^\]]*\]|\([^)]*\)/g;
const LATIN_WORD = /^[A-Za-z][A-Za-z0-9+._-]*/;

function titleWords(title: string): string[] {
  return title
    .replace(TITLE_NOISE, " ")
    .split(/[\s·,/]+/)
    .map((word) => word.replace(/:$/, ""))
    .filter(Boolean);
}

/** The first Latin word of a work title, which is usually the product or system it is about (U+, MIS, webp). */
function latinWordIn(title: string): string | null {
  return titleWords(title).map((word) => LATIN_WORD.exec(word)?.[0]).find((word) => word !== undefined) ?? null;
}

/** The product or system a work title names: its first Latin word, else its first telling word. */
function titleKeyword(title: string): string {
  const words = titleWords(title);
  return latinWordIn(title) ?? words.find((word) => word.length >= 2 && !GENERIC_WORDS.has(word)) ?? words[0] ?? title.trim();
}

/**
 * The keyword one piece of work goes under: the one sia set for it, one of her keywords its name contains, or the
 * one its own name suggests (the product its title names, the folder a card-less session runs in).
 */
function keywordOf(topic: WorkTopic, vocabulary: KeywordVocabulary): string | null {
  return vocabulary.byTopic.get(topic.key) ?? vocabulary.words.find((word) => mentions(topic.label, word)) ?? topic.keyword;
}

/** More keywords than this in one turn means it swept over the board rather than being about one piece of work. */
const MAX_TURN_KEYWORDS = 2;

/** What one turn is about by what it touched; a sweep keeps only what the person named and the worker that reported. */
function inferredKeywords(turn: ResolvedTurn, vocabulary: KeywordVocabulary): string[] {
  const words = turn.topics.flatMap((topic) => keywordOf(topic, vocabulary) ?? []);
  const distinct = words.filter((word, index) => words.findIndex((each) => keywordKey(each) === keywordKey(word)) === index);
  if (turn.labelled || distinct.length <= MAX_TURN_KEYWORDS) return distinct;
  const reported = turn.reporter ? keywordOf(turn.reporter, vocabulary) : null;
  return distinct.filter((word) => mentions(turn.said, word) || (reported !== null && keywordKey(word) === keywordKey(reported)));
}

function keywordTopics(words: string[], vocabulary: KeywordVocabulary): Topic[] {
  const canonical = (word: string) => vocabulary.words.find((known) => keywordKey(known) === keywordKey(word)) ?? word.trim();
  return unique(words.map((word) => ({ key: keywordKey(word), label: canonical(word) })));
}

/**
 * The topics and keywords of each turn of one conversation. The keyword sia set wins; otherwise each topic's
 * keyword, or one of sia's keywords in what the person said. A follow-up of the person's that finds none keeps
 * the keywords of the turn before when that one continues.
 */
export function turnTopics(steps: readonly ActivityStep[], sources: TopicSources, vocabulary: KeywordVocabulary = NO_VOCABULARY): TurnTopics[] {
  const resolved = resolveTurns(steps, sources);
  return resolved.reduce<TurnTopics[]>((done, turn, index) => {
    const own =
      turn.set.length > 0
        ? turn.set
        : turn.topics.length > 0
          ? inferredKeywords(turn, vocabulary)
          : vocabulary.words.filter((word) => mentions(turn.said, word));
    const previous = done.at(-1);
    const before = resolved[index - 1];
    const carry = own.length === 0 && turn.typed && previous !== undefined && before !== undefined && continues(before);
    const keywords = carry ? previous.keywords : keywordTopics(own, vocabulary);
    return [...done, { leadId: turn.leadId, stepIds: turn.stepIds, topics: turn.topics, keywords }];
  }, []);
}
