export interface FoldControl {
  /** The hinge angle the simulator reported; undefined while it has reported none. */
  angle: () => Promise<number | undefined>;
  fold: (degrees: number) => Promise<void>;
  wait: (ms: number) => Promise<unknown>;
}

const ANGLE_TRIES = 12;
const ANGLE_POLL_MS = 250;
const FOLD_SETTLE_MS = 500;

/**
 * An iPhone Duo that was not folded or opened since it booted accepts touches and drops them. A hinge change that
 * stays on the cover screen ends that; sending the angle it already has does not.
 */
export async function wakeFold({ angle, fold, wait }: FoldControl): Promise<void> {
  const known = async (tries: number): Promise<boolean> => {
    if ((await angle()) !== undefined) return true;
    if (tries <= 1) return false;
    await wait(ANGLE_POLL_MS);
    return known(tries - 1);
  };
  if (await known(ANGLE_TRIES)) return;
  await fold(30);
  await wait(FOLD_SETTLE_MS);
  await fold(0);
  await wait(FOLD_SETTLE_MS);
}
