import { secretDeleteSchema, secretPutSchema, type SecretsResponse } from "@/common/canvas/api";
import { secretKeySchema } from "@/common/sketch/schema";
import { services } from "@/server/container";

const failure = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[secrets]", message);
  return Response.json({ ok: false, error: message } satisfies SecretsResponse, { status: 500 });
};

/** `?item=<note id>&keys=A,B`: which of those keys already hold a value. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const item = url.searchParams.get("item");
  const keys = (url.searchParams.get("keys") ?? "").split(",").filter((key) => secretKeySchema.safeParse(key).success);
  if (!item) return Response.json({ ok: false, error: "item is required" } satisfies SecretsResponse, { status: 400 });
  try {
    const { keychain } = services();
    return Response.json({ ok: true, saved: keys.filter((key) => keychain.get({ item, key }) !== null) } satisfies SecretsResponse);
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request) {
  const parsed = secretPutSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "invalid secret" } satisfies SecretsResponse, { status: 400 });
  try {
    const { item, key, value } = parsed.data;
    services().keychain.set({ item, key }, value);
    return Response.json({ ok: true, saved: [key] } satisfies SecretsResponse);
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  const parsed = secretDeleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "invalid secret" } satisfies SecretsResponse, { status: 400 });
  try {
    services().keychain.remove(parsed.data);
    return Response.json({ ok: true, saved: [] } satisfies SecretsResponse);
  } catch (error) {
    return failure(error);
  }
}
