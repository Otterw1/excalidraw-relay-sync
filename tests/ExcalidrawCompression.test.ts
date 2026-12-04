import { describe, expect, test } from "bun:test";
import {
  ensureExcalidrawCompressionDisabled,
  readExcalidrawCompression,
  setExcalidrawCompression,
} from "../src/excalidraw/ExcalidrawCompression";

describe("Excalidraw compression setting", () => {
  test("reads a boolean from the public plugin settings object", () => {
    expect(readExcalidrawCompression({ settings: { compress: true } })).toBe(true);
    expect(readExcalidrawCompression({ settings: { compress: false } })).toBe(false);
  });

  test("reports null for a build that does not expose the setting", () => {
    expect(readExcalidrawCompression(undefined)).toBeNull();
    expect(readExcalidrawCompression({})).toBeNull();
    expect(readExcalidrawCompression({ settings: {} })).toBeNull();
    expect(readExcalidrawCompression({ settings: { compress: "yes" } })).toBeNull();
  });

  test("changes only the in-memory value", () => {
    const plugin = { settings: { compress: true } };
    expect(setExcalidrawCompression(plugin, false)).toBe(true);
    expect(plugin.settings.compress).toBe(false);
    expect(readExcalidrawCompression(plugin)).toBe(false);
  });

  test("does not throw when another plugin's settings getter fails", () => {
    const plugin = {
      get settings(): unknown {
        throw new Error("boom");
      },
    };
    expect(readExcalidrawCompression(plugin)).toBeNull();
    expect(setExcalidrawCompression(plugin, false)).toBe(false);
  });

  test("reports a failed write instead of throwing", () => {
    const plugin = { settings: Object.freeze({ compress: true }) };
    expect(setExcalidrawCompression(plugin, false)).toBe(false);
  });

  test("re-disables a setting that was turned back on", () => {
    const settings = { compress: true };
    const plugin = { settings };
    expect(ensureExcalidrawCompressionDisabled(plugin)).toBe("disabled");
    expect(settings.compress).toBe(false);
    settings.compress = true;
    expect(ensureExcalidrawCompressionDisabled(plugin)).toBe("disabled");
    expect(settings.compress).toBe(false);
    expect(ensureExcalidrawCompressionDisabled(plugin)).toBe("already-off");
  });

  test("reports unsupported settings instead of changing them", () => {
    expect(ensureExcalidrawCompressionDisabled({ settings: {} })).toBe("unsupported");
  });
});
