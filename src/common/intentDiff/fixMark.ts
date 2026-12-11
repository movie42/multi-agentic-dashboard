/** The agent ends an answer with the agreed fixes between these tags; the page never shows them as text. */
export const FIX_MARK_OPEN = "<agreed-fixes>";
export const FIX_MARK_CLOSE = "</agreed-fixes>";

/** The answer as the person reads it, also while it streams and the mark is only half written. */
export function visibleAnswer(text: string): string {
  const at = text.indexOf(FIX_MARK_OPEN);
  return at < 0 ? text : text.slice(0, at).trimEnd();
}
