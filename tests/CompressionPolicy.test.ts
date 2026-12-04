import { describe, expect, test } from "bun:test";
import { CompressionPolicy } from "../src/excalidraw/CompressionPolicy";
import type { LogSink } from "../src/utils/Logger";

function policyFor(getPlugin: () => unknown): CompressionPolicy {
  const log: LogSink = {
    debug: () => undefined,
    info: () => undefined,
    error: () => undefined,
  };
  return new CompressionPolicy({ getExcalidrawPlugin: getPlugin, log });
}

describe("CompressionPolicy", () => {
  test("disables compression while active and leaves it off when released", () => {
    const settings = { compress: true };
    const plugin = { settings };
    const policy = policyFor(() => plugin);

    expect(policy.apply(true)).toBe("disabled");
    expect(settings.compress).toBe(false);

    // Re-enabling automatically could override a user's explicit "off" and
    // would let the next save compress the drawing again.
    expect(policy.release()).toBe("off");
    expect(settings.compress).toBe(false);
  });

  test("does not write when compression was already off", () => {
    let writes = 0;
    const settings: { compress: boolean } = Object.defineProperty({}, "compress", {
      get: () => false,
      set: () => {
        writes += 1;
      },
    }) as { compress: boolean };
    const plugin = { settings };
    const policy = policyFor(() => plugin);

    expect(policy.apply(true)).toBe("already-off");
    expect(policy.release()).toBe("off");
    expect(writes).toBe(0);
  });

  test("re-disables a setting that Excalidraw or another plugin turned back on", () => {
    const settings = { compress: true };
    const plugin = { settings };
    const policy = policyFor(() => plugin);
    expect(policy.apply(true)).toBe("disabled");

    settings.compress = true;
    expect(policy.apply(true)).toBe("re-disabled");
    expect(settings.compress).toBe(false);

    expect(policy.release()).toBe("off");
    expect(settings.compress).toBe(false);
  });

  test("keeps a user's explicit off after the override is released", () => {
    // The user turns compression off while the override is active. The value
    // is already false, so this is indistinguishable from the plugin's own
    // write; therefore releasing the override must not write `true`.
    const settings = { compress: true };
    const plugin = { settings };
    const policy = policyFor(() => plugin);
    policy.apply(true);

    settings.compress = false;
    expect(policy.release()).toBe("off");
    expect(settings.compress).toBe(false);
  });

  test("does not override a value that someone set after our last refresh", () => {
    const settings = { compress: true };
    const plugin = { settings };
    const policy = policyFor(() => plugin);
    policy.apply(true);

    settings.compress = true;
    expect(policy.release()).toBe("off");
    expect(settings.compress).toBe(true);
  });

  test("releases the old plugin and takes over a replacement instance", () => {
    const oldSettings = { compress: true };
    let current: unknown = { settings: oldSettings };
    const policy = policyFor(() => current);
    expect(policy.apply(true)).toBe("disabled");
    expect(oldSettings.compress).toBe(false);

    const newSettings = { compress: true };
    current = { settings: newSettings };
    expect(policy.apply(true)).toBe("disabled");
    // The replaced instance is released without being switched back on.
    expect(oldSettings.compress).toBe(false);
    expect(newSettings.compress).toBe(false);

    policy.release();
    expect(newSettings.compress).toBe(false);
  });

  test("does nothing without an Excalidraw plugin", () => {
    const policy = policyFor(() => undefined);
    expect(policy.apply(true)).toBe("off");
  });

  test("reports an Excalidraw build that does not expose compression", () => {
    const policy = policyFor(() => ({ settings: {} }));
    expect(policy.apply(true)).toBe("unsupported");
  });

  test("reports a settings object that cannot be changed", () => {
    const policy = policyFor(() => ({ settings: Object.freeze({ compress: true }) }));
    expect(policy.apply(true)).toBe("failed");
  });

  test("releases the override without re-enabling compression when the feature is switched off", () => {
    const settings = { compress: true };
    const plugin = { settings };
    const policy = policyFor(() => plugin);
    policy.apply(true);

    expect(policy.apply(false)).toBe("off");
    expect(settings.compress).toBe(false);
  });

  test("keeps the override across refreshes while active", () => {
    const settings = { compress: true };
    const plugin = { settings };
    const policy = policyFor(() => plugin);

    expect(policy.apply(true)).toBe("disabled");
    expect(policy.apply(true)).toBe("already-off");
    expect(settings.compress).toBe(false);
    expect(policy.release()).toBe("off");
    expect(settings.compress).toBe(false);
  });
});
