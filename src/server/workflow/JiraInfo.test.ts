import { describe, expect, it, vi } from "vitest";
import { issueKeyOfBranch, JiraInfo, parentOfIssueView, siteOfAuthStatus, statusOfIssueView } from "./JiraInfo";

describe("JiraInfo helpers", () => {
  it("takes the issue key from a branch name", () => {
    expect(issueKeyOfBranch("feat/COMP-628")).toBe("COMP-628");
    expect(issueKeyOfBranch("agent-control/git-graph")).toBeNull();
    expect(issueKeyOfBranch(null)).toBeNull();
  });

  it("reads the site from acli auth status", () => {
    expect(siteOfAuthStatus("✓ Authenticated\n  Site: paycrux.atlassian.net\n  Email: a@b")).toBe("https://paycrux.atlassian.net");
    expect(siteOfAuthStatus("not logged in")).toBeNull();
  });

  it("reads the status name from acli workitem view", () => {
    expect(statusOfIssueView(JSON.stringify({ key: "COMP-1", fields: { status: { name: "작업 중" } } }))).toBe("작업 중");
  });

  it("reads a story parent from acli workitem view and skips an epic or a missing parent", () => {
    const view = (hierarchyLevel: number) =>
      JSON.stringify({ fields: { parent: { key: "COMP-603", fields: { summary: "로그인 · 세션", issuetype: { hierarchyLevel } } } } });
    expect(parentOfIssueView(view(0))).toEqual({ key: "COMP-603", summary: "로그인 · 세션" });
    expect(parentOfIssueView(view(1))).toBeNull();
    expect(parentOfIssueView(JSON.stringify({ fields: {} }))).toBeNull();
  });
});

describe("JiraInfo.getIssue", () => {
  const SITE = "https://abc.atlassian.net";

  it("returns loading first, then the live status with a browse link on the site it is given", async () => {
    const execFile = vi.fn(async () => ({ stdout: JSON.stringify({ fields: { status: { name: "작업 중" } } }), stderr: "" }));
    const jira = new JiraInfo({ execFile, warn: vi.fn() });
    expect(jira.getIssue("feat/ABC-628", SITE)).toEqual({ kind: "loading", key: "ABC-628", url: "https://abc.atlassian.net/browse/ABC-628" });
    await vi.waitFor(() =>
      expect(jira.getIssue("feat/ABC-628", SITE)).toEqual({
        kind: "found",
        key: "ABC-628",
        url: "https://abc.atlassian.net/browse/ABC-628",
        status: "작업 중",
      }),
    );
  });

  it("has no link without a site, and never takes the site from the acli login", async () => {
    const execFile = vi.fn(async (_file: string, args: string[]) =>
      args[1] === "auth" ? { stdout: "  Site: other.atlassian.net\n", stderr: "" } : { stdout: JSON.stringify({ fields: { status: { name: "작업 중" } } }), stderr: "" },
    );
    const jira = new JiraInfo({ execFile, warn: vi.fn() });
    await vi.waitFor(() => expect(jira.getIssue("feat/ABC-1", null)).toEqual({ kind: "found", key: "ABC-1", url: null, status: "작업 중" }));
    expect(execFile.mock.calls.some(([, args]) => args[1] === "auth")).toBe(false);
  });

  it("keeps the cached status until a refresh is requested, then refetches it", async () => {
    let status = "작업 중";
    const execFile = vi.fn(async () => ({ stdout: JSON.stringify({ fields: { status: { name: status } } }), stderr: "" }));
    const jira = new JiraInfo({ execFile, warn: vi.fn() });
    jira.getIssue("feat/ABC-1", SITE);
    await vi.waitFor(() => expect(jira.getIssue("feat/ABC-1", SITE)).toMatchObject({ status: "작업 중" }));
    status = "[DEV] 개발 완료";
    expect(jira.getIssue("feat/ABC-1", SITE)).toMatchObject({ status: "작업 중" });
    jira.requestRefresh();
    expect(jira.getIssue("feat/ABC-1", SITE)).toMatchObject({ status: "작업 중" });
    await vi.waitFor(() => expect(jira.getIssue("feat/ABC-1", SITE)).toMatchObject({ status: "[DEV] 개발 완료" }));
  });

  it("skips branches without an issue key", () => {
    const execFile = vi.fn();
    expect(new JiraInfo({ execFile, warn: vi.fn() }).getIssue("main", SITE)).toEqual({ kind: "not-applicable" });
    expect(execFile).not.toHaveBeenCalled();
  });
});
