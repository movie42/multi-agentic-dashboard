import type { ReactElement } from "react";

export type ResolvedPage = { kind: "redirect"; to: string } | { kind: "page"; title: string; load: () => Promise<ReactElement> };

const APP_TITLE = "Agent Control";

function page(title: string | null, load: () => Promise<ReactElement>): ResolvedPage {
  return { kind: "page", title: title ? `${title} · ${APP_TITLE}` : APP_TITLE, load };
}

/** Every window opens one address, so the address alone picks the page; there is no in-app navigation to route. */
export function resolvePage(url: URL): ResolvedPage {
  const params = url.searchParams;
  switch (url.pathname.replace(/\/+$/, "")) {
    case "/diff": {
      // A plain '변경 읽기' link now opens the explorer window's 변경 side; a link pinned to commits or a task keeps this page.
      const path = params.get("path");
      if (path && !params.get("base") && !params.get("head") && !params.get("task")) {
        return { kind: "redirect", to: `/files?${new URLSearchParams({ path, view: "changes", range: "branch" }).toString()}` };
      }
      return page("변경 읽기", async () => {
        const { DiffContent } = await import("@/client/views/diff");
        return (
          <div className="mx-auto max-w-[1600px] px-5 pt-10 pb-36 md:px-12">
            <DiffContent searchParams={params} />
          </div>
        );
      });
    }
    case "/doc":
      return page("문서", async () => {
        const { DocContent } = await import("@/client/views/doc");
        return <DocContent searchParams={params} />;
      });
    case "/files":
      return page("파일", async () => {
        const { FilesContent } = await import("@/client/views/files");
        return <FilesContent searchParams={params} />;
      });
    case "/graph":
      return page("깃 그래프", async () => {
        const { GraphContent } = await import("@/client/views/graph");
        return (
          <div className="mx-auto max-w-[1600px] px-5 pt-8 md:px-10">
            <GraphContent searchParams={params} />
          </div>
        );
      });
    case "/runner":
      return page("세션 러너", async () => {
        const { RunnerView } = await import("@/client/views/runner");
        return (
          <div className="mx-auto max-w-[1600px] px-5 pt-8 md:px-10">
            <RunnerView />
          </div>
        );
      });
    case "/session":
      return page("세션", async () => {
        const { SessionWindow } = await import("@/client/views/session");
        return <SessionWindow agentIds={params.getAll("id")} />;
      });
    case "/settings":
      return page("설정", async () => {
        const { SettingsWindow } = await import("@/client/views/settings");
        return <SettingsWindow />;
      });
    default:
      return page(null, async () => {
        const { Dashboard } = await import("@/client/views/dashboard");
        return <Dashboard />;
      });
  }
}
