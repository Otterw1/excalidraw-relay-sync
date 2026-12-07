/**
 * The scheduling half of "clear the log when nobody is drawing".
 *
 * The caller supplies the clock and the workspace checks, so this policy can
 * be tested without Obsidian timers. A request is idempotent: repeated layout
 * changes do not pile up work, and a drawing that appears before the timer
 * fires cancels the clear.
 */
export interface IdleClearTimer {
  schedule(callback: () => void, delayMs: number): number;
  cancel(handle: number): void;
}

export interface IdleLogClearOptions {
  delayMs: number;
  /** True while any Excalidraw pane is open on this device. */
  isDrawingOpen(): boolean;
  /** True when the transport view is open and has loaded its log. */
  isReady(): boolean;
  /** Runs the compaction. Its boolean is informational only. */
  clear(): Promise<boolean>;
  timer: IdleClearTimer;
}

export class IdleLogClear {
  private handle: number | null = null;
  private running = false;

  constructor(private readonly options: IdleLogClearOptions) {}

  /** Ask for a clear after the delay; an existing request is kept. */
  request(): void {
    if (this.handle !== null) return;
    if (this.options.isDrawingOpen()) return;

    this.handle = this.options.timer.schedule(() => {
      this.handle = null;
      void this.run();
    }, this.options.delayMs);
  }

  cancel(): void {
    if (this.handle === null) return;
    this.options.timer.cancel(this.handle);
    this.handle = null;
  }

  private async run(): Promise<void> {
    if (this.running) return;
    if (this.options.isDrawingOpen()) return;

    // The transport view can still be loading right after startup. Ask again
    // instead of dropping the clear; a loaded view that declines compaction
    // (already compact, or an unconfirmed line) is not retried.
    if (!this.options.isReady()) {
      this.request();
      return;
    }

    this.running = true;
    try {
      await this.options.clear();
    } finally {
      this.running = false;
    }
  }
}
