import { create } from "zustand";

interface PaletteState {
  open: boolean;
}

const usePaletteState = create<PaletteState>(() => ({ open: false }));

export function usePaletteOpen(): boolean {
  return usePaletteState((state) => state.open);
}

export function openPalette(): void {
  usePaletteState.setState({ open: true });
}

export function closePalette(): void {
  usePaletteState.setState({ open: false });
}
