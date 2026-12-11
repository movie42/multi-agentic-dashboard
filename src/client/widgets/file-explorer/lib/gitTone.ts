import type { GitTone } from "@/client/features/browse-files";

export const GIT_TONE_TEXT: Record<GitTone, string> = {
  modified: "text-ask",
  added: "text-done",
  untracked: "text-done",
  deleted: "text-accent",
  conflicted: "text-accent",
  renamed: "text-now",
};
