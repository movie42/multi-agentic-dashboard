import { describe, expect, it } from "vitest";
import { MAX_SESSION_INPUT } from "@/common/actions/limits";
import { runWithInput } from "./runWithInput";

const ECHO = "process.stdin.setEncoding('utf8');let text='';process.stdin.on('data',(part)=>{text+=part});process.stdin.on('end',()=>process.stdout.write(process.argv.slice(1).join(',')+'|'+text))";

describe("runWithInput", () => {
  it("hands over more Korean text than a process argument can hold", async () => {
    const input = "가".repeat(MAX_SESSION_INPUT * 2);
    const { stdout } = await runWithInput(process.execPath, ["-e", ECHO, "a"], input, { maxBuffer: 16 * 1024 * 1024 });
    expect(stdout === `a|${input}`).toBe(true);
  });

  it("reports the program's own failure when it ends without reading", async () => {
    const run = runWithInput(process.execPath, ["-e", "process.stderr.write('nope');process.exit(3)"], "가".repeat(MAX_SESSION_INPUT), {});
    await expect(run).rejects.toMatchObject({ code: 3, stderr: "nope" });
  });
});
