/** Expansion flags `${(f)x}`, nested expansion `${${x}…}`, and the split and glob marks `${=x}`, `${~x}`, `$=x`. */
const ZSH_ONLY = /\$\{(?:\([^()\s]+\)|\$\{|[=~^]+\w)|\$[=~]\w/;

const HARD_TO_UNDO =
  /\b(?:rm|rmdir|rmtree|rmSync|rmdirSync|unlink|unlinkSync|shred|truncate|trash|dd|delete|remove|clean|reset|restore|drop|prune|push|close|merge|publish|deploy|kill|pkill|killall)\b/g;

export function usesZshOnlySyntax(command: string): boolean {
  return ZSH_ONLY.test(command);
}

/** Words that name a hard-to-undo action. It matches words, not meaning: an empty list does not prove the command safe. */
export function hardToUndoIn(command: string): string[] {
  return [...new Set(command.match(HARD_TO_UNDO))];
}
