/** The app's own environment variable: SIA_<name>, else AGENT_CONTROL_<name> as it was named before the app became sia. */
export function appEnv(name: string): string | undefined {
  return process.env[`SIA_${name}`] ?? process.env[`AGENT_CONTROL_${name}`];
}
