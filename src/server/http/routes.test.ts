import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  requestRefresh: vi.fn(),
  docsRead: vi.fn(),
  filesPage: vi.fn(),
  readHeadBytes: vi.fn(),
}));

vi.mock("@/server/container", () => ({
  reportWarning: vi.fn(),
  services: () => ({
    appStatus: { runningBuild: async () => ({ commit: "abc123" }) },
    sessionIndex: { warm: () => undefined },
    todoLaunches: { observe: async () => undefined },
    todoLinker: { observe: async () => undefined },
    workflow: { jira: { requestRefresh: fake.requestRefresh } },
    docs: { read: fake.docsRead },
    files: { page: fake.filesPage },
    board: { load: async () => ({ projects: [] }), worktreePaths: async () => ["/repo"] },
    gitGraph: { readHeadBytes: fake.readHeadBytes },
  }),
}));

const { createApp } = await import("./app");
const { routes } = await import("./routes");

const BEFORE = [
  "POST /api/actions",
  "GET /api/activity",
  "GET /api/app-status",
  "POST /api/app-status",
  "POST /api/attachments",
  "GET /api/attachments/raw",
  "GET /api/board",
  "GET /api/branch-status",
  "GET /api/chat",
  "GET /api/conversation",
  "GET /api/dev-ports",
  "GET /api/doc/:path{.+}",
  "GET /api/files/grep",
  "GET /api/files/list",
  "POST /api/files/op",
  "GET /api/files/page/:path{.+}",
  "GET /api/files/raw",
  "GET /api/files/read",
  "GET /api/files/search",
  "GET /api/files/stat",
  "POST /api/files/write",
  "POST /api/flow-answers",
  "POST /api/folder-picker",
  "GET /api/git-graph/commit/diff",
  "GET /api/git-graph/commit",
  "GET /api/git-graph",
  "POST /api/git-graph/stage",
  "POST /api/git-graph/switch",
  "POST /api/git-graph/sync",
  "GET /api/git-graph/working/base",
  "GET /api/git-graph/working/base/raw",
  "GET /api/git-graph/working/diff",
  "GET /api/git-graph/working",
  "GET /api/health",
  "POST /api/hooks/permission",
  "GET /api/intent-diff/ask",
  "POST /api/intent-diff/ask",
  "POST /api/intent-diff/highlight",
  "GET /api/intent-diff",
  "GET /api/intent-diff/symbol",
  "GET /api/project-commands",
  "POST /api/project-commands",
  "GET /api/project-overlaps",
  "GET /api/sessions",
  "GET /api/settings",
  "PUT /api/settings",
  "POST /api/canvas-agents",
  "POST /api/canvas-agents/handoff",
  "GET /api/roles",
  "PUT /api/roles",
  "GET /api/secrets",
  "PUT /api/secrets",
  "DELETE /api/secrets",
  "GET /api/simulators",
  "GET /api/simulators/:id/stream",
  "GET /api/simulators/:id/shape",
  "GET /api/simulators/:id/bezel",
  "GET /api/simulators/:id/body",
  "POST /api/simulators/:id/touch",
  "POST /api/simulators/:id/boot",
  "POST /api/simulators/:id/shutdown",
  "POST /api/simulators/:id/fold",
  "POST /api/simulators/:id/repair",
  "POST /api/simulators/:id/press",
  "POST /api/simulators/:id/scroll",
  "POST /api/simulators/:id/turn",
  "POST /api/simulators/:id/recording",
  "POST /api/simulators/:id/recording/stop",
  "POST /api/simulators/recordings/scenes",
  "POST /api/simulators/device-hub",
  "GET /api/simulators/:id/agent",
  "POST /api/simulators/:id/agent",
  "GET /api/simulators/:id/agent/tools",
  "POST /api/simulators/:id/agent/tools",
  "POST /api/simulators/:id/capture",
  "GET /api/sketches",
  "PUT /api/sketches",
  "POST /api/template-draft",
  "POST /api/todos/agent",
  "GET /api/todos/jira",
  "POST /api/todos/jira",
  "GET /api/todos",
  "POST /api/todos",
  "GET /api/tokens",
  "GET /api/usage",
  "POST /api/worktree-wizard",
];

const LOCAL_HOST = { host: "127.0.0.1:3100" };
const app = createApp(routes);

beforeEach(() => {
  fake.requestRefresh.mockClear();
  fake.docsRead.mockReset();
  fake.readHeadBytes.mockReset();
});

describe("routes", () => {
  it("registers every method and path the Next app served", () => {
    const registered = routes.map((route) => `${route.method} ${route.path}`).sort();
    expect(registered).toEqual([...BEFORE].sort());
  });

  it("answers GET /api/files/read without a path with 400", async () => {
    const response = await app.request("http://127.0.0.1:3100/api/files/read", { headers: LOCAL_HOST });
    expect(response.status).toBe(400);
  });

  it("reads a multi-segment /api/doc path as one document path", async () => {
    fake.docsRead.mockResolvedValue({ ok: true, body: "# doc", contentType: "text/markdown" });
    const response = await app.request("http://127.0.0.1:3100/api/doc/Users/me/notes/a.md", { headers: LOCAL_HOST });
    expect(response.status).toBe(200);
    expect(fake.docsRead).toHaveBeenCalledWith("/Users/me/notes/a.md");
  });

  it("sandboxes an HTML file so its scripts cannot act as the dashboard", async () => {
    fake.filesPage.mockResolvedValue({ ok: true, body: "<h1>Report</h1>", contentType: "text/html; charset=utf-8" });
    const response = await app.request("http://127.0.0.1:3100/api/files/page/Users/me/out/report.html", { headers: LOCAL_HOST });
    expect(response.status).toBe(200);
    expect(fake.filesPage).toHaveBeenCalledWith("/Users/me/out/report.html");
    const policy = response.headers.get("content-security-policy");
    expect(policy).toMatch(/^sandbox /);
    expect(policy).not.toContain("allow-same-origin");
  });

  it("answers GET /api/health with 200", async () => {
    const response = await app.request("http://127.0.0.1:3100/api/health", { headers: LOCAL_HOST });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ app: "sia", commit: "abc123" });
  });

  it("asks for a Jira status refresh on GET /api/board", async () => {
    const response = await app.request("http://127.0.0.1:3100/api/board", { headers: LOCAL_HOST });
    expect(response.status).toBe(200);
    expect(fake.requestRefresh).toHaveBeenCalledTimes(1);
  });

  it("serves an image as HEAD has it, and 404 when HEAD does not have it", async () => {
    fake.readHeadBytes.mockResolvedValueOnce(Buffer.from([137, 80, 78, 71]));
    const found = await app.request("http://127.0.0.1:3100/api/git-graph/working/base/raw?path=/repo&file=shots/a.png", { headers: LOCAL_HOST });
    expect(found.status).toBe(200);
    expect(found.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await found.arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71]));
    expect(fake.readHeadBytes).toHaveBeenCalledWith("/repo", "shots/a.png");

    fake.readHeadBytes.mockResolvedValueOnce(null);
    const missing = await app.request("http://127.0.0.1:3100/api/git-graph/working/base/raw?path=/repo&file=new.png", { headers: LOCAL_HOST });
    expect(missing.status).toBe(404);
  });

  it("refuses a HEAD file that is not an image, or a worktree the app does not know", async () => {
    const text = await app.request("http://127.0.0.1:3100/api/git-graph/working/base/raw?path=/repo&file=a.ts", { headers: LOCAL_HOST });
    expect(text.status).toBe(400);
    const unknown = await app.request("http://127.0.0.1:3100/api/git-graph/working/base/raw?path=/elsewhere&file=a.png", { headers: LOCAL_HOST });
    expect(unknown.status).toBe(403);
    expect(fake.readHeadBytes).not.toHaveBeenCalled();
  });
});
