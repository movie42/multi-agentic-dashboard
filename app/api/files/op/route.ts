import { fileOperationSchema } from "@/common/files/schema";
import type { FileOperationResponse } from "@/common/files/types";
import { reportWarning, services } from "@/server/container";
import { WRITE_ERROR_TEXT } from "../errors";

export async function POST(request: Request) {
  const parsed = fileOperationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "파일 작업 요청 형식이 맞지 않아요" } satisfies FileOperationResponse, { status: 400 });
  const operation = parsed.data;
  const writer = services().fileWriter;
  try {
    const result =
      operation.op === "create-file"
        ? await writer.createFile(operation.path)
        : operation.op === "create-dir"
          ? await writer.createDir(operation.path)
          : operation.op === "rename"
            ? await writer.rename(operation.from, operation.to)
            : await writer.remove(operation.path);
    if (result.ok) return Response.json({ ok: true } satisfies FileOperationResponse);
    return Response.json({ ok: false, error: WRITE_ERROR_TEXT[result.status] } satisfies FileOperationResponse, { status: result.status });
  } catch (error) {
    reportWarning("files/op", error, { op: operation.op });
    return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies FileOperationResponse, { status: 500 });
  }
}
