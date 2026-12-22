import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorTab } from "./EditorTab";

const FILE = "/repo/out/report.html";
const SOURCE = "<h1>Report</h1>\n";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.startsWith("/api/files/stat")) return Response.json({ ok: true, stat: { path: FILE, mtimeMs: 3 } });
      if (url.startsWith("/api/files/read")) {
        return Response.json({ ok: true, path: FILE, size: SOURCE.length, mtimeMs: 3, content: { kind: "text", source: SOURCE, lines: [], language: "html" } });
      }
      return new Promise<Response>(() => undefined);
    }),
  );
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
});

afterEach(() => vi.unstubAllGlobals());

function renderTab(line: number | null) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <EditorTab tabId="t1" file={FILE} root="/repo" active line={line} onSelectLines={() => undefined} />
    </QueryClientProvider>,
  );
}

describe("EditorTab with an HTML file", () => {
  it("shows the rendered page", async () => {
    const { container } = renderTab(null);
    await waitFor(() => expect(container.querySelector("iframe, .cm-content")).not.toBeNull());
    expect(container.querySelector("iframe")?.getAttribute("src")).toBe("/api/files/page/repo/out/report.html?v=3");
  });

  it("shows the code when a search hit asks for a line", async () => {
    const { container } = renderTab(1);
    await waitFor(() => expect(container.querySelector(".cm-content")?.textContent).toContain("<h1>Report</h1>"));
    expect(container.querySelector("iframe")).toBeNull();
  });
});
