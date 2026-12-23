export function restoreUnsent(current: string, unsent: string, separator = "\n"): string {
  return current.trim() ? `${unsent}${separator}${current}` : unsent;
}
