import { describe, expect, test } from "bun:test";
import { coerceSettings, DEFAULT_SETTINGS } from "../src/settings/Settings";

describe("coerceSettings", () => {
  test("falls back to defaults for missing data", () => {
    expect(coerceSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(coerceSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(coerceSettings("garbage")).toEqual(DEFAULT_SETTINGS);
    expect(coerceSettings([1, 2, 3])).toEqual(DEFAULT_SETTINGS);
  });

  test("keeps stored booleans", () => {
    expect(
      coerceSettings({ debugLogging: true, autoDecompress: false }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      debugLogging: true,
      autoDecompress: false,
    });
  });

  test("ignores values of the wrong type, unknown keys and the removed liveSync option", () => {
    const next = coerceSettings({
      liveSync: true,
      showStatusBar: 0,
      debugLogging: null,
      warnOnCompressed: true,
      autoDecompress: "yes",
      unknownKey: "ignored",
    });
    expect(next.showStatusBar).toBe(DEFAULT_SETTINGS.showStatusBar);
    expect(next.debugLogging).toBe(DEFAULT_SETTINGS.debugLogging);
    expect(next.warnOnCompressed).toBe(true);
    expect(next.autoDecompress).toBe(DEFAULT_SETTINGS.autoDecompress);
    expect(Object.keys(next).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    expect(next).not.toHaveProperty("liveSync");
  });

  test("defaults enable auto-decompress, warnings and the status bar", () => {
    expect(DEFAULT_SETTINGS.showStatusBar).toBe(true);
    expect(DEFAULT_SETTINGS.warnOnCompressed).toBe(true);
    expect(DEFAULT_SETTINGS.autoDecompress).toBe(true);
  });
});
