import { describe, expect, it } from "vitest";
import type { ExecFileFn } from "./ports";
import { openSourceLink } from "./openSourceLink";

function recordingExec(failing: (target: string) => boolean): { exec: ExecFileFn; opened: string[] } {
  const opened: string[] = [];
  const exec: ExecFileFn = async (_file, args) => {
    const target = args.at(-1) ?? "";
    opened.push(target);
    if (failing(target)) throw new Error("No application knows how to open URL");
    return { stdout: "", stderr: "" };
  };
  return { exec, opened };
}

const FIGMA = "https://www.figma.com/design/KEY/File?node-id=1-2";

describe("openSourceLink", () => {
  it("opens a Figma link in the Figma app when the app takes it", async () => {
    const { exec, opened } = recordingExec(() => false);
    await expect(openSourceLink(FIGMA, exec)).resolves.toBe("app");
    expect(opened).toEqual(["figma://design/KEY/File?node-id=1-2"]);
  });

  it("falls back to the browser when no app opens the app address", async () => {
    const { exec, opened } = recordingExec((target) => target.startsWith("figma:"));
    await expect(openSourceLink(FIGMA, exec)).resolves.toBe("browser");
    expect(opened).toEqual(["figma://design/KEY/File?node-id=1-2", FIGMA]);
  });

  it("opens a Jira issue straight in the browser", async () => {
    const { exec, opened } = recordingExec(() => false);
    await expect(openSourceLink("https://x.atlassian.net/browse/COMP-1", exec)).resolves.toBe("browser");
    expect(opened).toEqual(["https://x.atlassian.net/browse/COMP-1"]);
  });

  it("refuses anything that is not an http(s) address", async () => {
    const { exec, opened } = recordingExec(() => false);
    await expect(openSourceLink("file:///etc/passwd", exec)).rejects.toThrow();
    expect(opened).toEqual([]);
  });
});
