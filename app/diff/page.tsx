import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DiffContent } from "@/client/views/diff";

export const metadata: Metadata = { title: "변경 읽기 · Agent Control" };

export default function DiffPage({ searchParams }: PageProps<"/diff">) {
  return (
    <div className="mx-auto max-w-[1600px] px-5 pt-10 pb-36 md:px-12">
      <Suspense fallback={<p className="text-[14px] text-muted">불러오는 중…</p>}>
        <DiffOrExplorer searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** A plain '변경 읽기' link now opens the explorer window's 변경 side; a link pinned to commits or a task keeps this page. */
async function DiffOrExplorer({ searchParams }: Pick<PageProps<"/diff">, "searchParams">) {
  const params = await searchParams;
  const path = typeof params.path === "string" ? params.path : null;
  if (path && !params.base && !params.head && !params.task) {
    redirect(`/files?${new URLSearchParams({ path, view: "changes", range: "branch" }).toString()}`);
  }
  return <DiffContent searchParams={Promise.resolve(params)} />;
}
