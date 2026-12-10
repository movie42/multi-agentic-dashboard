import { z } from "zod";

/** A Jira Cloud site such as https://abc.atlassian.net; only its origin is kept, so `/browse/<key>` can follow it. */
export const jiraSiteSchema = z.url({ protocol: /^https$/ }).transform((url) => new URL(url).origin);

export const appSettingsSchema = z.object({
  jira: z.object({ site: z.string().nullable() }),
});

export type AppSettingsValue = z.infer<typeof appSettingsSchema>;

export const settingsUpdateSchema = z.object({ jiraSite: jiraSiteSchema.nullable() });

export type SettingsUpdate = z.input<typeof settingsUpdateSchema>;

export type SettingsResponse = { ok: true; settings: AppSettingsValue } | { ok: false; error: string };
