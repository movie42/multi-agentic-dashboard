import { rolesPutSchema, type RolesResponse } from "@/common/canvas/api";
import { services } from "@/server/container";

const failure = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[roles]", message);
  return Response.json({ ok: false, error: message } satisfies RolesResponse, { status: 500 });
};

export async function GET() {
  try {
    return Response.json({ ok: true, roles: await services().roles.read() } satisfies RolesResponse);
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request) {
  const parsed = rolesPutSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "invalid roles" } satisfies RolesResponse, { status: 400 });
  try {
    await services().roles.write(parsed.data.roles);
    return Response.json({ ok: true, roles: parsed.data.roles } satisfies RolesResponse);
  } catch (error) {
    return failure(error);
  }
}
