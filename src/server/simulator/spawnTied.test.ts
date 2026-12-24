import { spawn } from "node:child_process";
import { expect, it } from "vitest";
import { spawnTied } from "./spawnTied";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const firstLine = (stream: NodeJS.ReadableStream) => new Promise<string>((resolve) => stream.once("data", (chunk: Buffer) => resolve(chunk.toString("utf8").trim())));
const SLEEPER = ["-e", "console.error(process.pid); setInterval(() => {}, 1000)"];

it("ends the program when it is stopped", async () => {
  const tied = spawnTied(process.execPath, SLEEPER, process.env);
  const pid = Number(await firstLine(tied.stderr));
  expect(alive(pid)).toBe(true);
  tied.stop();
  await tied.exited;
  await expect.poll(() => alive(pid)).toBe(false);
});

it("ends the program when the process that started it is killed outright", async () => {
  const command = spawnTied.commandOf(process.execPath, SLEEPER);
  const script = `const { spawn } = require("node:child_process"); spawn(${JSON.stringify(command.file)}, ${JSON.stringify(command.args)}, { stdio: ["pipe", "ignore", "inherit"] }); setInterval(() => {}, 1000)`;
  const owner = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "ignore", "pipe"] });
  const pid = Number(await firstLine(owner.stderr));
  expect(alive(pid)).toBe(true);
  owner.kill("SIGKILL");
  await expect.poll(() => alive(pid), { timeout: 3000 }).toBe(false);
});

it("settles when the program ends by itself", async () => {
  await spawnTied(process.execPath, ["-e", ""], process.env).exited;
});
