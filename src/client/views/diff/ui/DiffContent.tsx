import { IntentDiffView } from "@/client/widgets/intent-diff";

interface DiffContentProps {
  searchParams: URLSearchParams;
}

export function DiffContent({ searchParams }: DiffContentProps) {
  const worktreePath = searchParams.get("path");
  if (!worktreePath) {
    return (
      <p className="text-[14px] text-muted">
        주소에 <code>path</code>(워크트리 경로)가 없어요. 보드의 워크트리 패널에서 &apos;변경 읽기&apos;로 열어 주세요.
      </p>
    );
  }
  return (
    <IntentDiffView query={{ worktreePath, base: searchParams.get("base") || null, head: searchParams.get("head") || null, task: searchParams.get("task") || null }} />
  );
}
