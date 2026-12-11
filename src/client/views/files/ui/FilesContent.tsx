import { FilesWindow } from "./FilesWindow";

interface FilesContentProps {
  searchParams: URLSearchParams;
}

export function FilesContent({ searchParams }: FilesContentProps) {
  const worktreePath = searchParams.get("path");
  if (!worktreePath) {
    return (
      <p className="p-8 text-[14px] text-muted">
        주소에 <code>path</code>(워크트리 경로)가 없어요. 보드의 워크트리 머리글에서 파일 아이콘으로 열어 주세요.
      </p>
    );
  }
  return (
    <FilesWindow
      key={worktreePath}
      worktreePath={worktreePath}
      view={searchParams.get("view") === "changes" ? "changes" : "files"}
      range={searchParams.get("range") === "branch" ? "branch" : "working"}
    />
  );
}
