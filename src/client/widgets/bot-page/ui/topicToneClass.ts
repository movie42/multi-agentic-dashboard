import { topicTone, type TopicTone } from "../model/topicTone";

/** Written out whole so Tailwind finds every class; the swatch tokens are the same in light and dark, the text stays `fg`. */
const CHIP: Record<TopicTone, { off: string; on: string }> = {
  red: { off: "bg-swatch-red/15 hover:bg-swatch-red/25", on: "bg-swatch-red/35" },
  orange: { off: "bg-swatch-orange/15 hover:bg-swatch-orange/25", on: "bg-swatch-orange/35" },
  yellow: { off: "bg-swatch-yellow/15 hover:bg-swatch-yellow/25", on: "bg-swatch-yellow/35" },
  green: { off: "bg-swatch-green/15 hover:bg-swatch-green/25", on: "bg-swatch-green/35" },
  teal: { off: "bg-swatch-teal/15 hover:bg-swatch-teal/25", on: "bg-swatch-teal/35" },
  blue: { off: "bg-swatch-blue/15 hover:bg-swatch-blue/25", on: "bg-swatch-blue/35" },
  violet: { off: "bg-swatch-violet/15 hover:bg-swatch-violet/25", on: "bg-swatch-violet/35" },
};

const UNIT: Record<TopicTone, string> = {
  red: "bg-swatch-red/10",
  orange: "bg-swatch-orange/10",
  yellow: "bg-swatch-yellow/10",
  green: "bg-swatch-green/10",
  teal: "bg-swatch-teal/10",
  blue: "bg-swatch-blue/10",
  violet: "bg-swatch-violet/10",
};

const PICKED = "text-fg shadow-[inset_0_0_0_1.5px_var(--fg)]";

/** A keyword chip in its keyword's colour; the picked one is outlined. */
export function topicChipClass(key: string, picked: boolean): string {
  const tone = CHIP[topicTone(key)];
  return picked ? `${tone.on} ${PICKED}` : `${tone.off} text-fg`;
}

/** The background of a run of turns under one keyword, the same hue as its chip. */
export function topicUnitClass(key: string): string {
  return UNIT[topicTone(key)];
}
