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
      showRibbonIcon: "yes",
      decompressAllOpenDrawings: 1,
      showConversionNotices: null,
      decompressRetryLimit: "3",
      unknownKey: "ignored",
    });
    expect(next.showStatusBar).toBe(DEFAULT_SETTINGS.showStatusBar);
    expect(next.debugLogging).toBe(DEFAULT_SETTINGS.debugLogging);
    expect(next.warnOnCompressed).toBe(true);
    expect(next.autoDecompress).toBe(DEFAULT_SETTINGS.autoDecompress);
    expect(next.showRibbonIcon).toBe(DEFAULT_SETTINGS.showRibbonIcon);
    expect(next.decompressAllOpenDrawings).toBe(
      DEFAULT_SETTINGS.decompressAllOpenDrawings,
    );
    expect(next.showConversionNotices).toBe(
      DEFAULT_SETTINGS.showConversionNotices,
    );
    expect(next.decompressRetryLimit).toBe(
      DEFAULT_SETTINGS.decompressRetryLimit,
    );
    expect(Object.keys(next).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    expect(next).not.toHaveProperty("liveSync");
  });

  test("clamps the automatic retry limit to whole numbers in range", () => {
    expect(coerceSettings({ decompressRetryLimit: 99 }).decompressRetryLimit).toBe(5);
    expect(coerceSettings({ decompressRetryLimit: -4 }).decompressRetryLimit).toBe(0);
    expect(coerceSettings({ decompressRetryLimit: 2.9 }).decompressRetryLimit).toBe(2);
    expect(coerceSettings({ decompressRetryLimit: Number.NaN }).decompressRetryLimit).toBe(
      DEFAULT_SETTINGS.decompressRetryLimit,
    );
    expect(coerceSettings({ decompressRetryLimit: Number.POSITIVE_INFINITY }).decompressRetryLimit).toBe(
      DEFAULT_SETTINGS.decompressRetryLimit,
    );
  });

  test("defaults enable auto-decompress, warnings, notices, the ribbon and the status bar", () => {
    expect(DEFAULT_SETTINGS.showStatusBar).toBe(true);
    expect(DEFAULT_SETTINGS.showRibbonIcon).toBe(true);
    expect(DEFAULT_SETTINGS.warnOnCompressed).toBe(true);
    expect(DEFAULT_SETTINGS.autoDecompress).toBe(true);
    expect(DEFAULT_SETTINGS.decompressAllOpenDrawings).toBe(true);
    expect(DEFAULT_SETTINGS.showConversionNotices).toBe(true);
    expect(DEFAULT_SETTINGS.decompressRetryLimit).toBe(2);
  });
});
