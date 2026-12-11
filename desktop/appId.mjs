/** What /api/health answers as `app`; the launcher and apply-app use it to tell our server from another one on the port. */
export const APP_ID = "sia";
// The name the server answered with before the app became sia; a server still running an older build sends it.
const LEGACY_APP_ID = "agent-control";

export function isOurApp(app) {
  return app === APP_ID || app === LEGACY_APP_ID;
}
