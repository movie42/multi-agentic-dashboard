import { reportWarning, services } from "@/server/container";
import { FILE_ERROR_TEXT } from "./errors";

export async function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("path");
  if (!requested) return new Response("path가 없어요", { status: 400 });
  try {
    const result = await services().files.raw(requested);
    if (!result.ok) return new Response(FILE_ERROR_TEXT[result.status], { status: result.status });
    return imageResponse(result.body, result.contentType);
  } catch (error) {
    reportWarning("files/raw", error, { requested });
    return new Response("unreadable file", { status: 500 });
  }
}

export function imageResponse(body: Uint8Array<ArrayBuffer>, contentType: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
      // An SVG opened directly must not run its scripts on this origin.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
