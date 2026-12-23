interface FinishedJumpProps {
  count: number;
  onJump: () => void;
}

export function FinishedJump({ count, onJump }: FinishedJumpProps) {
  return (
    <button
      type="button"
      disabled={count === 0}
      onClick={onJump}
      title={count === 0 ? "일을 끝낸 세션이 없어요" : `최근에 끝난 세션부터 차례로 이동해요 · ${count}개 (G)`}
      className="rounded-full bg-bg px-3 py-1.5 text-[12px] leading-none font-semibold text-fg shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint disabled:cursor-default disabled:text-muted disabled:opacity-60 disabled:hover:bg-bg"
    >
      최근 순서대로 이동하기
    </button>
  );
}
