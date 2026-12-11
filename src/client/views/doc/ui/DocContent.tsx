import { isViewableDoc } from "@/client/features/view-doc";
import { DocWindow } from "./DocWindow";
import { FileWindow } from "./FileWindow";

interface DocContentProps {
  searchParams: URLSearchParams;
}

export function DocContent({ searchParams }: DocContentProps) {
  const fileTarget = searchParams.get("file");
  if (fileTarget?.startsWith("/")) return <FileWindow file={fileTarget} />;
  const target = searchParams.get("path");
  if (!target || !isViewableDoc(target)) {
    return (
      <p className="px-5 py-10 text-[14px] text-muted">
        주소의 <code>path</code>가 <code>docs/</code> 아래 HTML 문서가 아니에요. 보드에서 &apos;문서 열기&apos;로 열어 주세요.
      </p>
    );
  }
  return <DocWindow target={target} />;
}
