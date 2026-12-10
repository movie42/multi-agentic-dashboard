import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { vscodeDark, vscodeLight } from "@uiw/codemirror-theme-vscode";
import { useSyncExternalStore } from "react";
import type { GitTone } from "@/client/features/browse-files";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeScheme(onChange: () => void): () => void {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** The app follows the OS colour scheme, so the editor does too. */
export function usePrefersDark(): boolean {
  return useSyncExternalStore(subscribeScheme, () => window.matchMedia(DARK_QUERY).matches, () => false);
}

/** VS Code Light+ / Dark+, the colours the diff view already uses. */
export function codeTheme(dark: boolean): Extension {
  return [
    dark ? vscodeDark : vscodeLight,
    EditorView.theme({
      "&": { height: "100%", fontSize: "12.5px" },
      ".cm-scroller": { fontFamily: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)" },
    }),
  ];
}

/** Loads the file's grammar into `compartment` once it arrives; files with no known grammar stay plain text. */
export async function loadLanguage(view: EditorView, compartment: Compartment, file: string): Promise<void> {
  const description = LanguageDescription.matchFilename(languages, file.slice(file.lastIndexOf("/") + 1));
  if (!description) return;
  const support = await description.load();
  view.dispatch({ effects: compartment.reconfigure(support) });
}

export const GIT_TONE_TEXT: Record<GitTone, string> = {
  modified: "text-ask",
  added: "text-done",
  untracked: "text-done",
  deleted: "text-accent",
  conflicted: "text-accent",
  renamed: "text-now",
};
