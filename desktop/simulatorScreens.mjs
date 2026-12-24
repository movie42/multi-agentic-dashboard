const RETRY_MS = 500;

/**
 * Paints simulators' own surfaces into windows, with no encoding in between.
 * `native` reads the surfaces; `paint(target, udid, surface)` settles once the window drew it.
 */
export class SimulatorScreens {
  #native;
  #paint;
  /** udid → { retry, watchers: target → { size, busy, waiting, last } } */
  #shown = new Map();

  constructor({ native, paint }) {
    this.#native = native;
    this.#paint = paint;
  }

  /** Shows the panel of this size; called again with another size after a fold. */
  watch(target, udid, size) {
    const shown = this.#shown.get(udid) ?? this.#open(udid);
    const watcher = shown.watchers.get(target);
    // A canvas opened anew is empty, so it needs even a picture that was painted before.
    if (watcher) Object.assign(watcher, { size, last: null });
    else shown.watchers.set(target, { size, busy: false, waiting: false, last: null });
    void this.#push(udid, target);
  }

  unwatch(target, udid) {
    const shown = this.#shown.get(udid);
    if (!shown?.watchers.delete(target) || shown.watchers.size > 0) return;
    clearTimeout(shown.retry);
    this.#shown.delete(udid);
    this.#native.stop(udid);
  }

  /** The window closed or left the page. */
  drop(target) {
    for (const udid of [...this.#shown.keys()]) this.unwatch(target, udid);
  }

  #open(udid) {
    const shown = { retry: null, watchers: new Map() };
    this.#shown.set(udid, shown);
    const pushAll = () => {
      for (const target of shown.watchers.keys()) void this.#push(udid, target);
    };
    // A simulator that is still starting has no display to listen to.
    const listen = () => {
      if (this.#native.start(udid, pushAll) > 0) pushAll();
      else shown.retry = setTimeout(listen, RETRY_MS);
    };
    listen();
    return shown;
  }

  async #push(udid, target) {
    const watcher = this.#shown.get(udid)?.watchers.get(target);
    if (!watcher) return;
    // The surface always holds the newest picture, so frames that came meanwhile need one more look only.
    watcher.waiting = true;
    if (watcher.busy) return;
    watcher.busy = true;
    try {
      while (watcher.waiting) {
        watcher.waiting = false;
        await this.#paintNewest(udid, target, watcher);
      }
    } catch (error) {
      console.warn("[simulator] paint failed", udid, error);
      // A still screen sends no other frame that would make up for this one.
      watcher.last = null;
      setTimeout(() => void this.#push(udid, target), RETRY_MS);
    } finally {
      watcher.busy = false;
    }
  }

  async #paintNewest(udid, target, watcher) {
    const surfaces = this.#native.surfaces(udid);
    const surface = surfaces.find(({ width, height }) => width === watcher.size.width && height === watcher.size.height);
    const picture = surface && `${surface.id}:${surface.seed}`;
    for (const other of surfaces) if (other !== surface) this.#native.release(other.handle);
    if (!surface) return;
    try {
      if (picture === watcher.last) return;
      watcher.last = picture;
      await this.#paint(target, udid, surface);
    } finally {
      this.#native.release(surface.handle);
    }
  }
}
