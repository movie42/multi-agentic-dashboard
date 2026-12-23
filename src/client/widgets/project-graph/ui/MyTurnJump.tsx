interface MyTurnJumpProps {
  count: number;
  onJump: () => void;
}

export function MyTurnJump({ count, onJump }: MyTurnJumpProps) {
  return (
    <button
      type="button"
      disabled={count === 0}
      onClick={onJump}
      title={count === 0 ? "대답을 기다리는 세션이 없어요" : "대답을 기다리는 세션으로 최근에 끝난 것부터 이동해요 (G)"}
      className="rounded-full bg-bg px-3 py-1.5 text-[12px] leading-none font-semibold text-fg shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint disabled:cursor-default disabled:text-muted disabled:opacity-60 disabled:hover:bg-bg"
    >
      최근 순서대로 이동하기 {count}
    </button>
  );
}
