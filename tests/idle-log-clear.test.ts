import { describe, expect, test } from "bun:test";
import {
  IdleLogClear,
  type IdleClearTimer,
  type LogClearOutcome,
  type TransportViewState,
} from "../src/relay/IdleLogClear";

class FakeTimer implements IdleClearTimer {
  private nextId = 1;
  private readonly callbacks = new Map<number, () => void>();
  cancelled: number[] = [];

  schedule(callback: () => void, _delayMs: number): number {
    const id = this.nextId++;
    this.callbacks.set(id, callback);
    return id;
  }

  cancel(handle: number): void {
    this.cancelled.push(handle);
    this.callbacks.delete(handle);
  }

  fire(): void {
    const entry = this.callbacks.entries().next().value as
      | [number, () => void]
      | undefined;
    if (!entry) return;
    this.callbacks.delete(entry[0]);
    entry[1]();
  }

  get pending(): number {
    return this.callbacks.size;
  }
}

interface Harness {
  scheduler: IdleLogClear;
  timer: FakeTimer;
  drawingOpen: boolean;
  opened: boolean;
  viewState: TransportViewState;
  outcome: LogClearOutcome;
  clears: number;
}

function harness(maxRetries = 2): Harness {
  const timer = new FakeTimer();
  const state: Harness = {
    scheduler: null as unknown as IdleLogClear,
    timer,
    drawingOpen: false,
    opened: true,
    viewState: "ready",
    outcome: "cleared",
    clears: 0,
  };
  state.scheduler = new IdleLogClear({
    delayMs: 3000,
    maxRetries,
    isDrawingOpen: () => state.drawingOpen,
    hasOpenedDrawing: () => state.opened,
    viewState: () => state.viewState,
    clear: async () => {
      state.clears += 1;
      return state.outcome;
    },
    timer,
  });
  return state;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("IdleLogClear", () => {
  test("does not schedule before a drawing has ever been opened", () => {
    const state = harness();
    state.opened = false;

    state.scheduler.request();

    expect(state.timer.pending).toBe(0);
  });

  test("does not schedule while a drawing is open", () => {
    const state = harness();
    state.drawingOpen = true;

    state.scheduler.request();

    expect(state.timer.pending).toBe(0);
  });

  test("clears once after the delay when no drawing is open", async () => {
    const state = harness();
    state.scheduler.request();
    expect(state.timer.pending).toBe(1);

    state.timer.fire();
    await settle();

    expect(state.clears).toBe(1);
    expect(state.timer.pending).toBe(0);
  });

  test("a drawing reopened before the timer fires prevents the clear", async () => {
    const state = harness();
    state.scheduler.request();
    state.drawingOpen = true;

    state.timer.fire();
    await settle();

    expect(state.clears).toBe(0);
  });

  test("a closed transport view stops instead of retrying forever", async () => {
    const state = harness();
    state.viewState = "closed";
    state.scheduler.request();

    expect(state.timer.pending).toBe(0);
    state.timer.fire();
    await settle();
    expect(state.clears).toBe(0);
    expect(state.timer.pending).toBe(0);
  });

  test("a loading transport view retries, then clears when ready", async () => {
    const state = harness();
    state.viewState = "loading";
    state.scheduler.request();

    state.timer.fire();
    await settle();
    expect(state.clears).toBe(0);
    expect(state.timer.pending).toBe(1);

    state.viewState = "ready";
    state.timer.fire();
    await settle();
    expect(state.clears).toBe(1);
    expect(state.timer.pending).toBe(0);
  });

  test("loading is bounded, then a load callback starts a fresh clear", async () => {
    const state = harness(1);
    state.viewState = "loading";
    state.scheduler.request();
    expect(state.timer.pending).toBe(1);

    state.timer.fire();
    await settle();
    expect(state.timer.pending).toBe(0);

    // RelayLogView calls back when the file has loaded.
    state.viewState = "ready";
    state.scheduler.request();
    expect(state.timer.pending).toBe(1);
    state.timer.fire();
    await settle();
    expect(state.clears).toBe(1);
  });

  test("an unconfirmed line is retried, then bounded", async () => {
    const state = harness(2);
    state.outcome = "busy";
    state.scheduler.request();

    state.timer.fire();
    await settle();
    expect(state.clears).toBe(1);
    expect(state.timer.pending).toBe(1);

    state.timer.fire();
    await settle();
    expect(state.clears).toBe(2);
    expect(state.timer.pending).toBe(1);

    state.timer.fire();
    await settle();
    expect(state.clears).toBe(3);
    expect(state.timer.pending).toBe(0);
  });

  test("an unchanged or failed clear is not retried", async () => {
    for (const outcome of ["unchanged", "failed"] as const) {
      const state = harness();
      state.outcome = outcome;
      state.scheduler.request();

      state.timer.fire();
      await settle();

      expect(state.clears).toBe(1);
      expect(state.timer.pending).toBe(0);
    }
  });

  test("repeated requests share one pending timer", () => {
    const state = harness();
    state.scheduler.request();
    state.scheduler.request();
    expect(state.timer.pending).toBe(1);
  });

  test("opening a drawing resets the retry budget", async () => {
    const state = harness(1);
    state.outcome = "busy";
    state.scheduler.request();
    state.timer.fire();
    await settle();
    expect(state.timer.pending).toBe(1);

    state.drawingOpen = true;
    state.scheduler.request();
    expect(state.timer.pending).toBe(0);

    state.drawingOpen = false;
    state.outcome = "cleared";
    state.scheduler.request();
    state.timer.fire();
    await settle();
    expect(state.clears).toBe(2);
  });

  test("cancel drops the pending request", async () => {
    const state = harness();
    state.scheduler.request();
    state.scheduler.cancel();

    expect(state.timer.cancelled).toHaveLength(1);
    expect(state.timer.pending).toBe(0);

    state.timer.fire();
    await settle();
    expect(state.clears).toBe(0);
  });
});
