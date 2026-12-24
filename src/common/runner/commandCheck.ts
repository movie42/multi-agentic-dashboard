/** Expansion flags `${(f)x}`, nested expansion `${${x}…}`, and the split and glob marks `${=x}`, `${~x}`, `$=x`. */
const ZSH_ONLY = /\$\{(?:\([\w@#%*^~][^()]*\)|\$\{|[=~^]+\w)|\$[=~]\w/;

/** Text the shell passes on unread: the body of a heredoc with a quoted mark, and single-quoted text. */
const LITERAL_TEXT = /<<-?\s*(['"])(\w+)\1[\s\S]*?\n\s*\2(?=\n|$)|'[^']*'/g;

const HARD_TO_UNDO = new RegExp(
  [
    /(?<![a-z0-9])(?:rm|rmdir|rmtree|rmSync|rmdirSync|unlink|unlinkSync|shred|truncate|trash|dd|mv|delete|remove|destroy|clean|clear|reset|restore|checkout|drop|prune|push|close|merge(?!-(?:base|tree))|publish|unpublish|deploy|kill|pkill|killall)(?![a-z0-9])/,
    /\bbranch -D\b/,
    /\b(?:sed|perl) -i/,
    // A redirect that replaces a file; `>>`, `2>&1` and /dev/null replace nothing.
    /(?<=^|\s|\d)>\|?(?![>&=(]|\s*\/dev\/null)\s*[^\s;|&]+/,
  ]
    .map((pattern) => pattern.source)
    .join("|"),
  "gi",
);

export function usesZshOnlySyntax(command: string): boolean {
  return ZSH_ONLY.test(command.replace(LITERAL_TEXT, ""));
}

/** Words that name a hard-to-undo action. It matches words, not meaning: an empty list does not prove the command safe. */
export function hardToUndoIn(command: string): string[] {
  return [...new Set(command.match(HARD_TO_UNDO))];
}
