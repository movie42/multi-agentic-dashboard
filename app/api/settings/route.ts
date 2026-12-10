import { connection } from "next/server";
import { settingsUpdateSchema, type SettingsResponse } from "@/common/settings/schema";
import { reportWarning, services } from "@/server/container";

export async function GET() {
  await connection();
  try {
    return Response.json({ ok: true, settings: await services().settings.read() } satisfies SettingsResponse, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    reportWarning("settings", error);
    return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies SettingsResponse, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const parsed = settingsUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "https:// 로 시작하는 주소를 넣어 주세요" } satisfies SettingsResponse, { status: 400 });
  try {
    return Response.json({ ok: true, settings: await services().settings.setJiraSite(parsed.data.jiraSite) } satisfies SettingsResponse);
  } catch (error) {
    reportWarning("settings", error);
    return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies SettingsResponse, { status: 500 });
  }
}
