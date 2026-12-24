export const AUTOSAVE_INTERVAL_MS = 10_000;
export const DRAFT_SAVE_DEBOUNCE_MS = 800;

export class DebouncedTask {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly delayMs = DRAFT_SAVE_DEBOUNCE_MS) {}

  schedule(task: () => void): void {
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      task();
    }, this.delayMs);
  }

  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

export class DraftSaver<T> {
  private revision = 0;
  private savedRevision = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly write: (snapshot: T) => Promise<void>) {}

  get dirty(): boolean {
    return this.revision !== this.savedRevision;
  }

  changed(): void {
    this.revision += 1;
  }

  save(snapshot: () => T | null, force = false): Promise<boolean> {
    const operation = this.queue.then(async () => {
      if (!force && !this.dirty) return false;
      const revision = this.revision;
      const value = snapshot();
      if (value !== null) await this.write(value);
      this.savedRevision = revision;
      return value !== null;
    });
    this.queue = operation.then(() => undefined, () => undefined);
    return operation;
  }
}
