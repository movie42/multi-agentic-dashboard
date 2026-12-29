import { homedir } from "node:os";
import path from "node:path";
import { RUNNER_USAGE_FILE } from "@/common/runner/types";
import { SESSION_LINEAGE_FILE } from "@/common/handoff/lineage";
import { appEnv } from "@/common/app/env";

export const DATA_DIR = appEnv("DATA_DIR") ?? path.join(homedir(), ".local", "share", "agent-control");

export const PROJECTS_FILE = process.env.PROJECTS_FILE ?? path.join(DATA_DIR, "projects.json");
export const SETTINGS_FILE = appEnv("SETTINGS_FILE") ?? path.join(DATA_DIR, "settings.json");
export const SIMULATORS_OFF_FILE = path.join(DATA_DIR, "simulators-off.json");
export const TERMINAL_ALIAS_FILE = process.env.TERMINAL_ALIAS_FILE ?? path.join(DATA_DIR, "terminal-aliases.json");
export const WORKTREE_META_FILE = process.env.WORKTREE_META_FILE ?? path.join(DATA_DIR, "worktrees.json");
export const TOKEN_LEDGER_FILE = process.env.TOKEN_LEDGER_FILE ?? path.join(DATA_DIR, "token-ledger.json");
export const LINEAGE_FILE = process.env.SESSION_LINEAGE_FILE ?? path.join(DATA_DIR, SESSION_LINEAGE_FILE);
export const USAGE_FILE = process.env.RUNNER_USAGE_FILE ?? path.join(DATA_DIR, RUNNER_USAGE_FILE);
export const ORCA_BIN = process.env.ORCA_BIN ?? "/Applications/Orca.app/Contents/Resources/bin/orca";
