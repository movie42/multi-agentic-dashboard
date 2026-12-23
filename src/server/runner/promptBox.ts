const RULE = /^─{10,}(?: .+ ─+)?$/;
const HIDDEN_ABOVE = /^─+ ↑ (\d+) more ─*(?: .+ ─+)?$/;
const HIDDEN_BELOW = /^─+ ↓ \d+ more ─*(?: .+ ─+)?$/;
const PROMPT_MARK = /^❯\s?/;
const LEVEL_METER = /[▁▂▃▄▅▆▇█]+$/;
const PLACEHOLDER = /^Try "[^"\n]*"$/;
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/;
const BOX_MARGIN = 4;

export interface PromptBox {
  status: string;
  footer: string;
  text: string;
  rows: string[];
  hidden: number;
  cols: number;
  framed: boolean;
}

export interface HeardText {
  cols: number;
  hidden: number;
  prefix: string;
  rows: string[];
}

const cellWidth = (text: string) => Array.from(text).reduce((sum, char) => sum + (WIDE.test(char) ? 2 : 1), 0);

function separatorOf(row: string, next: string, width: number): string {
  if (width <= 0) return "\n";
  const used = cellWidth(row);
  const lastWord = row.slice(row.lastIndexOf(" ") + 1);
  const nextWord = next.split(" ", 1)[0] ?? "";
  if (used >= width - 1 && cellWidth(lastWord) + cellWidth(nextWord) > width) return "";
  return used + 1 + cellWidth(nextWord) >= width ? " " : "\n";
}

function joinRows(rows: string[], cols: number): string {
  return rows.reduce((text, row, index) => (index === 0 ? row : text + separatorOf(rows[index - 1] ?? "", row, cols - BOX_MARGIN) + row), "");
}

export function readPromptBox(lines: string[]): PromptBox | null {
  const normalized = lines.map((line) => line.replace(/\u00a0/g, " ").trimEnd());
  const scrolledAt = normalized.findLastIndex((line) => HIDDEN_ABOVE.test(line));
  const promptAt = normalized.findLastIndex((line) => PROMPT_MARK.test(line));
  const scrolled = scrolledAt > promptAt;
  const first = scrolled ? scrolledAt + 1 : promptAt;
  if (first < 0) return null;
  const length = normalized.slice(first + 1).findIndex((line) => RULE.test(line.trim()) || HIDDEN_BELOW.test(line));
  const end = length < 0 ? normalized.length : first + 1 + length;
  const topRule = RULE.test(normalized[first - 1]?.trim() ?? "");
  const cols = length < 0 ? 0 : cellWidth(normalized[end] ?? "");
  const rows = normalized
    .slice(first, end)
    .map((line, index) => (index === 0 && !scrolled ? line.replace(PROMPT_MARK, "") : line.replace(/^ {2}/, "")))
    .map((row, index, all) => (index === all.length - 1 ? row.replace(LEVEL_METER, "").trimEnd() : row));
  const text = joinRows(rows, cols).trim();
  const empty = PLACEHOLDER.test(text);
  return {
    status: normalized[scrolled || topRule ? first - 2 : first - 1] ?? "",
    footer: normalized.slice(end + 1).join("\n"),
    text: empty ? "" : text,
    rows: empty ? [""] : rows,
    hidden: scrolled ? Number(HIDDEN_ABOVE.exec(normalized[scrolledAt] ?? "")?.[1] ?? 0) : 0,
    cols,
    framed: (scrolled || topRule) && length >= 0,
  };
}

export function readPrompt(lines: string[]): string {
  return readPromptBox(lines)?.text ?? "";
}

export function heardText(heard: HeardText | null): string {
  return heard ? `${heard.prefix}${joinRows(heard.rows, heard.cols)}`.trim() : "";
}

export function hear(previous: HeardText | null, box: PromptBox): HeardText {
  const { cols, hidden, rows } = box;
  if (hidden === 0 || !previous) return { cols, hidden, prefix: "", rows };
  const kept = hidden - previous.hidden;
  if (cols === previous.cols && kept >= 0 && kept <= previous.rows.length) {
    return { ...previous, rows: [...previous.rows.slice(0, kept), ...rows] };
  }
  const before = heardText(previous);
  const seam = before.lastIndexOf(rows.find((row) => row.trim())?.trim() ?? "");
  return { cols, hidden, prefix: seam < 0 ? `${before} ` : before.slice(0, seam), rows };
}
