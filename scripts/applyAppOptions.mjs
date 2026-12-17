/**
 * Options of scripts/apply-app.mjs. The in-app button runs it bare; `bun run desktop:redeploy` adds
 * both flags to apply what was just merged to main.
 */
export function parseApplyArgs(argv) {
  return { fromMain: argv.includes("--from-main"), restartDaemon: argv.includes("--restart-daemon") };
}

/** Why `--from-main` cannot pull here, or null. The daemon runs from this checkout, so it must hold main as merged. */
export function mainCheckoutProblem({ branch, changedFiles }) {
  if (branch !== "main") return `this checkout is on ${branch}, not main — switch to main first`;
  if (changedFiles.length > 0) return `this checkout has uncommitted changes: ${changedFiles.join(", ")}`;
  return null;
}
