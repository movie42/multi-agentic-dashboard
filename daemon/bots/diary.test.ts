import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRIEFING_HEADING, WRAPUP_HEADING, withSection, writeDiarySection } from "./diary.ts";

const NOTE = ["# 업무일지", "", "## 오늘 할 일", "- 리뷰", "", "## 한 일", "- 아침 회의", ""].join("\n");

describe("diary", () => {
  it("puts a new section right above 한 일 and leaves the rest alone", () => {
    const next = withSection(NOTE, BRIEFING_HEADING, "- 새 글 3건");
    expect(next).toBe(["# 업무일지", "", "## 오늘 할 일", "- 리뷰", "", BRIEFING_HEADING, "", "- 새 글 3건", "", "## 한 일", "- 아침 회의", ""].join("\n"));
  });

  it("replaces only its own section, keeping ### lines inside it", () => {
    const once = withSection(withSection(NOTE, BRIEFING_HEADING, "- 옛 글"), WRAPUP_HEADING, "### 오늘 끝난 것\n- 없음");
    const twice = withSection(once, BRIEFING_HEADING, "- 새 글");
    expect(twice).not.toContain("옛 글");
    expect(twice).toContain(`${BRIEFING_HEADING}\n\n- 새 글\n\n${WRAPUP_HEADING}\n\n### 오늘 끝난 것\n- 없음\n\n## 한 일`);
  });

  it("skips a day whose note does not exist instead of creating it", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "diary-"));
    expect(await writeDiarySection(folder, "2026-12-01", BRIEFING_HEADING, "- a")).toBe(false);
    await writeFile(path.join(folder, "업무일지 2026-12-02.md"), NOTE);
    expect(await writeDiarySection(folder, "2026-12-02", BRIEFING_HEADING, "- a")).toBe(true);
    expect(await readFile(path.join(folder, "업무일지 2026-12-02.md"), "utf8")).toContain(`${BRIEFING_HEADING}\n\n- a`);
  });
});
