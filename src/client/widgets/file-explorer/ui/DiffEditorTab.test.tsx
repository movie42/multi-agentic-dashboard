import { EditorView } from "@codemirror/view";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiffEditorTab } from "./DiffEditorTab";

const FILE = "/repo/src/a.ts";

describe("DiffEditorTab", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("edits the working side of the side-by-side diff and saves it with ⌘S", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/git-graph/working/base")) return Response.json({ ok: true, content: "const a = 0;\n" });
      if (url.startsWith("/api/files/stat")) return Response.json({ ok: true, stat: { path: FILE, mtimeMs: 1 } });
      if (url.startsWith("/api/files/read")) {
        return Response.json({ ok: true, path: FILE, size: 13, mtimeMs: 1, content: { kind: "text", source: "const a = 1;\n", lines: [], language: "ts" } });
      }
      if (url === "/api/files/write") return Response.json({ ok: true, mtimeMs: 2 });
      return new Promise<Response>(() => undefined);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <DiffEditorTab tabId="diff:/repo/src/a.ts" file={FILE} root="/repo" active onSelectLines={vi.fn()} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll(".cm-mergeView .cm-content")).toHaveLength(2));
    await waitFor(() => expect(container.querySelectorAll(".cm-content")[1]?.textContent).toContain("const a = 1;"));
    const [original, working] = container.querySelectorAll<HTMLElement>(".cm-content");
    if (!original || !working) throw new Error("editors missing");
    expect(original.getAttribute("contenteditable")).toBe("false");
    expect(working.getAttribute("contenteditable")).toBe("true");
    EditorView.findFromDOM(working)?.dispatch({ changes: { from: 0, insert: "// edited\n" } });
    fireEvent.keyDown(working, { key: "s", code: "KeyS", ctrlKey: true });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/files/write",
        expect.objectContaining({ body: JSON.stringify({ path: FILE, content: "// edited\nconst a = 1;\n", mtimeMs: 1 }) }),
      ),
    );
  });

  it("shows only the changed parts until the whole file is asked for", async () => {
    localStorage.clear();
    const head = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join("\n") + "\n";
    const working = head.replace("line 2\n", "line two\n");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/git-graph/working/base")) return Response.json({ ok: true, content: head });
        if (url.startsWith("/api/files/stat")) return Response.json({ ok: true, stat: { path: FILE, mtimeMs: 1 } });
        if (url.startsWith("/api/files/read")) {
          return Response.json({ ok: true, path: FILE, size: working.length, mtimeMs: 1, content: { kind: "text", source: working, lines: [], language: "ts" } });
        }
        return new Promise<Response>(() => undefined);
      }),
    );
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <DiffEditorTab tabId="diff:/repo/src/a.ts" file={FILE} root="/repo" active onSelectLines={vi.fn()} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll(".cm-content")[1]?.textContent).toContain("line two"));
    await waitFor(() => expect(container.querySelector(".cm-collapsedLines")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "전체 파일" }));
    await waitFor(() => expect(container.querySelector(".cm-collapsedLines")).toBeNull());
  });

  it("shows an image as HEAD has it beside the working one instead of a text diff", async () => {
    const image = "/repo/shots/a fail.png";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/files/stat")) return Response.json({ ok: true, stat: { path: image, mtimeMs: 7 } });
        if (url.startsWith("/api/files/read")) return Response.json({ ok: true, path: image, size: 4, mtimeMs: 7, content: { kind: "image" } });
        return new Promise<Response>(() => undefined);
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DiffEditorTab tabId="diff:/repo/shots/a fail.png" file={image} root="/repo" active onSelectLines={vi.fn()} />
      </QueryClientProvider>,
    );
    const head = await screen.findByAltText("HEAD shots/a fail.png");
    expect(head.getAttribute("src")).toBe("/api/git-graph/working/base/raw?path=%2Frepo&file=shots%2Fa+fail.png");
    const working = await screen.findByAltText("지금 워크트리 shots/a fail.png");
    expect(working.getAttribute("src")).toBe("/api/files/raw?path=%2Frepo%2Fshots%2Fa%20fail.png&v=7");
    expect(screen.queryByText("글자로 비교할 수 없는 파일이에요.")).toBeNull();
    fireEvent.error(head);
    expect(await screen.findByText("HEAD에 없는 새 파일이에요.")).not.toBeNull();
  });

  it("shows only the HEAD image for an image deleted from the working tree", async () => {
    const image = "/repo/logo.png";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/files/stat") || url.startsWith("/api/files/read")) return Response.json({ ok: false, error: "not found" }, { status: 404 });
        return new Promise<Response>(() => undefined);
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DiffEditorTab tabId="diff:/repo/logo.png" file={image} root="/repo" active onSelectLines={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByAltText("HEAD logo.png")).not.toBeNull();
    expect(await screen.findByText("지금 워크트리에서 지운 파일이에요.")).not.toBeNull();
    expect(screen.queryByAltText("지금 워크트리 logo.png")).toBeNull();
  });
});
