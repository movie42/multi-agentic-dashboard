import { serve } from "@hono/node-server";
import { serverAddress } from "./address";
import { createApp } from "./app";
import { routes } from "./routes";

const { port, hostname } = serverAddress(process.env);
const app = createApp(routes);

serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`[http] listening on http://${hostname}:${port}`);
});
