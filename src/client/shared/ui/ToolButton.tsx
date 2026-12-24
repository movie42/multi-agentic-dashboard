interface ToolButtonProps {
  /** Shown in the tooltip, and read out as the button's name. */
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  /** For a choice among several: whether it is the one now. */
  pressed?: boolean;
  disabled?: boolean;
}

/** A group of icon tools on a canvas item; a press on it does not reach the canvas. */
export function Toolbar({ children }: { children: React.ReactNode }) {
  return (
    <div data-sketch-ui onPointerDown={(event) => event.stopPropagation()} className="flex shrink-0 items-center gap-0.5 self-center rounded-full border border-hair bg-tint p-1">
      {children}
    </div>
  );
}

/** An icon that says what it does while the pointer or the keyboard is on it. */
export function ToolButton({ label, icon, onClick, pressed, disabled }: ToolButtonProps) {
  return (
    <span className="group/tool relative flex">
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={`grid size-8 place-items-center rounded-full hover:bg-tint-2 disabled:opacity-40 ${pressed ? "text-focus" : "text-fg"}`}
      >
        {icon}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 rounded-[6px] bg-fg px-2 py-1 text-[12px] font-semibold whitespace-nowrap text-bg opacity-0 transition-opacity group-hover/tool:opacity-100 group-has-focus-visible/tool:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
