import { serve } from "@hono/node-server";
import { serverAddress } from "./address";
import { createApp } from "./app";

const { port, hostname } = serverAddress(process.env);
const app = createApp([]);

serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`[http] listening on http://${hostname}:${port}`);
});
