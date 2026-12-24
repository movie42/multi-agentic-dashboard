import { describe, expect, it } from "vitest";
import { hardToUndoIn, usesZshOnlySyntax } from "./commandCheck";

describe("usesZshOnlySyntax", () => {
  it.each(["for x in ${(f)f}; do cat $x; done", 'F=(${(f)"$(git diff --name-only)"})', "n=${${f#A-}%.png}", "ls ${=flags}", "ls ${~pattern}", "ls $=flags"])("finds it in %s", (command) => {
    expect(usesZshOnlySyntax(command)).toBe(true);
  });

  it.each(["for x in $f; do cat \"$x\"; done", "echo ${name:-none} ${f%.png} ${#list}", "echo $(git ls-files | head -2)", "A=1 B=$A ls"])("leaves %s alone", (command) => {
    expect(usesZshOnlySyntax(command)).toBe(false);
  });
});

describe("hardToUndoIn", () => {
  it.each([
    ["rm -rf dist", ["rm"]],
    ["/bin/rm a; rmdir b", ["rm", "rmdir"]],
    ["find . -name '*.log' -delete", ["delete"]],
    ["python3 -c 'shutil.rmtree(p)'", ["rmtree"]],
    ["node -e 'fs.rmSync(p)'", ["rmSync"]],
    ["git push origin main", ["push"]],
    ["git reset --hard && git clean -fd", ["reset", "clean"]],
    ["git worktree remove ../x", ["remove"]],
    ["gh issue close 43", ["close"]],
  ])("finds what %s does", (command, words) => {
    expect(hardToUndoIn(command)).toEqual(words);
  });

  it("finds nothing in a command that only reads", () => {
    expect(hardToUndoIn("cat app/form.tsx; git ls-files | grep -n confirm")).toEqual([]);
  });
});
