import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface RunOptions {
  cwd?: string;
  timeout?: number;
  maxBuffer?: number;
}

export async function runWithInput(file: string, args: string[], input: string, options: RunOptions): Promise<{ stdout: string; stderr: string }> {
  const running = execFileAsync(file, args, options);
  running.child.stdin?.on("error", (error: Error) => console.warn("[run] input not read", file, error.message));
  running.child.stdin?.end(input);
  return running;
}
