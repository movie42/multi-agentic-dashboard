interface HitLabelProps {
  /** A fuzzy match: the path and the indices of its matched characters. */
  hit: { path: string; indices: readonly number[] };
}

export function HitLabel({ hit }: HitLabelProps) {
  const nameStart = hit.path.lastIndexOf("/") + 1;
  const marked = new Set(hit.indices);
  const piece = (from: number, to: number) =>
    Array.from(hit.path.slice(from, to), (char, offset) =>
      marked.has(from + offset) ? (
        <b key={from + offset} className="font-bold text-fg">
          {char}
        </b>
      ) : (
        char
      ),
    );
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <span className="shrink-0">{piece(nameStart, hit.path.length)}</span>
      {nameStart > 0 && <span className="truncate text-[12px] text-muted">{piece(0, nameStart - 1)}</span>}
    </span>
  );
}
