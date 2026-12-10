import { queryOptions } from "@tanstack/react-query";
import type { AppSettingsValue, SettingsResponse, SettingsUpdate } from "@/common/settings/schema";
import { readJson } from "@/client/shared/api/json";

export const settingsKey = ["settings"] as const;

function unwrap(response: SettingsResponse): AppSettingsValue {
  if (!response.ok) throw new Error(response.error);
  return response.settings;
}

export function settingsQueryOptions() {
  return queryOptions({
    queryKey: settingsKey,
    queryFn: async ({ signal }) => unwrap(await readJson<SettingsResponse>(await fetch("/api/settings", { signal, cache: "no-store" }))),
  });
}

export async function saveSettings(update: SettingsUpdate): Promise<AppSettingsValue> {
  const response = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update) });
  return unwrap(await readJson<SettingsResponse>(response));
}

export function settingsWindowHref(): string {
  return "/settings";
}
