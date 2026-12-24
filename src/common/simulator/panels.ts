interface Panel {
  width: number;
  height: number;
}

/** The iPhone Duo's two panels in pixels, as built in. */
export const COVER_PANEL: Panel = { width: 1398, height: 2034 };
export const INNER_PANEL: Panel = { width: 2007, height: 2853 };

export const isInnerPanel = ({ width, height }: Panel) => width === INNER_PANEL.width && height === INNER_PANEL.height;
