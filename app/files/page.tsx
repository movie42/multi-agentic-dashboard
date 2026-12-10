import type { Metadata } from "next";
import { Suspense } from "react";
import { FilesContent } from "@/client/views/files";

export const metadata: Metadata = { title: "파일 · Agent Control" };

export default function FilesPage({ searchParams }: PageProps<"/files">) {
  return (
    <Suspense fallback={<p className="p-8 text-[14px] text-muted">불러오는 중…</p>}>
      <FilesContent searchParams={searchParams} />
    </Suspense>
  );
}
