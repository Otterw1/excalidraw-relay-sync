import { describe, expect, test } from "bun:test";
import {
  autoClearWasEnabled,
  DEFAULT_SETTINGS,
  normalizeLogPath,
  normalizeSettings,
  SETTINGS_VERSION,
  settingsVersionOf,
} from "../src/settings/Settings";

describe("normalizeLogPath", () => {
  test("adds the Markdown extension", () => {
    expect(normalizeLogPath("folder\\drawing")).toBe("folder/drawing.md");
  });

  test("removes surrounding slashes", () => {
    expect(normalizeLogPath("  /My Folder/  ")).toBe("My Folder.md");
  });

  test("falls back to the default for an empty value", () => {
    expect(normalizeLogPath("")).toBe(DEFAULT_SETTINGS.transportLogPath);
  });

  test("keeps an existing extension", () => {
    expect(normalizeLogPath("a.MD")).toBe("a.MD");
  });
});

describe("normalizeSettings", () => {
  test("returns defaults for missing data", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  test("ignores values of the wrong type", () => {
    expect(
      normalizeSettings({
        transportLogPath: 42,
        openTransportOnStart: "yes",
        showStatusBar: 0,
        clearLogWhenIdle: "yes",
      }),
    ).toEqual(DEFAULT_SETTINGS);
  });

  test("keeps valid values", () => {
    expect(
      normalizeSettings({
        transportLogPath: "relay/log",
        openTransportOnStart: false,
        showStatusBar: false,
        clearLogWhenIdle: false,
      }),
    ).toEqual({
      transportLogPath: "relay/log.md",
      openTransportOnStart: false,
      showStatusBar: false,
      clearLogWhenIdle: false,
      settingsVersion: SETTINGS_VERSION,
    });
  });

  test("auto-clear is off by default for multi-device use", () => {
    expect(DEFAULT_SETTINGS.clearLogWhenIdle).toBe(false);
    expect(normalizeSettings({}).clearLogWhenIdle).toBe(false);
  });

  test("a pre-backup configuration does not inherit auto-clear", () => {
    // Version 1 had auto-clear on by default; the user never chose it.
    expect(normalizeSettings({ clearLogWhenIdle: true }).clearLogWhenIdle).toBe(
      false,
    );
    expect(
      normalizeSettings({ settingsVersion: 1, clearLogWhenIdle: true })
        .clearLogWhenIdle,
    ).toBe(false);
  });

  test("auto-clear stays on only after an explicit version 2 opt-in", () => {
    const settings = normalizeSettings({
      settingsVersion: SETTINGS_VERSION,
      clearLogWhenIdle: true,
    });
    expect(settings.clearLogWhenIdle).toBe(true);
  });

  test("settingsVersionOf distinguishes a fresh install from stored data", () => {
    expect(settingsVersionOf(null)).toBeNull();
    expect(settingsVersionOf({})).toBe(1);
    expect(settingsVersionOf({ settingsVersion: 2 })).toBe(2);
  });

  test("the migration notice is only needed when auto-clear was on", () => {
    expect(autoClearWasEnabled(null)).toBe(false);
    expect(autoClearWasEnabled({ clearLogWhenIdle: false })).toBe(false);
    expect(autoClearWasEnabled({ clearLogWhenIdle: true })).toBe(true);
  });
});
