import { z } from "zod";
import type { Simulator } from "../../src/common/simulator/types.ts";

const LIST_MS = 30_000;
/** A cold boot on a busy Mac, with its touch input taken back, can take minutes. */
const BOOT_MS = 240_000;

const listSchema = z.object({
  ok: z.literal(true),
  simulators: z.array(z.object({ udid: z.string(), name: z.string(), os: z.string(), booted: z.boolean(), touchBlocked: z.boolean(), keptOff: z.boolean(), serial: z.string().optional() })),
});
const doneSchema = z.object({ ok: z.literal(true) });
const refusedSchema = z.object({ error: z.string() });

/** Simulators through the app server, which alone turns them on and off. */
export class SimulatorClient {
  constructor(private readonly deps: { origins: readonly string[]; fetch: typeof fetch }) {}

  async list(): Promise<Simulator[]> {
    return (await this.call("", { method: "GET", signal: AbortSignal.timeout(LIST_MS) }, listSchema)).simulators;
  }

  async boot(udid: string): Promise<void> {
    await this.call(`/${udid}/boot`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(BOOT_MS) }, doneSchema);
  }

  private async call<T>(path: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
    const [response] = await this.deps.origins.reduce<Promise<Response[]>>(async (earlier, origin) => {
      const answered = await earlier;
      if (answered.length > 0) return answered;
      return this.deps.fetch(`${origin}/api/simulators${path}`, init).then(
        (response) => [response],
        (error: unknown) => {
          // Only a server that is not there may be passed over; a slow one is still at work.
          if (init.signal?.aborted) throw new Error("the app took too long to answer");
          console.warn("[simulators] no app server at", origin, error instanceof Error ? error.message : error);
          return [];
        },
      );
    }, Promise.resolve([]));
    if (!response) throw new Error("The sia app is not running, so its simulators are not reachable.");
    const body: unknown = await response.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    const refused = refusedSchema.safeParse(body);
    throw new Error(refused.success ? refused.data.error : `the app answered ${response.status}`);
  }
}
