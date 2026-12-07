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

/** The transport view's state, not just whether it is usable yet. */
export type TransportViewState = "closed" | "loading" | "ready";

export type LogClearOutcome =
  | "cleared"
  | "unchanged"
  | "busy"
  | "unavailable"
  | "failed";

export interface IdleLogClearOptions {
  delayMs: number;
  /** Bound on retries while a line is still unconfirmed. */
  maxRetries: number;
  /** True while any Excalidraw pane is open on this device. */
  isDrawingOpen(): boolean;
  /** True once a drawing has been opened in this session. */
  hasOpenedDrawing(): boolean;
  viewState(): TransportViewState;
  /** Runs the compaction. */
  clear(): Promise<LogClearOutcome>;
  timer: IdleClearTimer;
}

export class IdleLogClear {
  private handle: number | null = null;
  private running = false;
  private attempts = 0;

  constructor(private readonly options: IdleLogClearOptions) {}

  /** Ask for a clear after the delay; an existing request is kept. */
  request(): void {
    if (this.options.isDrawingOpen()) {
      this.attempts = 0;
      this.cancel();
      return;
    }
    if (!this.options.hasOpenedDrawing()) return;

    const state = this.options.viewState();
    if (state === "closed") return;
    // Loading is bounded like a busy line. The view calls back when it has
    // loaded, so a slow load can still trigger a fresh request later.
    if (state === "loading" && this.attempts >= this.options.maxRetries) {
      return;
    }
    if (this.handle !== null) return;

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
    if (this.options.isDrawingOpen()) {
      this.attempts = 0;
      return;
    }
    if (!this.options.hasOpenedDrawing()) return;

    const state = this.options.viewState();
    if (state === "closed") return;
    if (state === "loading") {
      this.retry();
      return;
    }

    this.running = true;
    let outcome: LogClearOutcome;
    try {
      outcome = await this.options.clear();
    } finally {
      this.running = false;
    }

    // A line may still be waiting for its echo. Retry that case; an unchanged
    // or cleared log is done, and a failure should not spin in the background.
    if (outcome === "busy") this.retry();
  }

  private retry(): void {
    if (this.attempts >= this.options.maxRetries) return;
    this.attempts += 1;
    this.request();
  }
}
