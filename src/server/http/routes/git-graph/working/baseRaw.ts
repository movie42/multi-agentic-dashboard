import { imageTypeOf } from "@/common/files/imageTypes";
import { reportWarning, services } from "@/server/container";
import { imageResponse } from "../../files/raw";

/** An image as HEAD has it — the left side of an image diff. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const worktreePath = params.get("path");
  const file = params.get("file");
  if (!worktreePath?.startsWith("/") || !file) return new Response("path(워크트리 절대 경로)와 file이 필요해요", { status: 400 });
  const contentType = imageTypeOf(file);
  if (!contentType) return new Response("이미지 파일이 아니에요", { status: 400 });
  const known = await services().board.worktreePaths({ fresh: true });
  if (!known.includes(worktreePath)) return new Response("앱이 아는 워크트리가 아니에요", { status: 403 });
  try {
    const bytes = await services().gitGraph.readHeadBytes(worktreePath, file);
    if (!bytes) return new Response("HEAD에 없는 파일이에요", { status: 404 });
    return imageResponse(new Uint8Array(bytes), contentType);
  } catch (error) {
    reportWarning("git-graph/working/base/raw", error, { worktreePath, file });
    return new Response("unreadable file", { status: 500 });
  }
}
