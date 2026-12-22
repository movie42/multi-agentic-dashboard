import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { postAction } from "@/client/shared/api/actions";
import { FileView } from "./FileView";

vi.mock("@/client/shared/api/actions", () => ({ postAction: vi.fn(async () => undefined) }));

const FILE = "/tmp/fold-p2.png";

describe("FileView", () => {
  afterEach(() => vi.clearAllMocks());

  it("reveals the file in its folder", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Promise<Response>(() => undefined)));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FileView file={FILE} active root={null} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "폴더 열기" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith({ type: "reveal-in-finder", target: FILE }));
    vi.unstubAllGlobals();
  });

  it("edits a text file in place and saves it with ⌘S", async () => {
    const file = "/repo/src/a.ts";
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/files/stat")) return Response.json({ ok: true, stat: { path: file, mtimeMs: 1 } });
      if (url.startsWith("/api/files/read")) {
        return Response.json({ ok: true, path: file, size: 6, mtimeMs: 1, content: { kind: "text", source: "const a = 1;\n", lines: [], language: "ts" } });
      }
      if (url === "/api/files/write") return Response.json({ ok: true, mtimeMs: 2, body: init?.body });
      return new Promise<Response>(() => undefined);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <FileView file={file} active root="/repo" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelector(".cm-content")?.textContent).toContain("const a = 1;"));
    const content = container.querySelector<HTMLElement>(".cm-content");
    if (!content) throw new Error("editor missing");
    const view = EditorView.findFromDOM(content);
    if (!view) throw new Error("view missing");
    view.dispatch({ changes: { from: 0, insert: "// edited\n" } });
    await waitFor(() => expect(screen.getByText("저장 안 함")).toBeTruthy());
    fireEvent.keyDown(content, { key: "s", code: "KeyS", ctrlKey: true });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/files/write",
        expect.objectContaining({ body: JSON.stringify({ path: file, content: "// edited\nconst a = 1;\n", mtimeMs: 1 }) }),
      ),
    );
    vi.unstubAllGlobals();
  });

  it("shows an SVG as code with the picture beside it", async () => {
    const file = "/repo/icon.svg";
    const source = '<svg xmlns="http://www.w3.org/2000/svg"/>\n';
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/files/stat")) return Response.json({ ok: true, stat: { path: file, mtimeMs: 3 } });
        if (url.startsWith("/api/files/read")) {
          return Response.json({ ok: true, path: file, size: source.length, mtimeMs: 3, content: { kind: "text", source, lines: [], language: "svg" } });
        }
        return new Promise<Response>(() => undefined);
      }),
    );
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <FileView file={file} active root="/repo" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelector(".cm-content")?.textContent).toContain("<svg"));
    expect(screen.getByAltText(file).getAttribute("src")).toBe("/api/files/raw?path=%2Frepo%2Ficon.svg&v=3");
    vi.unstubAllGlobals();
  });

  it("shows an HTML file as the rendered page, and its code only after 편집", async () => {
    const file = "/repo/out/report.html";
    const source = "<h1>Report</h1>\n";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/files/stat")) return Response.json({ ok: true, stat: { path: file, mtimeMs: 3 } });
        if (url.startsWith("/api/files/read")) {
          return Response.json({ ok: true, path: file, size: source.length, mtimeMs: 3, content: { kind: "text", source, lines: [], language: "html" } });
        }
        return new Promise<Response>(() => undefined);
      }),
    );
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <FileView file={file} active root="/repo" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelector("iframe, .cm-content")).not.toBeNull());
    expect(container.querySelector("iframe")?.getAttribute("src")).toBe("/api/files/page/repo/out/report.html?v=3");
    expect(container.querySelector(".cm-content")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "편집" }));
    await waitFor(() => expect(container.querySelector(".cm-content")?.textContent).toContain("<h1>Report</h1>"));
    vi.unstubAllGlobals();
  });
});
