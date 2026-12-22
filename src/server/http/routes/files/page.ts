import { reportWarning, services } from "@/server/container";
import { FILE_ERROR_TEXT } from "./errors";

/** The path is part of the address, unlike the other file routes, so the page's relative links and styles resolve. */
export async function GET(_request: Request, params: Record<string, string>) {
  const requested = "/" + params.path;
  try {
    const result = await services().files.page(requested);
    if (!result.ok) return new Response(FILE_ERROR_TEXT[result.status], { status: result.status });
    return new Response(result.body, {
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": "no-store",
        // Without allow-same-origin the page's scripts run on an origin of their own and cannot call this app's API.
        "Content-Security-Policy": "sandbox allow-scripts allow-popups allow-forms allow-modals",
      },
    });
  } catch (error) {
    reportWarning("files/page", error, { requested });
    return new Response("unreadable file", { status: 500 });
  }
}
