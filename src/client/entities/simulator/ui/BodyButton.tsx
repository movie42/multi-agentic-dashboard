/** The body's buttons by the names Xcode gives them. */
const BODY_BUTTONS: Readonly<Record<string, string>> = { "Volume Up": "볼륨 올리기", "Volume Down": "볼륨 내리기", "Sleep/Wake": "잠금" };

interface BodyButtonProps {
  name: string;
  style: React.CSSProperties;
  disabled: boolean;
  onPress: () => void;
  /** For a body that has no picture of its buttons. */
  drawn?: boolean;
}

export function BodyButton({ name, style, disabled, onPress, drawn = false }: BodyButtonProps) {
  if (disabled) return null;
  const label = BODY_BUTTONS[name] ?? name;
  return (
    <button
      type="button"
      data-sketch-ui
      aria-label={label}
      title={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onPress}
      className={`pointer-events-auto absolute rounded-[4px] ${drawn ? "bg-device-edge hover:bg-focus" : "hover:bg-focus/40"} active:bg-focus`}
      style={style}
    />
  );
}
