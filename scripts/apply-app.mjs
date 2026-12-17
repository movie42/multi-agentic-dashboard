// Run by the dashboard's "앱 빌드 · 재설치" button in a shell box. It records each phase in
// dist/app-build.json so the panel can follow the job across the app restart, which kills the
// server that started it.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isOurApp } from "../desktop/appId.mjs";
import { changedFilesOf, mainCheckoutProblem, parseApplyArgs } from "./applyAppOptions.mjs";

const root = process.cwd();
const statusFile = path.join(root, "dist", "app-build.json");
const appPath = path.join(homedir(), "Applications", "sia.app");
const PORT = Number(process.env.SIA_PORT ?? process.env.AGENT_CONTROL_PORT ?? 3199);
const RELAUNCH_TIMEOUT_MS = 90_000;

const options = parseApplyArgs(process.argv.slice(2));
const startedAt = Date.now();
let commit = null;

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

if (options.fromMain) {
  const porcelain = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
  const problem = mainCheckoutProblem({ branch: git(["branch", "--show-current"]), changedFiles: changedFilesOf(porcelain) });
  if (problem) {
    console.error(`[apply-app] ${problem}`);
    process.exit(1);
  }
  const pulled = spawnSync("git", ["pull", "--ff-only", "origin", "main"], { cwd: root, stdio: "inherit" });
  if (pulled.status !== 0) {
    console.error(`[apply-app] git pull --ff-only origin main exited with ${pulled.status ?? pulled.signal}`);
    process.exit(1);
  }
}

try {
  commit = git(["rev-parse", "HEAD"]) || null;
} catch (error) {
  console.warn("[apply-app] git rev-parse", error.message);
}

function record(fields) {
  mkdirSync(path.dirname(statusFile), { recursive: true });
  writeFileSync(statusFile, JSON.stringify({ pid: process.pid, startedAt, commit, ...fields }, null, 2));
}

function fail(phase, message) {
  console.error(`[apply-app] ${message}`);
  record({ phase, result: "failed", message, finishedAt: Date.now() });
  process.exit(1);
}

function step(phase, args) {
  record({ phase });
  const result = spawnSync("bun", args, { cwd: root, stdio: "inherit" });
  if (result.error) fail(phase, `bun ${args.join(" ")}: ${result.error.message}`);
  if (result.status !== 0) fail(phase, `bun ${args.join(" ")} exited with ${result.status ?? result.signal}`);
}

function runningCommit() {
  return new Promise((resolve) => {
    const request = http.get(`http://127.0.0.1:${PORT}/api/health`, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        try {
          const parsed = JSON.parse(body);
          resolve(isOurApp(parsed.app) ? (parsed.commit ?? null) : null);
        } catch {
          resolve(null);
        }
      });
    });
    request.on("error", () => resolve(null));
    request.setTimeout(1500, () => {
      request.destroy();
      resolve(null);
    });
  });
}

if (!options.relaunchOnly) {
  step("building", ["run", "desktop:build"]);
  step("installing", ["run", "desktop:install"]);
  step("installing", ["run", "skills:install"]);
}

if (options.restartDaemon && !options.relaunchOnly) {
  // The daemon is often this script's own ancestor (a session's shell) and stopping it can end this process,
  // so a detached copy of this script restarts it, relaunches the app and records the result under its own pid.
  const relauncher = spawn(process.execPath, [fileURLToPath(import.meta.url), "--relaunch-only", "--restart-daemon"], {
    cwd: root,
    detached: true,
    stdio: "ignore",
  });
  relauncher.unref();
  record({ phase: "relaunching", pid: relauncher.pid });
  console.log(`[apply-app] restarting the session daemon and the app; ${statusFile} shows the result`);
  process.exit(0);
}

record({ phase: "relaunching" });
if (options.restartDaemon) {
  // -a: pkill skips ancestors by default. The app starts a fresh daemon, which restores the open sessions.
  spawnSync("pkill", ["-TERM", "-a", "-f", "/daemon/main\\.ts"], { stdio: "ignore" });
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
const opened = spawnSync("open", [appPath], { stdio: "inherit" });
if (opened.status !== 0) fail("relaunching", `open "${appPath}" exited with ${opened.status ?? opened.signal}`);

const deadline = Date.now() + RELAUNCH_TIMEOUT_MS;
let seen = null;
while (Date.now() < deadline) {
  seen = await runningCommit();
  if (seen && (commit === null || seen === commit)) break;
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
if (!seen) fail("relaunching", `the app did not answer on port ${PORT} within ${RELAUNCH_TIMEOUT_MS / 1000}s`);
if (commit !== null && seen !== commit) fail("relaunching", `the app came back on ${seen.slice(0, 7)}, not the build ${commit.slice(0, 7)}`);

record({ phase: "relaunching", result: "done", finishedAt: Date.now() });
console.log(`[apply-app] sia is running ${commit ? commit.slice(0, 7) : "the new build"}`);
