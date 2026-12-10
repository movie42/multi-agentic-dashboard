import { fileSaveSchema } from "@/common/files/schema";
import type { FileSaveResponse } from "@/common/files/types";
import { reportWarning, services } from "@/server/container";
import { WRITE_ERROR_TEXT } from "../errors";

export async function POST(request: Request) {
  const parsed = fileSaveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "저장 요청 형식이 맞지 않아요" } satisfies FileSaveResponse, { status: 400 });
  const { path, content, mtimeMs } = parsed.data;
  try {
    const result = await services().fileWriter.save(path, content, mtimeMs);
    if (result.ok) return Response.json(result satisfies FileSaveResponse);
    const body: FileSaveResponse = { ok: false, error: WRITE_ERROR_TEXT[result.status], conflict: result.status === 409, mtimeMs: result.mtimeMs };
    return Response.json(body, { status: result.status });
  } catch (error) {
    reportWarning("files/write", error, { path });
    return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies FileSaveResponse, { status: 500 });
  }
}
