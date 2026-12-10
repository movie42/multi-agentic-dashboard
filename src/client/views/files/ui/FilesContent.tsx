import { FilesWindow } from "./FilesWindow";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) || null;
}

interface FilesContentProps {
  searchParams: SearchParams;
}

export async function FilesContent({ searchParams }: FilesContentProps) {
  const params = await searchParams;
  const worktreePath = first(params.path);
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
      view={first(params.view) === "changes" ? "changes" : "files"}
      range={first(params.range) === "branch" ? "branch" : "working"}
    />
  );
}
