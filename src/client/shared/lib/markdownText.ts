const FENCED = /^\s*```[\s\S]*?^\s*```/gm;

/** An unfenced diff, whose - and + lines would otherwise read as one list. */
export function isDiff(text: string): boolean {
  const prose = text.replace(FENCED, "");
  return /^(?:@@ |diff --git )/m.test(prose) || (/^\+\s/m.test(prose) && /^-\s/m.test(prose));
}

/** Whether the emphasis at `from`–`to` is part of a path, a name or a sum, such as `src/__init__.py` or `2*3*4`. */
export function isLiteralEmphasis(source: string, from: number, to: number): boolean {
  return /[\w/]/.test(source.slice(Math.max(from - 1, 0), from)) || /^(?:[\w/]|\.\w)/.test(source.slice(to, to + 2));
}
