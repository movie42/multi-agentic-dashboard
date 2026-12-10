import "server-only";
import { appUrlOf } from "@/common/sourceLinks/sourceLinks";
import type { ExecFileFn } from "./ports";

/**
 * Opens a PRD, Jira or Figma link: first in its desktop app through the app's URL scheme, then in the
 * default browser. macOS `open` exits non-zero when no app has registered the scheme, which is the fallback cue.
 */
export async function openSourceLink(url: string, exec: ExecFileFn): Promise<"app" | "browser"> {
  const target = new URL(url);
  if (target.protocol !== "https:" && target.protocol !== "http:") throw new Error("source link must be an http(s) URL");
  const appUrl = appUrlOf(target.href);
  if (appUrl) {
    try {
      await exec("open", [appUrl]);
      return "app";
    } catch (error) {
      console.warn("[open-source-link] app open failed, falling back to the browser", appUrl, error);
    }
  }
  await exec("open", [target.href]);
  return "browser";
}
