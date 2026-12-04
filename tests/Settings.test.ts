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
      coerceSettings({ liveSync: false, debugLogging: true, autoDecompress: false }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      liveSync: false,
      debugLogging: true,
      autoDecompress: false,
    });
  });

  test("ignores values of the wrong type and unknown keys", () => {
    const next = coerceSettings({
      liveSync: "yes",
      showStatusBar: 0,
      debugLogging: null,
      warnOnCompressed: true,
      autoDecompress: "yes",
      unknownKey: "ignored",
    });
    expect(next.liveSync).toBe(DEFAULT_SETTINGS.liveSync);
    expect(next.showStatusBar).toBe(DEFAULT_SETTINGS.showStatusBar);
    expect(next.debugLogging).toBe(DEFAULT_SETTINGS.debugLogging);
    expect(next.warnOnCompressed).toBe(true);
    expect(next.autoDecompress).toBe(DEFAULT_SETTINGS.autoDecompress);
    expect(Object.keys(next).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  test("defaults enable live sync, auto-decompress and the status bar", () => {
    expect(DEFAULT_SETTINGS.liveSync).toBe(true);
    expect(DEFAULT_SETTINGS.showStatusBar).toBe(true);
    expect(DEFAULT_SETTINGS.autoDecompress).toBe(true);
  });
});
