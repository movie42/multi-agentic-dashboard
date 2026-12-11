import { services } from "@/server/container";
import { APP_ID } from "../../../../desktop/appId.mjs";

// desktop/main.mjs reads `app` to tell its own server apart from another app holding the same port;
// scripts/apply-app.mjs reads `commit` to confirm the relaunched app runs the new build.
export async function GET() {
  const build = await services().appStatus.runningBuild();
  return Response.json({ app: APP_ID, commit: build?.commit ?? null });
}
