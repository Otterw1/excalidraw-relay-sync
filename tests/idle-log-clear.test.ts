import { describe, expect, test } from "bun:test";
import {
  IdleLogClear,
  type IdleClearTimer,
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
  ready: boolean;
  clears: number;
}

function harness(): Harness {
  const timer = new FakeTimer();
  const state: Harness = {
    scheduler: null as unknown as IdleLogClear,
    timer,
    drawingOpen: false,
    ready: true,
    clears: 0,
  };
  state.scheduler = new IdleLogClear({
    delayMs: 3000,
    isDrawingOpen: () => state.drawingOpen,
    isReady: () => state.ready,
    clear: async () => {
      state.clears += 1;
      return true;
    },
    timer,
  });
  return state;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("IdleLogClear", () => {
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

  test("a loading transport view retries instead of dropping the clear", async () => {
    const state = harness();
    state.ready = false;
    state.scheduler.request();

    state.timer.fire();
    await settle();
    expect(state.clears).toBe(0);
    expect(state.timer.pending).toBe(1);

    state.ready = true;
    state.timer.fire();
    await settle();
    expect(state.clears).toBe(1);
  });

  test("repeated requests share one pending timer", () => {
    const state = harness();
    state.scheduler.request();
    state.scheduler.request();
    expect(state.timer.pending).toBe(1);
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
