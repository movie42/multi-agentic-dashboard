import "server-only";
import { appSettingsSchema, type AppSettingsValue } from "@/common/settings/schema";
import type { Report } from "@/server/shared/fallback";
import { JsonFile } from "@/server/shared/JsonFile";

/** App-wide settings a person sets in the 설정 window, kept in settings.json next to projects.json. */
export class AppSettings {
  private readonly file: JsonFile<AppSettingsValue>;

  constructor(file: string, warn: Report) {
    this.file = new JsonFile({ file, schema: appSettingsSchema, empty: () => ({ jira: { site: null } }), warn, scope: "settings" });
  }

  read(): Promise<AppSettingsValue> {
    return this.file.read();
  }

  async setJiraSite(site: string | null): Promise<AppSettingsValue> {
    return this.file.update((current) => ({ ...current, jira: { ...current.jira, site } }));
  }
}
