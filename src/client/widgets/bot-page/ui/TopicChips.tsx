"use client";

import { topicTone } from "../model/topicTone";
import type { Topic } from "../model/topics";
import { topicChipClass } from "./topicToneClass";

/** The filter key that keeps the turns no topic was found for. */
export const GENERAL_TOPIC = "general";

const CHIP = "shrink-0 rounded-full px-2.5 py-1 text-[12px] leading-none font-semibold whitespace-nowrap";
const CHIP_TONE = { on: "bg-fg text-bg", off: "bg-tint-2 text-muted hover:text-fg" } as const;
/** A 4px bar in its own strip under the chips; the top padding, 4px more than the bottom, keeps the chips centred. */
const THIN_SCROLLBAR =
  "pt-1.5 pb-0.5 [&::-webkit-scrollbar]:h-1 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-hair [&::-webkit-scrollbar-thumb:hover]:bg-faint";

export interface TopicCount {
  topic: Topic;
  turns: number;
}

interface TopicBarProps {
  topics: TopicCount[];
  /** Turns with no topic, shown as 기타. */
  generalTurns: number;
  active: string | null;
  onPick: (key: string | null) => void;
}

/** Every keyword of today's chat with how many turns it has; picking one keeps only its turns, 전체 shows them all again. */
export function TopicBar({ topics, generalTurns, active, onPick }: TopicBarProps) {
  const chip = (key: string | null, label: string, turns: number | null, toned = false) => (
    <button
      key={key ?? "all"}
      type="button"
      aria-pressed={active === key}
      data-topic-tone={toned && key ? topicTone(key) : undefined}
      onClick={() => onPick(active === key ? null : key)}
      className={`${CHIP} ${toned && key ? topicChipClass(key, active === key) : active === key ? CHIP_TONE.on : CHIP_TONE.off}`}
    >
      {label}
      {turns !== null && <span className="ml-1 font-normal opacity-70">{turns}</span>}
    </button>
  );
  return (
    <div role="group" aria-label="주제" className={`flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto ${THIN_SCROLLBAR}`}>
      {chip(null, "전체", null)}
      {topics.map(({ topic, turns }) => chip(topic.key, topic.label, turns, true))}
      {generalTurns > 0 && chip(GENERAL_TOPIC, "기타", generalTurns)}
    </div>
  );
}

const MAX_TURN_CHIPS = 3;

interface TurnChipsProps {
  topics: Topic[];
  active: string | null;
  onPick: (key: string) => void;
}

/** The keywords at the start of a turn whose keywords differ from the turn before; pressing one filters to it. */
export function TurnChips({ topics, active, onPick }: TurnChipsProps) {
  const shown = topics.slice(0, MAX_TURN_CHIPS);
  return (
    <div data-turn-topics className="flex flex-wrap items-center gap-1 pt-2">
      {shown.map((topic) => (
        <button
          key={topic.key}
          type="button"
          data-topic-tone={topicTone(topic.key)}
          onClick={() => onPick(topic.key)}
          className={`rounded-full px-2 py-0.5 text-[11px] leading-none font-semibold ${topicChipClass(topic.key, active === topic.key)}`}
        >
          {topic.label}
        </button>
      ))}
      {topics.length > shown.length && <span className="text-[11px] text-faint">+{topics.length - shown.length}</span>}
    </div>
  );
}

interface TurnHeadProps {
  topics: Topic[];
}

/** The top of one message-and-answer unit under a picked keyword: the work it was about, such as the card's title. */
export function TurnHead({ topics }: TurnHeadProps) {
  return (
    <p data-turn-head className="truncate pt-2 text-[11px] leading-none font-semibold text-faint">
      {topics.map((topic) => topic.label).join(" · ")}
    </p>
  );
}
