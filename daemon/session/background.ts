// Claude Code counts what runs in the background in the line under its prompt box
// ("· 1 background task · ↓ to manage"; older builds say "1 shell" or "2 bashes running").
// No hook reports it, so the screen is the only trace.
const BACKGROUND = /·\s*\d+\s+(?:background tasks?|shells?|bash(?:es)? running)\b/i;
const FOOTER_ROWS = 6;

export function backgroundOnScreen(lines: readonly string[]): boolean {
  return lines.slice(-FOOTER_ROWS).some((line) => BACKGROUND.test(line));
}
